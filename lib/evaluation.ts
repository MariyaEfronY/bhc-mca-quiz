import mongoose from "mongoose";

import Question from "@/models/Question";
import Evaluation from "@/models/Evaluation";
import LiveSession from "@/models/LiveSession";

type Decision = "CORRECT" | "INCORRECT" | "PASS";

interface EvaluationInput {
  liveSessionId: string;
  evaluatedBy: string;
}

export async function evaluateTeamAttempt({
  liveSessionId,
  evaluatedBy,
}: EvaluationInput) {
  if (
    !mongoose.Types.ObjectId.isValid(liveSessionId) ||
    !mongoose.Types.ObjectId.isValid(evaluatedBy)
  ) {
    throw new Error("Invalid evaluation identifiers");
  }

  const live = await LiveSession.findById(liveSessionId);

  if (!live) {
    throw new Error("Live session not found");
  }

  if (!live.teamId) {
    throw new Error("No team is assigned to this session");
  }

  if (live.evaluatedAt) {
    return {
      alreadyEvaluated: true,
      totalMarks: live.totalMarks,
    };
  }

  const history = live.questionHistory || [];

  if (!history.length) {
    throw new Error("No question history found");
  }

  const config = live.configSnapshot;

  const correctMarks = Number(config?.scoring?.correctMarks ?? 1);
  const negativeMarks = Number(config?.scoring?.negativeMarks ?? 0);

  const questionIds = history.map((item: any) => item.questionId);

  const questions = await Question.find({
    _id: { $in: questionIds },
    eventId: live.eventId,
    roundNumber: live.roundNumber,
  })
    .select("+correctAnswer")
    .lean();

  const questionMap = new Map(
    questions.map((question: any) => [String(question._id), question]),
  );

  const results = [];

  let totalMarks = 0;

  for (const item of history as any[]) {
    const question = questionMap.get(String(item.questionId)) as any;

    if (!question) {
      throw new Error(`Question not found: ${String(item.questionId)}`);
    }

    const selectedOption = item.selectedOption || null;

    let decision: Decision = "PASS";
    let marksAwarded = 0;

    if (selectedOption !== null) {
      if (selectedOption === question.correctAnswer) {
        decision = "CORRECT";
        marksAwarded = correctMarks;
      } else {
        decision = "INCORRECT";
        marksAwarded = -negativeMarks;
      }
    }

    totalMarks += marksAwarded;

    results.push({
      eventId: live.eventId,
      roundNumber: live.roundNumber,
      teamId: live.teamId,
      questionId: item.questionId,
      decision,
      marksAwarded,
      evaluatedBy,
    });
  }

  // Save evaluations using the existing unique index.
  // Re-running finalization will update rather than duplicate records.
  for (const result of results) {
    const existing = await Evaluation.findOne({
      eventId: result.eventId,
      teamId: result.teamId,
      questionId: result.questionId,
    });

    if (existing) {
      existing.roundNumber = result.roundNumber;
      existing.decision = result.decision;
      existing.marksAwarded = result.marksAwarded;
      existing.evaluatedBy = result.evaluatedBy;
      existing.revision = (existing.revision || 0) + 1;

      await existing.save();
    } else {
      await Evaluation.create({
        ...result,
        revision: 1,
      });
    }
  }

  // Update question history with evaluation results.
  for (let i = 0; i < history.length; i++) {
    history[i].decision = results[i].decision;
    history[i].marksAwarded = results[i].marksAwarded;
    history[i].answerRevealed = true;
    history[i].completedAt = new Date();
  }

  live.questionHistory = history;
  live.totalMarks = totalMarks;
  live.evaluatedAt = new Date();
  live.answerRevealed = true;

  await live.save();

  return {
    alreadyEvaluated: false,
    totalMarks,
    results: results.map((result) => ({
      questionId: String(result.questionId),
      decision: result.decision,
      marksAwarded: result.marksAwarded,
    })),
  };
}
