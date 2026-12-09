const mongoose = require("mongoose");

const answerBreakdownSchema = new mongoose.Schema(
  {
    questionIndex: { type: Number, required: true },
    questionText: { type: String, default: "" },
    selectedIndex: { type: Number, default: null },
    selectedText: { type: String, default: "Not Attempted" },
    correctText: { type: String, default: "" },
    isCorrect: { type: Boolean, default: false },
    status: { type: String, enum: ["correct", "wrong", "skipped"], default: "skipped" },
    pointsEarned: { type: Number, default: 0 },
    maxPoints: { type: Number, default: 1 }
  },
  { _id: false }
);

const draftTestAttemptSchema = new mongoose.Schema(
  {
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true
    },
    testId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TeacherTest",
      required: true,
      index: true
    },
    testName: {
      type: String,
      required: true
    },
    sno: {
      type: Number,
      default: null,
      index: true
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TeacherDraftStudent",
      required: true,
      index: true
    },
    studentName: {
      type: String,
      required: true,
      trim: true
    },
    studentEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true
    },
    studentPhone: {
      type: String,
      default: ""
    },
    totalQuestions: { type: Number, default: 0 },
    attemptedCount: { type: Number, default: 0 },
    notAttemptedCount: { type: Number, default: 0 },
    correctCount: { type: Number, default: 0 },
    wrongCount: { type: Number, default: 0 },
    score: { type: Number, default: 0 },
    totalMarks: { type: Number, default: 0 },
    accuracy: { type: Number, default: 0 },
    timeTaken: { type: String, default: "0 sec" },
    answers: [answerBreakdownSchema],
    submittedAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

draftTestAttemptSchema.index({ teacherId: 1, submittedAt: -1 });
draftTestAttemptSchema.index({ teacherId: 1, testId: 1, submittedAt: -1 });

module.exports =
  mongoose.models.DraftTestAttempt ||
  mongoose.model("DraftTestAttempt", draftTestAttemptSchema);
