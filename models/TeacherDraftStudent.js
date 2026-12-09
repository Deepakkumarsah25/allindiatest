const mongoose = require("mongoose");

const teacherDraftStudentSchema = new mongoose.Schema(
  {
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      match: [/^[0-9]{10}$/, "Phone number must be 10 digits"]
    },
    registeredViaTestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TeacherTest",
      default: null
    },
    lastVerifiedAt: {
      type: Date,
      default: Date.now
    },
    attemptsCount: {
      type: Number,
      default: 0
    }
  },
  { timestamps: true }
);

teacherDraftStudentSchema.index({ teacherId: 1, email: 1 }, { unique: true });

module.exports =
  mongoose.models.TeacherDraftStudent ||
  mongoose.model("TeacherDraftStudent", teacherDraftStudentSchema);
