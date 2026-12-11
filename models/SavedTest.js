const mongoose = require("mongoose");

const savedTestSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true
    },
    testId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TeacherTest",
      required: true,
      index: true
    }
  },
  { timestamps: true }
);

savedTestSchema.index({ userId: 1, testId: 1 }, { unique: true });

module.exports = mongoose.model("SavedTest", savedTestSchema);
