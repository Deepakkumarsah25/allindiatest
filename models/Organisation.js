const mongoose = require("mongoose");

const organisationSchema = new mongoose.Schema(
  {
    name: String,
    email: String,
    password: String,
    phone: String,
    role: String,
    profileImage: {
      type: String,
      default: ""
    },
    organisationType: String,

    // 🔥 ADD THIS
    otp: { type: String },
    otpExpiry: { type: Date },

    channelName: { type: String, default: "" },
    channelBio: { type: String, default: "" },
    emailPreferences: { type: Boolean, default: false },
    preferredLanguage: { type: String, enum: ["English", "Hindi"], default: "English" },
    privacySettings: {
      showProfilePublicly: { type: Boolean, default: true },
      saveViewHistory: { type: Boolean, default: true },
      pauseHistory: { type: Boolean, default: false }
    },
    isSuspended: { type: Boolean, default: false },
    suspendedReason: { type: String, default: "" },
    suspendedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    loginCount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

module.exports = mongoose.model("Organisation", organisationSchema);
