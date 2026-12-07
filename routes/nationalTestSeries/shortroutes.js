const express = require("express");
const router = express.Router();

const TeacherTest = require("../../models/teacherTestModel");

// Shorts MCQ Route
router.get("/shorts-mcq", async (req, res) => {
  try {
    let tests = await TeacherTest.find({ status: "published", visibility: "public" })
      .populate("createdBy", "name channelName profileImage")
      .sort({ createdAt: -1 })
      .limit(15);

    if (!tests || tests.length === 0) {
      tests = await TeacherTest.find()
        .populate("createdBy", "name channelName profileImage")
        .sort({ createdAt: -1 })
        .limit(15);
    }

    const questions = [];

    tests.forEach((test) => {
      const creatorName =
        (test.createdBy?.channelName && test.createdBy.channelName.trim()) ||
        test.createdBy?.name ||
        "Educator";
      const creatorImage = test.createdBy?.profileImage || "";

      (test.questions || []).forEach((q) => {
        questions.push({
          text: q.text,
          options: q.options || [],
          testId: test._id,
          testName: test.name || "Practice Test",
          subject: test.subject || "General",
          teacher: {
            _id: test.createdBy?._id || null,
            name: creatorName,
            profileImage: creatorImage,
          },
        });
      });
    });

    res.render("NationalTestSeries/ShortsMCQ/Shortsmcq", { questions });
  } catch (err) {
    console.log("MCQ ERROR:", err);
    res.status(500).send("Error loading MCQ");
  }
});

module.exports = router;
