const mongoose = require("mongoose");

const payoutRequestSchema = new mongoose.Schema(
  {
    applicantId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true
    },
    fullName: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    bankName: { type: String, default: "" },
    accountNumber: { type: String, default: "" },
    accountNumberMasked: { type: String, default: "" },
    ifscCode: { type: String, default: "" },
    upiId: { type: String, default: "" },
    status: {
      type: String,
      enum: ["Requested", "Paid", "Rejected"],
      default: "Requested"
    },
    verifiedByAdmin: { type: Boolean, default: false },
    transactionRef: { type: String, default: "" },
    requestedAt: { type: Date, default: Date.now },
    paidAt: { type: Date, default: null }
  },
  { timestamps: true }
);

module.exports =
  mongoose.models.PayoutRequest ||
  mongoose.model("PayoutRequest", payoutRequestSchema);
