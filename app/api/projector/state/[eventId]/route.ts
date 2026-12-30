import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";

import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { s3 } from "@/lib/aws-s3";
import connectDB from "@/lib/mongodb";
import { readSession } from "@/lib/auth";
import { publishLiveUpdate } from "@/lib/realtime";
import { evaluateTeamAttempt } from "@/lib/evaluation";

import LiveSession from "@/models/LiveSession";
import RoundConfig from "@/models/RoundConfig";
import Team from "@/models/Team";
import Question from "@/models/Question";

// Signed URL cache.
// A signed URL is reused until shortly before its expiry.
const signedUrlCache = new Map<
  string,
  {
    url: string;
    expiresAt: number;
  }
>();

async function imageUrl(key?: string | null) {
  if (!key || !process.env.AWS_S3_BUCKET) {
    return null;
  }

  const cached = signedUrlCache.get(key);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET,
      Key: key,
    }),
    { expiresIn: 180 },
  );

  signedUrlCache.set(key, {
    url,
    expiresAt: Date.now() + 150_000,
  });

  // Keep the cache from growing indefinitely.
  if (signedUrlCache.size > 500) {
    const now = Date.now();

    for (const [cacheKey, value] of signedUrlCache.entries()) {
      if (value.expiresAt <= now) {
        signedUrlCache.delete(cacheKey);
      }
    }
  }

  return url;
}

function calculateRemainingSeconds(live: any, durationSeconds: number): number {
  let remaining = Math.max(0, Number(live.remainingSeconds ?? durationSeconds));

  if (live.status === "RUNNING" && live.timerStartedAt) {
    const startedAt = new Date(live.timerStartedAt).getTime();

    const elapsed = Math.floor((Date.now() - startedAt) / 1000);

    remaining = Math.max(0, remaining - elapsed);
  }

  return remaining;
}

async function formatQuestion(question: any, revealAnswer: boolean) {
  if (!question) return null;

  return {
    id: String(question._id),
    sequence: question.sequence,
    questionText: question.questionText,
    questionType: question.questionType,

    questionImageUrl: await imageUrl(question.questionImageKey),

    options: await Promise.all(
      (question.options || []).map(async (option: any) => ({
        key: option.key,
        type: option.type,
        text: option.text,
        imageUrl: await imageUrl(option.s3Key),
      })),
    ),

    ...(revealAnswer
      ? {
          correctAnswer: question.correctAnswer,
          explanation: question.explanation,
        }
      : {}),
  };
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ eventId: string }> },
) {
  try {
    const session = await readSession();

    const { eventId } = await params;

    if (!mongoose.Types.ObjectId.isValid(eventId)) {
      return NextResponse.json(
        { ok: false, error: "Invalid event ID" },
        { status: 400 },
      );
    }

    if (
      !session ||
      !["PROJECTOR", "ORGANIZER", "SUPER_ADMIN"].includes(session.role)
    ) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    if (session.role === "PROJECTOR" && session.eventId !== eventId) {
      return NextResponse.json(
        {
          ok: false,
          error: "This display account belongs to another event",
        },
        { status: 403 },
      );
    }

    await connectDB();

    const view = req.nextUrl.searchParams.get("view");

    // Load current live session.
    let live = await LiveSession.findOne({ eventId })
      .sort({ updatedAt: -1 })
      .exec();

    if (!live) {
      return NextResponse.json({
        ok: true,
        live: null,
      });
    }

    const roundConfig = await RoundConfig.findOne({
      eventId,
      roundNumber: live.roundNumber,
    }).lean<any>();

    const activeConfig = live.configSnapshot || roundConfig;

    const timerConfig = activeConfig?.timer;

    const revealMode = activeConfig?.revealMode || "MANUAL";

    const timerEnabled = timerConfig?.enabled === true;

    const durationSeconds = timerEnabled
      ? Number(timerConfig.durationSeconds ?? 0)
      : 0;

    const timerScope = timerConfig?.scope === "QUESTION" ? "QUESTION" : "TEAM";

    let remainingSeconds: number | null = null;

    if (timerEnabled) {
      remainingSeconds = calculateRemainingSeconds(live, durationSeconds);
    }

    // ----------------------------------------------------------
    // Automatic timer expiry
    // ----------------------------------------------------------

    if (timerEnabled && live.status === "RUNNING" && remainingSeconds === 0) {
      const expiredSession = await LiveSession.findOneAndUpdate(
        {
          _id: live._id,
          status: "RUNNING",
          timerStartedAt: live.timerStartedAt,
          publicVersion: live.publicVersion,
          evaluatedAt: null,
        },
        {
          $set: {
            status: "TIME_EXPIRED",
            remainingSeconds: 0,
            timerStartedAt: null,
            pausedAt: null,
          },
          $inc: {
            publicVersion: 1,
          },
        },
        {
          new: true,
        },
      );

      if (expiredSession) {
        live = expiredSession;

        // Evaluate the expired attempt.
        try {
          await evaluateTeamAttempt({
            liveSessionId: String(live._id),
            evaluatedBy: session.sub,
          });

          const evaluatedLive = await LiveSession.findById(live._id);

          if (!evaluatedLive) {
            throw new Error("Live session not found after evaluation");
          }

          live = evaluatedLive;

          live.status = "TIME_EXPIRED";
          live.answerRevealed = true;
          live.timerStartedAt = null;
          live.publicVersion += 1;

          await live.save();

          await publishLiveUpdate(eventId, {
            action: "TEAM_TIMER_EXPIRED",
            version: live.publicVersion,
          });
        } catch (evaluationError) {
          console.error("Timer expiry evaluation failed:", evaluationError);

          throw evaluationError;
        }
      } else {
        // Another request may have updated the session.
        live = await LiveSession.findById(live._id);

        if (!live) {
          return NextResponse.json({
            ok: true,
            live: null,
          });
        }
      }

      remainingSeconds = 0;
    }

    // ----------------------------------------------------------
    // Team information
    // ----------------------------------------------------------

    const team = live.teamId
      ? await Team.findById(live.teamId).select("name code").lean()
      : null;

    // ----------------------------------------------------------
    // Current question history
    // ----------------------------------------------------------

    const currentHistory =
      live.questionHistory?.[Number(live.questionIndex)] ?? null;

    const selectedOption =
      currentHistory &&
      String(currentHistory.questionId) === String(live.questionId)
        ? (currentHistory.selectedOption ?? null)
        : null;

    // ----------------------------------------------------------
    // Team review
    // ----------------------------------------------------------

    const showTeamReview =
      Boolean(live.evaluatedAt) &&
      ["TEAM_COMPLETED", "TIME_EXPIRED"].includes(live.status);

    let revealedQuestions: any[] = [];

    if (showTeamReview) {
      const history = live.questionHistory || [];

      const questionIds = history.map((item: any) => item.questionId);

      const questions = await Question.find({
        _id: { $in: questionIds },
        eventId,
        roundNumber: live.roundNumber,
      })
        .select(
          "questionText questionImageKey questionType options sequence explanation +correctAnswer",
        )
        .lean();

      const questionMap = new Map(
        questions.map((question: any) => [String(question._id), question]),
      );

      revealedQuestions = await Promise.all(
        history.map(async (item: any, index: number) => {
          const question = questionMap.get(String(item.questionId));

          if (!question) return null;

          const formatted = await formatQuestion(question, true);

          return {
            ...formatted,
            questionIndex: index,
            selectedOption: item.selectedOption ?? null,
            decision: item.decision ?? "PASS",
            marksAwarded: Number(item.marksAwarded ?? 0),
          };
        }),
      );

      revealedQuestions = revealedQuestions.filter(Boolean);
    }

    // ----------------------------------------------------------
    // Current question
    // ----------------------------------------------------------

    const currentQuestionRevealed =
      showTeamReview ||
      (live.answerRevealed === true && revealMode === "MANUAL");

    const currentQuestion = live.questionId
      ? await Question.findOne({
          _id: live.questionId,
          eventId,
          roundNumber: live.roundNumber,
        })
          .select(
            currentQuestionRevealed
              ? "questionText questionImageKey questionType options sequence explanation +correctAnswer"
              : "questionText questionImageKey questionType options sequence",
          )
          .lean()
      : null;

    const question = currentQuestion
      ? await formatQuestion(currentQuestion, currentQuestionRevealed)
      : null;

    // ----------------------------------------------------------
    // Response
    // ----------------------------------------------------------

    return NextResponse.json({
      ok: true,

      live: {
        roundNumber: live.roundNumber,
        status: live.status,
        questionIndex: live.questionIndex,
        answerRevealed: live.answerRevealed,

        revealMode,

        timer: {
          enabled: timerEnabled,
          scope: timerScope,
          durationSeconds,
        },

        remainingSeconds,

        team,

        question,

        // Organizer answer selection.
        selectedOption,

        // Final team review.
        revealedQuestions,

        evaluatedAt: live.evaluatedAt ?? null,
        totalMarks: Number(live.totalMarks ?? 0),

        updatedAt: live.updatedAt,
      },
    });
  } catch (error) {
    console.error("PROJECTOR STATE ERROR:", error);

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load projector state",
      },
      { status: 500 },
    );
  }
}
