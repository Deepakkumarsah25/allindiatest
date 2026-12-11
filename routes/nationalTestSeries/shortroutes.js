const express = require("express");
const router = express.Router();

const TeacherTest = require("../../models/teacherTestModel");
const {
  buildUserInterestProfile,
  rankTestsForUser,
  buildRecommendedShortsQuestions,
  recordSessionAffinity
} = require("../../utils/recommendationEngine");

// Shorts MCQ Route (Auto-Recommended by user history & active test topics)
router.get("/shorts-mcq", async (req, res) => {
  try {
    let tests = await TeacherTest.find({ status: "published", visibility: "public" })
      .populate("createdBy", "name channelName profileImage")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    if (!tests || tests.length === 0) {
      tests = await TeacherTest.find()
        .populate("createdBy", "name channelName profileImage")
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
    }

    const profile = await buildUserInterestProfile(req, tests);
    const rankedTests = rankTestsForUser(tests, profile);
    const questions = buildRecommendedShortsQuestions(rankedTests, 80);

    res.render("NationalTestSeries/ShortsMCQ/Shortsmcq", { questions });
  } catch (err) {
    console.log("MCQ ERROR:", err);
    res.status(500).send("Error loading MCQ");
  }
});

// Track Shorts MCQ practice interactions to refine personalized recommendations
router.post("/api/shorts-mcq/engage", (req, res) => {
  try {
    const { testId, testName, subject, teacherId } = req.body || {};
    recordSessionAffinity(req, {
      testId: testId || "",
      name: testName || "",
      subject: subject || "",
      teacherId: teacherId || ""
    });
    return res.json({ success: true });
  } catch (err) {
    return res.status(200).json({ success: false });
  }
});

module.exports = router;
