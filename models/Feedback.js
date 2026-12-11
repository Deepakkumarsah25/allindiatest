const mongoose = require("mongoose");

const feedbackSchema = new mongoose.Schema(
  {
    feedbackCode: { type: String, required: true, unique: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, default: null },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 140 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    category: {
      type: String,
      enum: [
        "App Experience",
        "Feature Suggestion",
        "Test & Exam Quality",
        "AI Generator",
        "Bug Report",
        "Other"
      ],
      default: "App Experience"
    },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    pageUrl: { type: String, trim: true, maxlength: 300, default: "" },
    status: { type: String, enum: ["New", "Reviewed"], default: "New" }
  },
  { timestamps: true }
);

module.exports = mongoose.model("Feedback", feedbackSchema);
