import mongoose, { Schema, models, model } from "mongoose";
const RoundConfigSchema = new Schema(
  {
    eventId: { type: Schema.Types.ObjectId, ref: "Event", required: true },
    roundNumber: { type: Number, min: 1, max: 3, required: true },
    name: { type: String, required: true },
    enabled: { type: Boolean, default: false },
    questionsPerTeam: { type: Number, default: 1, min: 1 },
    timer: {
      enabled: { type: Boolean, default: false },
      scope: { type: String, enum: ["TEAM", "QUESTION"], default: "TEAM" },
      durationSeconds: { type: Number, default: 60 },
    },
    revealMode: {
      type: String,
      enum: ["MANUAL", "AFTER_TEAM", "AFTER_QUESTION"],
      default: "MANUAL",
    },
    allowPass: { type: Boolean, default: false },
    allowReturnToPassed: { type: Boolean, default: false },
    scoring: {
      correctMarks: { type: Number, default: 1 },
      incorrectMarks: { type: Number, default: 0 },
      negativeMarks: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);
RoundConfigSchema.index({ eventId: 1, roundNumber: 1 }, { unique: true });
export default models.RoundConfig || model("RoundConfig", RoundConfigSchema);
