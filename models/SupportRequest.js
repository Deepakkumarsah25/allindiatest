const mongoose = require("mongoose");

const supportRequestSchema = new mongoose.Schema(
  {
    ticketCode: { type: String, required: true, unique: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, default: null },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 140 },
    category: {
      type: String,
      enum: [
        "Account & Login",
        "Creating Tests & AI",
        "Draft Links & S.No",
        "Results & Ranking",
        "Monetization & Payouts",
        "Technical Issue",
        "Other"
      ],
      default: "Other"
    },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    status: { type: String, enum: ["Open", "In Progress", "Resolved"], default: "Open" }
  },
  { timestamps: true }
);

module.exports = mongoose.model("SupportRequest", supportRequestSchema);
