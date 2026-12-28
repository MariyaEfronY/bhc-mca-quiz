import { NextRequest, NextResponse } from "next/server";

import connectDB from "@/lib/mongodb";
import { readSession } from "@/lib/auth";

import LiveSession from "@/models/LiveSession";
import RoundConfig from "@/models/RoundConfig";
import Assignment from "@/models/Assignment";
import Question from "@/models/Question";
import Account from "@/models/Account";

import { publishLiveUpdate } from "@/lib/realtime";

export async function POST(req: NextRequest) {
  try {
    const session = await readSession();

    if (!session || !["ORGANIZER", "SUPER_ADMIN"].includes(session.role)) {
      return NextResponse.json(
        { ok: false, error: "Organizer access required" },
        { status: 401 },
      );
    }

    await connectDB();

    const { action, eventId, roundNumber, teamId } = await req.json();

    if (!eventId || !roundNumber) {
      return NextResponse.json(
        { ok: false, error: "Event and round are required" },
        { status: 400 },
      );
    }

    if (![1, 2, 3].includes(Number(roundNumber))) {
      return NextResponse.json(
        { ok: false, error: "Invalid round number" },
        { status: 400 },
      );
    }

    // Organizer authorization
    if (session.role === "ORGANIZER") {
      const account = await Account.findById(session.sub)
        .select("eventId permissions status")
        .exec();

      if (
        !account ||
        account.status !== "ACTIVE" ||
        String(account.eventId) !== String(eventId) ||
        !account.permissions.includes("LIVE_CONTROL")
      ) {
        return NextResponse.json(
          { ok: false, error: "Live control permission required" },
          { status: 403 },
        );
      }
    }

    // Load round configuration
    const cfg = await RoundConfig.findOne({
      eventId,
      roundNumber: Number(roundNumber),
      enabled: true,
    }).exec();

    if (!cfg) {
      return NextResponse.json(
        { ok: false, error: "Round is not enabled or configured" },
        { status: 409 },
      );
    }

    let live = await LiveSession.findOne({
      eventId,
      roundNumber: Number(roundNumber),
    });

    // START TEAM
    if (action === "START_TEAM") {
      if (!teamId) {
        return NextResponse.json(
          { ok: false, error: "Select a team" },
          { status: 400 },
        );
      }

      const assignment = await Assignment.findOne({
        eventId,
        roundNumber: Number(roundNumber),
        teamId,
      }).exec();

      if (!assignment || !assignment.questionIds?.length) {
        return NextResponse.json(
          { ok: false, error: "Team has no assigned questions" },
          { status: 409 },
        );
      }

      const question = await Question.findById(assignment.questionIds[0]);

      if (!question || question.status !== "PUBLISHED") {
        return NextResponse.json(
          { ok: false, error: "Assigned question is not published" },
          { status: 409 },
        );
      }

      live = await LiveSession.findOneAndUpdate(
        { eventId, roundNumber: Number(roundNumber) },
        {
          eventId,
          roundNumber: Number(roundNumber),
          status: "RUNNING",
          teamId,
          questionId: question._id,
          questionIndex: 0,
          timerStartedAt: cfg.timer?.enabled ? new Date() : undefined,
          remainingSeconds: cfg.timer?.enabled
            ? cfg.timer.durationSeconds
            : undefined,
          answerRevealed: false,
          configSnapshot: cfg.toObject(),
          publicVersion: (live?.publicVersion || 0) + 1,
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
          { ok: false, error: "No live session exists" },
          { status: 404 },
        );
      }

      // PAUSE
      if (action === "PAUSE") {
        if (live.status !== "RUNNING") {
          throw new Error("Only a running session can be paused");
        }

        const elapsed =
          live.timerStartedAt && live.remainingSeconds != null
            ? Math.floor((Date.now() - live.timerStartedAt.getTime()) / 1000)
            : 0;

        live.remainingSeconds = Math.max(
          0,
          (live.remainingSeconds || 0) - elapsed,
        );

        live.status = "PAUSED";
        live.pausedAt = new Date();
      }

      // RESUME
      else if (action === "RESUME") {
        if (live.status !== "PAUSED") {
          throw new Error("Session is not paused");
        }

        live.status = "RUNNING";
        live.timerStartedAt = new Date();
      }

      // REVEAL ANSWER
      else if (action === "REVEAL") {
        if (!["RUNNING", "ANSWERED"].includes(live.status)) {
          throw new Error("Question cannot be revealed in this state");
        }

        live.answerRevealed = true;
        live.status = "REVEALED";
      }

      // NEXT QUESTION
      else if (action === "NEXT") {
        const assignment = await Assignment.findOne({
          eventId,
          roundNumber: Number(roundNumber),
          teamId: live.teamId,
        }).exec();

        const nextIndex = (live.questionIndex || 0) + 1;

        if (!assignment || nextIndex >= assignment.questionIds.length) {
          live.status = "TEAM_COMPLETED";
        } else {
          const question = await Question.findById(
            assignment.questionIds[nextIndex],
          );

          if (!question || question.status !== "PUBLISHED") {
            throw new Error("Next question missing or not published");
          }

          live.questionIndex = nextIndex;
          live.questionId = question._id;
          live.answerRevealed = false;
          live.status = "RUNNING";

          live.timerStartedAt = cfg.timer?.enabled ? new Date() : undefined;

          live.remainingSeconds = cfg.timer?.enabled
            ? cfg.timer.durationSeconds
            : undefined;
        }
      }

      // END ROUND
      else if (action === "END_ROUND") {
        live.status = "ROUND_COMPLETED";
        live.answerRevealed = false;
      } else {
        throw new Error("Unsupported action");
      }

      live.publicVersion = (live.publicVersion || 0) + 1;

      await live.save();
    }

    // Publish realtime notification
    try {
      await publishLiveUpdate(String(eventId), {
        action: String(action),
        version: live.publicVersion,
      });
    } catch (error) {
      console.error("Ably publish failed:", error);
    }

    return NextResponse.json({
      ok: true,
      status: live.status,
      version: live.publicVersion,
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
