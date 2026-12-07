const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true
    },
    recipientModel: {
      type: String,
      enum: ["User", "Teacher"],
      default: "User"
    },
    teacher: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      refPath: "teacherModel"
    },
    teacherModel: {
      type: String,
      enum: ["Teacher", "User"],
      default: "Teacher"
    },
    test: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TeacherTest",
      required: true
    },
    teacherName: {
      type: String,
      default: "Teacher"
    },
    teacherImage: {
      type: String,
      default: ""
    },
    testName: {
      type: String,
      required: true
    },
    testThumbnail: {
      type: String,
      default: ""
    },
    testLink: {
      type: String,
      required: true
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true
    },
    isHidden: {
      type: Boolean,
      default: false
    }
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, isHidden: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, test: 1 }, { unique: true });

module.exports =
  mongoose.models.Notification ||
  mongoose.model("Notification", notificationSchema);
