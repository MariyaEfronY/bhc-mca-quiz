import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";

import connectDB from "@/lib/mongodb";
import { readSession } from "@/lib/auth";

import RoundConfig from "@/models/RoundConfig";
import Account from "@/models/Account";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// --------------------------------------------------
// TYPES
// --------------------------------------------------

type Session = {
  sub: string;
  role: string;
};

type RoundBody = {
  eventId?: string;
  roundNumber?: number;
  name?: string;
  enabled?: boolean;
  questionsPerTeam?: number;

  timer?: {
    enabled?: boolean;
    scope?: "TEAM" | "QUESTION";
    durationSeconds?: number;
  };

  revealMode?: "MANUAL" | "AFTER_TEAM" | "AFTER_QUESTION";

  allowPass?: boolean;
  allowReturnToPassed?: boolean;

  scoring?: {
    correctMarks?: number;
    incorrectMarks?: number;
    negativeMarks?: number;
  };
};

// --------------------------------------------------
// RESPONSE HELPER
// --------------------------------------------------

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    {
      ok: false,
      error: message,
    },
    { status },
  );
}

// --------------------------------------------------
// EVENT ACCESS VALIDATION
// --------------------------------------------------

async function allowed(session: Session, eventId: string): Promise<boolean> {
  if (session.role === "SUPER_ADMIN") {
    return true;
  }

  if (session.role !== "ORGANIZER") {
    return false;
  }

  if (!mongoose.Types.ObjectId.isValid(session.sub)) {
    return false;
  }

  const account = (await Account.findById(session.sub)
    .select("eventId assignedEventIds status permissions")
    .lean()
    .exec()) as {
    eventId?: mongoose.Types.ObjectId;
    assignedEventIds?: mongoose.Types.ObjectId[];
    status?: string;
    permissions?: string[];
  } | null;

  if (!account || account.status !== "ACTIVE") {
    return false;
  }

  const hasSingleEvent =
    account.eventId != null && String(account.eventId) === eventId;

  const hasMultipleEvents =
    Array.isArray(account.assignedEventIds) &&
    account.assignedEventIds.some((id) => String(id) === eventId);

  const hasPermission =
    Array.isArray(account.permissions) &&
    account.permissions.includes("LIVE_CONTROL");

  return (hasSingleEvent || hasMultipleEvents) && hasPermission;
}

// --------------------------------------------------
// GET ROUND CONFIGURATIONS
// --------------------------------------------------

export async function GET(req: NextRequest) {
  try {
    const session = (await readSession()) as Session | null;

    if (!session) {
      return errorResponse("Unauthorized", 401);
    }

    const eventId = req.nextUrl.searchParams.get("eventId");

    if (!eventId) {
      return errorResponse("Event ID is required", 400);
    }

    if (!mongoose.Types.ObjectId.isValid(eventId)) {
      return errorResponse("Invalid event ID", 400);
    }

    await connectDB();

    const hasAccess = await allowed(session, eventId);

    if (!hasAccess) {
      return errorResponse("Event access denied", 403);
    }

    const rounds = await RoundConfig.find({ eventId })
      .sort({ roundNumber: 1 })
      .lean();

    const formattedRounds = rounds.map((round: any) => ({
      _id: String(round._id),
      eventId: String(round.eventId),

      roundNumber: round.roundNumber,
      name: round.name,
      enabled: round.enabled,

      questionsPerTeam: round.questionsPerTeam ?? 1,

      timer: {
        enabled: round.timer?.enabled ?? false,
        scope: round.timer?.scope ?? "TEAM",
        durationSeconds: round.timer?.durationSeconds ?? 60,
      },

      revealMode: round.revealMode ?? "MANUAL",

      allowPass: round.allowPass ?? false,

      allowReturnToPassed: round.allowReturnToPassed ?? false,

      scoring: {
        correctMarks: round.scoring?.correctMarks ?? 1,
        incorrectMarks: round.scoring?.incorrectMarks ?? 0,
        negativeMarks: round.scoring?.negativeMarks ?? 0,
      },

      createdAt: round.createdAt,
      updatedAt: round.updatedAt,
    }));

    return NextResponse.json(
      {
        ok: true,
        rounds: formattedRounds,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      },
    );
  } catch (error) {
    console.error("GET ROUNDS ERROR:", error);

    return errorResponse(
      error instanceof Error
        ? error.message
        : "Failed to fetch round configurations",
      500,
    );
  }
}

// --------------------------------------------------
// CREATE / UPDATE ROUND CONFIGURATION
// --------------------------------------------------

export async function PUT(req: NextRequest) {
  try {
    const session = (await readSession()) as Session | null;

    if (!session) {
      return errorResponse("Unauthorized", 401);
    }

    if (!["SUPER_ADMIN", "ORGANIZER"].includes(session.role)) {
      return errorResponse("Organizer access required", 403);
    }

    let body: RoundBody;

    try {
      body = await req.json();
    } catch {
      return errorResponse("Invalid JSON request body", 400);
    }

    const eventId = String(body.eventId ?? "").trim();
    const roundNumber = Number(body.roundNumber);

    if (!eventId || !mongoose.Types.ObjectId.isValid(eventId)) {
      return errorResponse("Valid event ID is required", 400);
    }

    if (![1, 2, 3].includes(roundNumber)) {
      return errorResponse("Round number must be 1, 2 or 3", 400);
    }

    await connectDB();

    const hasAccess = await allowed(session, eventId);

    if (!hasAccess) {
      return errorResponse("Event access denied", 403);
    }

    // ----------------------------------------------
    // VALIDATE ROUND NAME
    // ----------------------------------------------

    const name = String(body.name ?? `Round ${roundNumber}`).trim();

    if (!name || name.length > 100) {
      return errorResponse("Invalid round name", 400);
    }

    // ----------------------------------------------
    // VALIDATE QUESTIONS PER TEAM
    // ----------------------------------------------

    const questionsPerTeam = Number(body.questionsPerTeam ?? 1);

    if (
      !Number.isInteger(questionsPerTeam) ||
      questionsPerTeam < 1 ||
      questionsPerTeam > 100
    ) {
      return errorResponse("Questions per team must be between 1 and 100", 400);
    }

    // ----------------------------------------------
    // VALIDATE TIMER
    // ----------------------------------------------

    const timerEnabled = body.timer?.enabled === true;

    const timerScope = body.timer?.scope === "QUESTION" ? "QUESTION" : "TEAM";

    const durationSeconds = Number(body.timer?.durationSeconds ?? 60);

    if (
      !Number.isInteger(durationSeconds) ||
      durationSeconds < 1 ||
      durationSeconds > 86400
    ) {
      return errorResponse(
        "Timer duration must be between 1 and 86400 seconds",
        400,
      );
    }

    // ----------------------------------------------
    // VALIDATE REVEAL MODE
    // ----------------------------------------------

    const revealModes = ["MANUAL", "AFTER_TEAM", "AFTER_QUESTION"] as const;

    const revealMode = body.revealMode ?? "MANUAL";

    if (!revealModes.includes(revealMode as any)) {
      return errorResponse("Invalid reveal mode", 400);
    }

    // ----------------------------------------------
    // VALIDATE SCORING
    // ----------------------------------------------

    function validateMarks(value: unknown, fallback: number) {
      if (value === undefined || value === null) {
        return fallback;
      }

      const number = Number(value);

      if (!Number.isFinite(number) || number < 0 || number > 1000) {
        throw new Error("Scoring values must be between 0 and 1000");
      }

      return number;
    }

    let scoring;

    try {
      scoring = {
        correctMarks: validateMarks(body.scoring?.correctMarks, 1),

        incorrectMarks: validateMarks(body.scoring?.incorrectMarks, 0),

        negativeMarks: validateMarks(body.scoring?.negativeMarks, 0),
      };
    } catch (error) {
      return errorResponse(
        error instanceof Error ? error.message : "Invalid scoring values",
        400,
      );
    }

    // ----------------------------------------------
    // BUILD DATABASE UPDATE
    // ----------------------------------------------

    const update = {
      name,

      enabled: body.enabled === true,

      questionsPerTeam,

      timer: {
        enabled: timerEnabled,
        scope: timerScope,
        durationSeconds,
      },

      revealMode,

      allowPass: body.allowPass === true,

      allowReturnToPassed: body.allowReturnToPassed === true,

      scoring,
    };

    // ----------------------------------------------
    // SAVE ROUND CONFIGURATION
    // ----------------------------------------------

    const round = await RoundConfig.findOneAndUpdate(
      {
        eventId,
        roundNumber,
      },
      {
        $set: update,
        $setOnInsert: {
          eventId,
          roundNumber,
        },
      },
      {
        upsert: true,
        new: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    ).lean();

    return NextResponse.json(
      {
        ok: true,
        message: "Round configuration saved successfully",
        round,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("UPDATE ROUND ERROR:", error);

    return errorResponse(
      error instanceof Error
        ? error.message
        : "Failed to update round configuration",
      500,
    );
  }
}
