const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");
const Test = require("../../models/teacherTestModel");
const User = require("../../models/user"); // 🔥 ADD THIS
const Teacher = require("../../models/Teacher"); // 🔥 ADD THIS

router.get("/", async (req, res) => {

  try {

    // ================= FETCH ALL TESTS =================

    let tests = await Test.find({

      status: "published",
      visibility: "public"

    })

    .populate({
      path: "createdBy",
      select: "_id name followers profileImage"
    })

    .sort({ createdAt: -1 });



    // ================= RECOMMENDATION SYSTEM =================

    const userId = req.session.userId;

    if (userId) {

      // ================= FIND CURRENT USER =================

      let currentUser =
        await User.findById(userId)
        .populate("viewHistory.test");



      // ================= TEACHER LOGIN SUPPORT =================

      if (!currentUser) {

        currentUser =
          await Teacher.findById(userId)
          .populate("viewHistory.test");

      }



      // ================= IF USER HISTORY EXISTS =================

      if (

        currentUser &&
        currentUser.viewHistory &&
        currentUser.viewHistory.length > 0

      ) {

        let subjectCount = {};
        let teacherCount = {};



        // ================= HISTORY LOOP =================

        currentUser.viewHistory.forEach(item => {

          if (!item.test) return;



          // ================= SUBJECT COUNT =================

          if (item.test.subject) {

            const sub =
              item.test.subject
              .toLowerCase();

            subjectCount[sub] =
              (subjectCount[sub] || 0) + 1;

          }



          // ================= TEACHER COUNT =================

          if (item.test.createdBy) {

            const teacherId =
              item.test.createdBy.toString();

            teacherCount[teacherId] =
              (teacherCount[teacherId] || 0) + 1;

          }

        });



        // ================= FIND TOP SUBJECT =================

        let topSubject = "";
        let maxSubject = 0;

        for (let sub in subjectCount) {

          if (subjectCount[sub] > maxSubject) {

            maxSubject =
              subjectCount[sub];

            topSubject =
              sub;

          }

        }



        // ================= FIND TOP TEACHER =================

        let topTeacher = "";
        let maxTeacher = 0;

        for (let teacher in teacherCount) {

          if (teacherCount[teacher] > maxTeacher) {

            maxTeacher =
              teacherCount[teacher];

            topTeacher =
              teacher;

          }

        }



        // ================= FINAL SORTING =================

        tests.sort((a, b) => {

          let scoreA = 0;
          let scoreB = 0;



          // ================= SUBJECT MATCH =================

          if (

            topSubject &&
            a.subject &&
            a.subject.toLowerCase().includes(topSubject)

          ) {

            scoreA += 1000;

          }

          if (

            topSubject &&
            b.subject &&
            b.subject.toLowerCase().includes(topSubject)

          ) {

            scoreB += 1000;

          }



          // ================= SAME TEACHER BOOST =================

          if (

            topTeacher &&
            a.createdBy &&
            a.createdBy._id &&
            a.createdBy._id.toString() === topTeacher

          ) {

            scoreA += 2000;

          }

          if (

            topTeacher &&
            b.createdBy &&
            b.createdBy._id &&
            b.createdBy._id.toString() === topTeacher

          ) {

            scoreB += 2000;

          }



          // ================= RELATED NAME BOOST =================

          if (

            topSubject &&
            a.name &&
            a.name.toLowerCase().includes(topSubject)

          ) {

            scoreA += 300;

          }

          if (

            topSubject &&
            b.name &&
            b.name.toLowerCase().includes(topSubject)

          ) {

            scoreB += 300;

          }



          // ================= TRENDING BONUS =================

          scoreA += (a.views || 0) * 0.2;
          scoreB += (b.views || 0) * 0.2;



          // ================= LIKE BONUS =================

          scoreA += (a.likes || 0) * 5;
          scoreB += (b.likes || 0) * 5;



          return scoreB - scoreA;

        });

      }

    }



    // ================= RENDER PAGE =================

    res.render(
      "NationalTestSeries/NationalTest",
      {
        tests,
        user: res.locals.user
      }
    );

  }

  catch (err) {

    console.log(
      "RECOMMENDATION ERROR:",
      err
    );

    res.send(
      "Error loading tests"
    );

  }

});


router.post("/like/:id", async (req, res) => {
  try {

    const testId = req.params.id;
    const userId = req.session.userId;

    // 🔐 LOGIN REQUIRED
    if (!userId) {
      return res.status(401).json({
        success: false,
        loginRequired: true,
        message: "Please login first"
      });
    }

    const test = await Test.findById(testId);

    if (!test) {
      return res.status(404).json({
        msg: "Test not found"
      });
    }

    const alreadyLiked =
      test.likedBy.includes(userId);

    if (alreadyLiked) {

      test.likes = Math.max(0, test.likes - 1);
      test.likedBy.pull(userId);

    } else {

      test.likes += 1;
      test.likedBy.push(userId);

    }

    await test.save();

    res.json({
      success: true,
      likes: test.likes,
      liked: !alreadyLiked
    });

  } catch (err) {

    console.log(err);

    res.status(500).json({
      msg: "Server error"
    });

  }
});
async function renderTestPlayer(req, res, test) {
  if (!test) {
    return res.status(404).send("❌ Test not found");
  }

  // ✅ VIEWS
  test.views += 50;
  await test.save();

  // 🔥 HISTORY SAVE (FINAL FIX)
  const userId = req.session.userId;

  if (userId) {
    // ✅ user me save
    await User.findByIdAndUpdate(userId, {
      $push: {
        viewHistory: {
          test: test._id,
          viewedAt: new Date()
        }
      }
    });

    // ✅ teacher me save
    await Teacher.findByIdAndUpdate(userId, {
      $push: {
        viewHistory: {
          test: test._id,
          viewedAt: new Date()
        }
      }
    }, { new: true, upsert: false });
  }

  res.render("NationalTestSeries/NationalTestPage", {
    questions: test.questions || [],
    testTitle: test.name,
    duration: test.duration || 60,
    testId: test._id,
    user: res.locals.user
  });
}

router.get("/link/:teacherSlug/:code", async (req, res) => {
  try {
    const shareSlug = `${req.params.teacherSlug}/${req.params.code}`;
    let test = await Test.findOne({ shareSlug });
    if (!test && mongoose.isValidObjectId(req.params.code)) {
      test = await Test.findById(req.params.code);
    }
    return await renderTestPlayer(req, res, test);
  } catch (err) {
    console.log(err);
    res.status(500).send("❌ Server Error");
  }
});

router.get("/test/:id", async (req, res) => {
  try {
    const test = await Test.findById(req.params.id);
    return await renderTestPlayer(req, res, test);
  } catch (err) {
    console.log(err);
    res.send("❌ Server Error");
  }
});
router.get("/history", async (req, res) => {
  try {
    const userId = req.session.userId;

    if (!userId) {
      return res.send("❌ Please login first");
    }

    let history = [];

    // 🔥 पहले user check
    let user = await User.findById(userId)
      .populate({
        path: "viewHistory.test",
        populate: { path: "createdBy", select: "_id name profileImage" }
      });

    if (user && user.viewHistory.length > 0) {
      history = user.viewHistory;
    } else {
      // 🔥 फिर teacher check
      let teacher = await Teacher.findById(userId)
        .populate({
          path: "viewHistory.test",
          populate: { path: "createdBy", select: "_id name profileImage" }
        });

      if (teacher) {
        history = teacher.viewHistory;
      }
    }

    // 🔥 null test हटाओ
    history = history.filter(item => item.test);

    res.render("NationalTestSeries/History", {
      history,
      user: res.locals.user
    });

  } catch (err) {
    console.log(err);
    res.send("Error loading history");
  }
});

// ================= DELETE SINGLE HISTORY =================
router.delete("/history/delete/:id", async (req, res) => {
  try {
    const userId = req.session.userId;

    // 🔐 LOGIN CHECK
    if (!userId) {
      return res.status(401).json({ success: false, msg: "Login required" });
    }

    const historyId = req.params.id;

    // ✅ USER se delete
    let user = await User.findById(userId);

    if (user) {
      user.viewHistory = user.viewHistory.filter(
        item => item._id.toString() !== historyId
      );
      await user.save();
    }

    // ✅ TEACHER se delete
    let teacher = await Teacher.findById(userId);

    if (teacher) {
      teacher.viewHistory = teacher.viewHistory.filter(
        item => item._id.toString() !== historyId
      );
      await teacher.save();
    }

    res.json({ success: true });

  } catch (err) {
    console.log("HISTORY DELETE ERROR:", err);
    res.status(500).json({ success: false });
  }
});
// ================= CLEAR ALL HISTORY =================
router.post("/history/clear", async (req, res) => {
  try {
    const userId = req.session.userId;

    if (!userId) {
      return res.status(401).json({ msg: "Login required" });
    }

    await User.findByIdAndUpdate(userId, { viewHistory: [] });
    await Teacher.findByIdAndUpdate(userId, { viewHistory: [] });

    res.json({ success: true });

  } catch (err) {
    console.log(err);
    res.status(500).json({ success: false });
  }
});
module.exports = router;