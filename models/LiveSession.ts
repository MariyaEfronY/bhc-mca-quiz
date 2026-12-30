import mongoose, { Schema, models, model } from "mongoose";

const QuestionHistorySchema = new Schema(
  {
    questionId: {
      type: Schema.Types.ObjectId,
      ref: "Question",
      required: true,
    },

    // Option selected by the organizer
    selectedOption: {
      type: String,
      default: null,
    },

    // Evaluation decision
    decision: {
      type: String,
      enum: ["CORRECT", "INCORRECT", "PASS"],
      default: null,
    },

    marksAwarded: {
      type: Number,
      default: 0,
    },

    answerRevealed: {
      type: Boolean,
      default: false,
    },

    completedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false },
);

const LiveSessionSchema = new Schema(
  {
    eventId: {
      type: Schema.Types.ObjectId,
      ref: "Event",
      required: true,
    },

    roundNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 3,
    },

    status: {
      type: String,
      enum: [
        "READY",
        "RUNNING",
        "PAUSED",
        "ANSWERED",
        "REVEALED",
        "TEAM_COMPLETED",
        "TIME_EXPIRED",
        "ROUND_COMPLETED",
      ],
      default: "READY",
    },

    teamId: {
      type: Schema.Types.ObjectId,
      ref: "Team",
    },

    questionId: {
      type: Schema.Types.ObjectId,
      ref: "Question",
    },

    questionIndex: {
      type: Number,
      default: 0,
      min: 0,
    },

    questionHistory: {
      type: [QuestionHistorySchema],
      default: [],
    },

    timerStartedAt: {
      type: Date,
      default: null,
    },

    remainingSeconds: {
      type: Number,
      default: null,
      min: 0,
    },

    pausedAt: {
      type: Date,
      default: null,
    },

    answerRevealed: {
      type: Boolean,
      default: false,
    },

    publicVersion: {
      type: Number,
      default: 0,
    },

    configSnapshot: {
      type: Schema.Types.Mixed,
      default: null,
    },

    evaluatedAt: {
      type: Date,
      default: null,
    },

    totalMarks: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true },
);

LiveSessionSchema.index({ eventId: 1, roundNumber: 1 }, { unique: true });

const LiveSession =
  models.LiveSession || model("LiveSession", LiveSessionSchema);

export default LiveSession;
