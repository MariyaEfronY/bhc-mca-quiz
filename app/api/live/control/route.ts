import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";

import connectDB from "@/lib/mongodb";
import { readSession } from "@/lib/auth";

import LiveSession from "@/models/LiveSession";
import RoundConfig from "@/models/RoundConfig";
import Assignment from "@/models/Assignment";
import Question from "@/models/Question";
import Account from "@/models/Account";

import { evaluateTeamAttempt } from "@/lib/evaluation";
import { publishLiveUpdate } from "@/lib/realtime";

type TimerConfig = {
  enabled: boolean;
  scope: "TEAM" | "QUESTION";
  durationSeconds: number;
};

function getTimerConfig(config: any): TimerConfig {
  return {
    enabled: config?.enabled === true,
    scope: config?.scope === "QUESTION" ? "QUESTION" : "TEAM",
    durationSeconds: Math.max(0, Number(config?.durationSeconds || 0)),
  };
}

function calculateRemaining(live: any): number | null {
  if (live.remainingSeconds == null) return null;

  let remaining = Number(live.remainingSeconds);

  if (live.status === "RUNNING" && live.timerStartedAt) {
    const elapsed = Math.floor(
      (Date.now() - new Date(live.timerStartedAt).getTime()) / 1000,
    );

    remaining -= elapsed;
  }

  return Math.max(0, remaining);
}

function isTerminal(status: string) {
  return ["TEAM_COMPLETED", "TIME_EXPIRED", "ROUND_COMPLETED"].includes(status);
}

async function notify(eventId: string, action: string, version: number) {
  try {
    await publishLiveUpdate(eventId, {
      action,
      version,
    });
  } catch (error) {
    console.error("Ably publish failed:", error);
  }
}

/**
 * Finalizes the current team's attempt and saves its evaluation.
 *
 * The evaluation helper calculates the marks using the scoring
 * configuration stored in the LiveSession configSnapshot.
 */
async function finalizeTeam(
  live: any,
  evaluatedBy: string,
  finalStatus: "TEAM_COMPLETED" | "TIME_EXPIRED",
) {
  live.status = finalStatus;
  live.timerStartedAt = null;
  live.pausedAt = null;

  if (finalStatus === "TIME_EXPIRED") {
    live.remainingSeconds = 0;
  }

  await live.save();

  const evaluation = await evaluateTeamAttempt({
    liveSessionId: String(live._id),
    evaluatedBy,
  });

  const updatedLive = await LiveSession.findById(live._id);

  if (!updatedLive) {
    throw new Error("Live session disappeared after evaluation");
  }

  updatedLive.status = finalStatus;
  updatedLive.answerRevealed = true;
  updatedLive.timerStartedAt = null;
  updatedLive.pausedAt = null;
  updatedLive.publicVersion = Number(updatedLive.publicVersion || 0) + 1;

  await updatedLive.save();

  return {
    live: updatedLive,
    totalMarks: evaluation.totalMarks,
  };
}

export async function POST(req: NextRequest) {
  try {
    const session = await readSession();

    if (!session || !["ORGANIZER", "SUPER_ADMIN"].includes(session.role)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Organizer access required",
        },
        { status: 401 },
      );
    }

    await connectDB();

    const { action, eventId, roundNumber, teamId } = await req.json();

    if (!eventId || !mongoose.Types.ObjectId.isValid(eventId) || !roundNumber) {
      return NextResponse.json(
        {
          ok: false,
          error: "Valid event and round are required",
        },
        { status: 400 },
      );
    }

    const round = Number(roundNumber);

    if (![1, 2, 3].includes(round)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Invalid round number",
        },
        { status: 400 },
      );
    }

    // Organizer permission validation.
    if (session.role === "ORGANIZER") {
      const account = await Account.findById(session.sub)
        .select("eventId permissions status")
        .lean<any>();

      if (
        !account ||
        account.status !== "ACTIVE" ||
        String(account.eventId) !== String(eventId) ||
        !account.permissions?.includes("LIVE_CONTROL")
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: "Live control permission required",
          },
          { status: 403 },
        );
      }
    }

    const cfg = await RoundConfig.findOne({
      eventId,
      roundNumber: round,
    });

    if (!cfg || !cfg.enabled) {
      return NextResponse.json(
        {
          ok: false,
          error: "Round is disabled or not configured",
        },
        { status: 409 },
      );
    }

    let live: any = await LiveSession.findOne({
      eventId,
      roundNumber: round,
    });

    // ============================================================
    // START TEAM
    // ============================================================

    if (action === "START_TEAM") {
      if (!teamId || !mongoose.Types.ObjectId.isValid(teamId)) {
        return NextResponse.json(
          {
            ok: false,
            error: "Select a valid team",
          },
          { status: 400 },
        );
      }

      if (live && !isTerminal(live.status) && live.status !== "READY") {
        return NextResponse.json(
          {
            ok: false,
            error: "Finish the current team first",
          },
          { status: 409 },
        );
      }

      const assignment = await Assignment.findOne({
        eventId,
        roundNumber: round,
        teamId,
      });

      const questionLimit = Math.max(1, Number(cfg.questionsPerTeam || 1));

      const questionIds = assignment?.questionIds?.slice(0, questionLimit);

      if (!questionIds?.length) {
        return NextResponse.json(
          {
            ok: false,
            error: "Team has no assigned questions",
          },
          { status: 409 },
        );
      }

      const questions = await Question.find({
        _id: { $in: questionIds },
        eventId,
        roundNumber: round,
        status: "PUBLISHED",
      }).select("_id sequence");

      const questionMap = new Map(
        questions.map((question: any) => [String(question._id), question]),
      );

      const orderedQuestions = questionIds.map((id: any) =>
        questionMap.get(String(id)),
      );

      if (orderedQuestions.some((question: any) => !question)) {
        return NextResponse.json(
          {
            ok: false,
            error: "One or more assigned questions are unavailable",
          },
          { status: 409 },
        );
      }

      // Prevent duplicate question IDs in an assignment.
      const uniqueQuestionIds = new Set(
        questionIds.map((id: any) => String(id)),
      );

      if (uniqueQuestionIds.size !== questionIds.length) {
        return NextResponse.json(
          {
            ok: false,
            error: "Assignment contains duplicate questions",
          },
          { status: 409 },
        );
      }

      const timer = getTimerConfig(cfg.timer);

      live = await LiveSession.findOneAndUpdate(
        {
          eventId,
          roundNumber: round,
        },
        {
          $set: {
            status: "RUNNING",
            teamId,
            questionId: questionIds[0],
            questionIndex: 0,

            questionHistory: questionIds.map((id: any) => ({
              questionId: id,
              selectedOption: null,
              decision: null,
              marksAwarded: 0,
              answerRevealed: false,
              completedAt: null,
            })),

            timerStartedAt: timer.enabled ? new Date() : null,

            remainingSeconds: timer.enabled ? timer.durationSeconds : null,

            pausedAt: null,
            answerRevealed: false,
            evaluatedAt: null,
            totalMarks: 0,

            configSnapshot: {
              ...cfg.toObject(),
              questionsPerTeam: questionLimit,
            },
          },

          $inc: {
            publicVersion: 1,
          },
        },
        {
          upsert: true,
          new: true,
          runValidators: true,
        },
      );
    } else {
      if (!live) {
        return NextResponse.json(
          {
            ok: false,
            error: "No live session exists",
          },
          { status: 404 },
        );
      }

      // ==========================================================
      // END ROUND
      // ==========================================================

      if (action === "END_ROUND") {
        if (live.teamId && !isTerminal(live.status)) {
          return NextResponse.json(
            {
              ok: false,
              error: "Finish the active team attempt before ending the round",
            },
            { status: 409 },
          );
        }

        live.status = "ROUND_COMPLETED";
        live.answerRevealed = false;
        live.timerStartedAt = null;
        live.pausedAt = null;
        live.publicVersion += 1;

        await live.save();
      } else {
        if (isTerminal(live.status)) {
          return NextResponse.json(
            {
              ok: false,
              error: "This team attempt has already ended",
            },
            { status: 409 },
          );
        }

        const activeConfig = live.configSnapshot || cfg.toObject();

        const timer = getTimerConfig(activeConfig.timer);

        // ========================================================
        // TIMER EXPIRY
        // ========================================================

        if (
          timer.enabled &&
          live.status === "RUNNING" &&
          calculateRemaining(live) === 0
        ) {
          const result = await finalizeTeam(live, session.sub, "TIME_EXPIRED");

          live = result.live;

          await notify(String(eventId), "TIME_EXPIRED", live.publicVersion);

          return NextResponse.json({
            ok: true,
            status: live.status,
            totalMarks: result.totalMarks,
            version: live.publicVersion,
            remainingSeconds: 0,
          });
        }

        const allowed = ["RUNNING", "PAUSED", "ANSWERED", "REVEALED"];

        // ========================================================
        // PAUSE
        // ========================================================

        if (action === "PAUSE") {
          if (live.status !== "RUNNING") {
            throw new Error("Only a running session can be paused");
          }

          if (timer.enabled) {
            live.remainingSeconds = calculateRemaining(live);
          }

          live.status = "PAUSED";
          live.pausedAt = new Date();
          live.timerStartedAt = null;
        }

        // ========================================================
        // RESUME
        // ========================================================
        else if (action === "RESUME") {
          if (live.status !== "PAUSED") {
            throw new Error("Session is not paused");
          }

          if (timer.enabled && (live.remainingSeconds ?? 0) <= 0) {
            const result = await finalizeTeam(
              live,
              session.sub,
              "TIME_EXPIRED",
            );

            live = result.live;

            await notify(String(eventId), "TIME_EXPIRED", live.publicVersion);

            return NextResponse.json({
              ok: true,
              status: live.status,
              totalMarks: result.totalMarks,
              version: live.publicVersion,
              remainingSeconds: 0,
            });
          }

          live.status = "RUNNING";
          live.pausedAt = null;

          if (timer.enabled) {
            live.timerStartedAt = new Date();
          }
        }

        // ========================================================
        // REVEAL
        // ========================================================
        else if (action === "REVEAL") {
          if (activeConfig.revealMode !== "MANUAL") {
            throw new Error("Manual reveal is disabled");
          }

          if (!["RUNNING", "ANSWERED"].includes(live.status)) {
            throw new Error("Question cannot be revealed in this state");
          }

          live.answerRevealed = true;
          live.status = "REVEALED";
        }

        // ========================================================
        // MARK ANSWERED
        // ========================================================
        else if (action === "MARK_ANSWERED") {
          if (!["RUNNING", "PAUSED"].includes(live.status)) {
            throw new Error("Question cannot be marked answered");
          }

          live.status =
            activeConfig.revealMode === "AFTER_QUESTION"
              ? "REVEALED"
              : "ANSWERED";

          if (activeConfig.revealMode === "AFTER_QUESTION") {
            live.answerRevealed = true;
          }
        }

        // ========================================================
        // NEXT / PREVIOUS
        // ========================================================
        else if (action === "NEXT" || action === "PREVIOUS") {
          if (!allowed.includes(live.status)) {
            throw new Error("Cannot navigate in the current state");
          }

          const history = live.questionHistory || [];
          const currentIndex = Number(live.questionIndex || 0);

          const nextIndex =
            action === "NEXT" ? currentIndex + 1 : currentIndex - 1;

          if (nextIndex < 0) {
            throw new Error("Already at the first question");
          }

          if (nextIndex >= history.length) {
            if (action === "NEXT") {
              const result = await finalizeTeam(
                live,
                session.sub,
                "TEAM_COMPLETED",
              );

              live = result.live;

              await notify(
                String(eventId),
                "TEAM_COMPLETED",
                live.publicVersion,
              );

              return NextResponse.json({
                ok: true,
                status: live.status,
                totalMarks: result.totalMarks,
                version: live.publicVersion,
                remainingSeconds: calculateRemaining(live),
              });
            }

            throw new Error("No next question");
          }

          // Respect the round's passed-question return setting.
          if (
            action === "PREVIOUS" &&
            activeConfig.allowReturnToPassed === false &&
            history[nextIndex]?.decision === "PASS"
          ) {
            throw new Error("Returning to passed questions is disabled");
          }

          live.questionIndex = nextIndex;
          live.questionId = history[nextIndex].questionId;
          live.answerRevealed = false;

          if (timer.enabled && timer.scope === "QUESTION") {
            live.remainingSeconds = timer.durationSeconds;

            live.timerStartedAt = live.status === "PAUSED" ? null : new Date();
          }

          // TEAM timer is not reset during navigation.
          if (
            timer.enabled &&
            timer.scope === "TEAM" &&
            live.status === "PAUSED"
          ) {
            live.timerStartedAt = null;
          }

          if (live.status !== "PAUSED") {
            live.status = "RUNNING";
          }
        }

        // ========================================================
        // PASS
        // ========================================================
        else if (action === "PASS") {
          if (!allowed.includes(live.status)) {
            throw new Error("Cannot pass in the current state");
          }

          if (!activeConfig.allowPass) {
            throw new Error("Passing questions is disabled");
          }

          const item = live.questionHistory[live.questionIndex];

          if (!item) {
            throw new Error("Question history not found");
          }

          item.selectedOption = null;
          item.decision = "PASS";
          item.marksAwarded = 0;
          item.completedAt = new Date();

          const nextIndex = Number(live.questionIndex || 0) + 1;

          if (nextIndex >= live.questionHistory.length) {
            const result = await finalizeTeam(
              live,
              session.sub,
              "TEAM_COMPLETED",
            );

            live = result.live;

            await notify(String(eventId), "TEAM_COMPLETED", live.publicVersion);

            return NextResponse.json({
              ok: true,
              status: live.status,
              totalMarks: result.totalMarks,
              version: live.publicVersion,
            });
          }

          live.questionIndex = nextIndex;
          live.questionId = live.questionHistory[nextIndex].questionId;

          live.answerRevealed = false;

          if (timer.enabled && timer.scope === "QUESTION") {
            live.remainingSeconds = timer.durationSeconds;

            live.timerStartedAt = live.status === "PAUSED" ? null : new Date();
          }

          // TEAM timer remains continuous.
        }

        // ========================================================
        // END TEAM
        // ========================================================
        else if (action === "END_TEAM") {
          if (!allowed.includes(live.status)) {
            throw new Error("Cannot end this team attempt");
          }

          const result = await finalizeTeam(
            live,
            session.sub,
            "TEAM_COMPLETED",
          );

          live = result.live;

          await notify(String(eventId), "TEAM_COMPLETED", live.publicVersion);

          return NextResponse.json({
            ok: true,
            status: live.status,
            totalMarks: result.totalMarks,
            version: live.publicVersion,
            remainingSeconds: calculateRemaining(live),
          });
        } else {
          throw new Error("Unsupported action");
        }

        live.publicVersion += 1;
        await live.save();
      }
    }

    await notify(String(eventId), String(action), live.publicVersion);

    return NextResponse.json({
      ok: true,
      status: live.status,
      version: live.publicVersion,
      remainingSeconds: calculateRemaining(live),
      questionIndex: live.questionIndex,
      totalMarks: live.totalMarks,
    });
  } catch (error) {
    console.error("LIVE CONTROL ERROR:", error);

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Live control failed",
      },
      { status: 400 },
    );
  }
}
