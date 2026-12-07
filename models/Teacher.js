const mongoose = require("mongoose");

const teacherSchema = new mongoose.Schema(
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

    otp: { type: String },
    otpExpiry: { type: Date },

    // 🔥 ADD THIS (VERY IMPORTANT)
    viewHistory: [
      {
        test: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "TeacherTest"
        },
        viewedAt: {
          type: Date,
          default: Date.now
        }
      }
    ],// 🔥 FOLLOWERS (kaun kaun follow kar raha)
// 🔥 FOLLOWERS
followers: [
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: "followers.model"
    },

    model: {
      type: String,
      enum: ["User", "Teacher"]
    }
  }
],

// 🔥 FOLLOWING
following: [
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: "following.model"
    },

    model: {
      type: String,
      enum: ["User", "Teacher"]
    }
  }
],

    channelName: {
      type: String,
      default: ""
    },
    channelBio: {
      type: String,
      default: ""
    },
    emailPreferences: {
      type: Boolean,
      default: false
    },
    preferredLanguage: {
      type: String,
      enum: ["English", "Hindi"],
      default: "English"
    },
    privacySettings: {
      showProfilePublicly: { type: Boolean, default: true },
      saveViewHistory: { type: Boolean, default: true },
      pauseHistory: { type: Boolean, default: false }
    },
    mutedTeachers: [
      {
        type: mongoose.Schema.Types.ObjectId
      }
    ],
    isSuspended: {
      type: Boolean,
      default: false
    },
    suspendedReason: {
      type: String,
      default: ""
    },
    suspendedAt: {
      type: Date,
      default: null
    },
    lastLoginAt: {
      type: Date,
      default: null
    },
    loginCount: {
      type: Number,
      default: 0
    }
  },
  { timestamps: true }
);

module.exports = mongoose.models.Teacher || mongoose.model("Teacher", teacherSchema);