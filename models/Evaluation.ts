import { Schema, models, model } from "mongoose";

const EvaluationSchema = new Schema(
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

    teamId: {
      type: Schema.Types.ObjectId,
      ref: "Team",
      required: true,
    },

    questionId: {
      type: Schema.Types.ObjectId,
      ref: "Question",
      required: true,
    },

    decision: {
      type: String,
      enum: ["CORRECT", "INCORRECT", "PASS"],
      required: true,
    },

    marksAwarded: {
      type: Number,
      required: true,
      default: 0,
    },

    evaluatedBy: {
      type: Schema.Types.ObjectId,
      ref: "Account",
      required: true,
    },

    revision: {
      type: Number,
      default: 1,
      min: 1,
    },
  },
  {
    timestamps: true,
  },
);

EvaluationSchema.index(
  {
    eventId: 1,
    teamId: 1,
    questionId: 1,
  },
  {
    unique: true,
  },
);

const Evaluation = models.Evaluation || model("Evaluation", EvaluationSchema);

export default Evaluation;
