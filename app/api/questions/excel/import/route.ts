import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";

import connectDB from "@/lib/mongodb";
import { readSession } from "@/lib/auth";
import Account from "@/models/Account";
import RoundConfig from "@/models/RoundConfig";
import Question from "@/models/Question";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    // Authentication
    const session = await readSession();

    if (!session || !["SUPER_ADMIN", "ORGANIZER"].includes(session.role)) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const body = await req.json();

    const { eventId, roundNumber, questions } = body;

    if (!mongoose.isValidObjectId(eventId)) {
      return NextResponse.json(
        { ok: false, error: "Invalid event ID." },
        { status: 400 },
      );
    }

    if (![1, 2, 3].includes(Number(roundNumber))) {
      return NextResponse.json(
        { ok: false, error: "Invalid round number." },
        { status: 400 },
      );
    }

    if (!Array.isArray(questions) || questions.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No questions provided." },
        { status: 400 },
      );
    }

    if (questions.length > 1000) {
      return NextResponse.json(
        { ok: false, error: "Maximum 1000 questions per import." },
        { status: 400 },
      );
    }

    await connectDB();

    // Organizer authorization
    if (session.role === "ORGANIZER") {
      const account = await Account.findById(session.sub).select(
        "eventId permissions status",
      );

      if (
        !account ||
        account.status !== "ACTIVE" ||
        String(account.eventId) !== String(eventId) ||
        !account.permissions?.includes("QUESTION_MANAGE")
      ) {
        return NextResponse.json(
          { ok: false, error: "Question management permission required." },
          { status: 403 },
        );
      }
    }

    // Confirm round exists
    const roundConfig = await RoundConfig.findOne({
      eventId,
      roundNumber: Number(roundNumber),
    });

    if (!roundConfig) {
      return NextResponse.json(
        { ok: false, error: "Round configuration not found." },
        { status: 409 },
      );
    }

    // Validate reviewed data again on the server
    const issues: string[] = [];

    const docs = questions.map((item: any, index: number) => {
      const question = String(item.question || "").trim();
      const questionType = String(item.questionType || "").toUpperCase();
      const correctAnswer = String(item.correctAnswer || "").trim();

      const options = Array.isArray(item.options)
        ? item.options.map((value: any) => String(value || "").trim())
        : [];

      if (!question) {
        issues.push(`Question ${index + 1}: Question is required.`);
      }

      if (!["TEXT", "MCQ"].includes(questionType)) {
        issues.push(`Question ${index + 1}: Invalid question type.`);
      }

      if (questionType === "MCQ") {
        if (options.length !== 4 || options.some((option: string) => !option)) {
          issues.push(
            `Question ${index + 1}: Four non-empty options are required.`,
          );
        }

        if (!["A", "B", "C", "D"].includes(correctAnswer.toUpperCase())) {
          issues.push(
            `Question ${index + 1}: Correct answer must be A, B, C or D.`,
          );
        }
      }

      if (questionType === "TEXT" && !correctAnswer) {
        issues.push(`Question ${index + 1}: Correct answer is required.`);
      }

      return {
        eventId,
        roundNumber: Number(roundNumber),
        sequence: index + 1,
        contentType: "TEXT",
        questionText: question,
        questionType,
        options:
          questionType === "MCQ"
            ? options.map((text: string, optionIndex: number) => ({
                key: ["A", "B", "C", "D"][optionIndex],
                type: "TEXT",
                text,
              }))
            : [],
        correctAnswer,
        explanation: String(item.explanation || "").trim(),
        status: "PUBLISHED",
      };
    });

    if (issues.length) {
      return NextResponse.json(
        {
          ok: false,
          error: "Question validation failed.",
          issues,
        },
        { status: 422 },
      );
    }

    // Insert reviewed questions
    const created = await Question.insertMany(docs, {
      ordered: true,
    });

    return NextResponse.json(
      {
        ok: true,
        message: "Reviewed questions imported successfully.",
        imported: created.length,
        eventId,
        roundNumber: Number(roundNumber),
        questionIds: created.map((item) => String(item._id)),
      },
      { status: 201 },
    );
  } catch (error: any) {
    console.error("REVIEWED QUESTION IMPORT ERROR:", error);

    return NextResponse.json(
      {
        ok: false,
        error: error?.message || "Question import failed.",
        code: error?.code || null,
      },
      { status: 500 },
    );
  }
}
