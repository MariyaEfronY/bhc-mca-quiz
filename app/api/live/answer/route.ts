import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";

import connectDB from "@/lib/mongodb";
import { readSession } from "@/lib/auth";
import { publishLiveUpdate } from "@/lib/realtime";

import LiveSession from "@/models/LiveSession";
import Question from "@/models/Question";
import Account from "@/models/Account";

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

    const body = await req.json();

    const { eventId, roundNumber, optionKey } = body;

    if (
      !eventId ||
      !mongoose.Types.ObjectId.isValid(eventId) ||
      !roundNumber ||
      typeof optionKey !== "string" ||
      !optionKey.trim()
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Valid event, round and selected option are required",
        },
        { status: 400 },
      );
    }

    const round = Number(roundNumber);

    if (![1, 2, 3].includes(round)) {
      return NextResponse.json(
        { ok: false, error: "Invalid round number" },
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
          { ok: false, error: "Live control permission required" },
          { status: 403 },
        );
      }
    }

    // Load the current live session.
    const live = await LiveSession.findOne({
      eventId,
      roundNumber: round,
    });

    if (!live) {
      return NextResponse.json(
        { ok: false, error: "Live session not found" },
        { status: 404 },
      );
    }

    if (!live.teamId || !live.questionId) {
      return NextResponse.json(
        { ok: false, error: "No active team or question found" },
        { status: 409 },
      );
    }

    if (!["RUNNING", "PAUSED"].includes(live.status)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Answers can only be recorded during an active attempt",
        },
        { status: 409 },
      );
    }

    if (live.evaluatedAt) {
      return NextResponse.json(
        {
          ok: false,
          error: "This attempt has already been evaluated",
        },
        { status: 409 },
      );
    }

    // Check timer.
    const timerEnabled = live.configSnapshot?.timer?.enabled === true;

    if (
      timerEnabled &&
      live.status === "RUNNING" &&
      calculateRemaining(live) === 0
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Team time has expired",
        },
        { status: 409 },
      );
    }

    // Load only the options needed for validation.
    const question = await Question.findOne({
      _id: live.questionId,
      eventId,
      roundNumber: round,
      status: "PUBLISHED",
    })
      .select("options")
      .lean<any>();

    if (!question) {
      return NextResponse.json(
        { ok: false, error: "Current question not found" },
        { status: 404 },
      );
    }

    const validOption = question.options?.some(
      (option: any) => String(option.key) === optionKey,
    );

    if (!validOption) {
      return NextResponse.json(
        { ok: false, error: "Invalid option for this question" },
        { status: 400 },
      );
    }

    // Use the current question index rather than searching by ID.
    // This is important when an assignment contains duplicate IDs.
    const historyIndex = Number(live.questionIndex);

    const historyItem = live.questionHistory?.[historyIndex];

    if (
      !historyItem ||
      String(historyItem.questionId) !== String(live.questionId)
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Question history does not match the current question",
        },
        { status: 409 },
      );
    }

    // Atomic update with version protection.
    const updatedLive = await LiveSession.findOneAndUpdate(
      {
        _id: live._id,
        eventId,
        roundNumber: round,
        teamId: live.teamId,
        questionId: live.questionId,
        questionIndex: historyIndex,
        status: { $in: ["RUNNING", "PAUSED"] },
        evaluatedAt: null,
        publicVersion: live.publicVersion,
      },
      {
        $set: {
          [`questionHistory.${historyIndex}.selectedOption`]: optionKey,
          [`questionHistory.${historyIndex}.decision`]: null,
          [`questionHistory.${historyIndex}.marksAwarded`]: 0,
          [`questionHistory.${historyIndex}.completedAt`]: null,
        },
        $inc: {
          publicVersion: 1,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!updatedLive) {
      return NextResponse.json(
        {
          ok: false,
          error: "Live session changed. Refresh and try again.",
        },
        { status: 409 },
      );
    }

    // Notify connected clients.
    try {
      await publishLiveUpdate(String(eventId), {
        action: "ANSWER_SELECTED",
        version: updatedLive.publicVersion,
      });
    } catch (error) {
      console.error("Ably publish failed:", error);
    }

    return NextResponse.json({
      ok: true,
      message: "Team answer saved successfully",
      selectedOption: optionKey,
      questionId: String(updatedLive.questionId),
      questionIndex: updatedLive.questionIndex,
      version: updatedLive.publicVersion,
    });
  } catch (error) {
    console.error("LIVE ANSWER ERROR:", error);

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Failed to save team answer",
      },
      { status: 500 },
    );
  }
}
