const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const Test = require("../../models/teacherTestModel");
const User = require("../../models/user"); // 🔥 ADD THIS
const Teacher = require("../../models/Teacher"); // 🔥 ADD THIS
const Organisation = require("../../models/Organisation");
const TeacherDraftStudent = require("../../models/TeacherDraftStudent");
const DraftTestAttempt = require("../../models/DraftTestAttempt");
const { emitTeacherDraftEvent } = require("../../utils/draftLiveEvents");

function getLoggedCreatorId(req) {
  if (req.session?.userId) return req.session.userId.toString();
  const token = req.cookies?.token;
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || "secret123");
      if (decoded?.userId) return decoded.userId.toString();
    } catch (_) {}
  }
  return null;
}

async function findTeacherInfo(teacherId) {
  if (!teacherId) return { _id: null, name: "Teacher", profileImage: "" };
  const acc =
    (await Teacher.findById(teacherId).select("_id name channelName profileImage").lean()) ||
    (await User.findById(teacherId).select("_id name channelName profileImage").lean()) ||
    (await Organisation.findById(teacherId).select("_id name channelName profileImage").lean());
  return acc
    ? {
        _id: acc._id,
        name: (acc.channelName && acc.channelName.trim()) || acc.name || "Teacher",
        profileImage: acc.profileImage || ""
      }
    : { _id: teacherId, name: "Teacher", profileImage: "" };
}

function normalizePhone10(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

function parseSno(val) {
  const n = parseInt(val, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function sanitizeQuestionsForDraftStudent(questions) {
  return (Array.isArray(questions) ? questions : []).map((q) => {
    const obj = typeof q.toObject === "function" ? q.toObject() : { ...q };
    if (Array.isArray(obj.options)) {
      obj.options = obj.options.map((opt) =>
        typeof opt === "string" ? opt : { _id: opt._id, text: opt.text }
      );
    }
    return obj;
  });
}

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
async function renderTestPlayer(req, res, test, options = {}) {
  if (!test) {
    return res.status(404).send("❌ Test not found");
  }

  const loggedUserId = getLoggedCreatorId(req);
  const teacherIdStr = test.createdBy ? test.createdBy.toString() : "";
  const isCreatorOwner = Boolean(loggedUserId && teacherIdStr && loggedUserId === teacherIdStr);
  const isDraftTest = test.status !== "published" || test.visibility === "private" || Boolean(options.viaShareLink);

  // Draft test / shareable link gate (unless creator is previewing from /test/:id)
  if (isDraftTest && !(isCreatorOwner && !options.viaShareLink)) {
    const testIdStr = test._id.toString();
    const querySno = parseSno(req.query.sno);
    if (querySno) {
      if (!req.session.draftTestSerials) req.session.draftTestSerials = {};
      req.session.draftTestSerials[testIdStr] = querySno;
    }
    const activeSno = querySno || parseSno(req.session?.draftTestSerials?.[testIdStr]);

    const isStartLaunch = req.query.start === "1";
    if (req.query.switch === "1" && req.session?.verifiedDraftStudents?.[teacherIdStr]) {
      delete req.session.verifiedDraftStudents[teacherIdStr];
    }

    const sessionEntry = req.session?.verifiedDraftStudents?.[teacherIdStr];
    let verifiedStudent = null;
    if (isStartLaunch && sessionEntry?.studentId && teacherIdStr) {
      verifiedStudent = await TeacherDraftStudent.findOne({
        _id: sessionEntry.studentId,
        teacherId: test.createdBy
      }).lean();
    }

    if (!verifiedStudent) {
      const teacher = await findTeacherInfo(test.createdBy);
      const returnUrl = req.originalUrl.split("?")[0];
      return res.render("NationalTestSeries/DraftStudentGate", {
        test: {
          _id: test._id,
          name: test.name,
          subject: test.subject || "General",
          duration: test.duration || 60,
          description: test.description || "",
          questionsCount: Array.isArray(test.questions) ? test.questions.length : 0
        },
        teacher,
        returnUrl,
        sno: activeSno
      });
    }

    test.views += 50;
    await test.save();

    return res.render("NationalTestSeries/NationalTestPage", {
      questions: sanitizeQuestionsForDraftStudent(test.questions || []),
      testTitle: test.name,
      duration: test.duration || 60,
      testId: test._id,
      user: res.locals.user,
      isDraftTest: true,
      isDraftStudentMode: true,
      draftSno: activeSno,
      draftStudent: {
        _id: verifiedStudent._id,
        name: verifiedStudent.name,
        email: verifiedStudent.email,
        phone: verifiedStudent.phone
      },
      switchStudentUrl:
        req.originalUrl.split("?")[0] +
        "?switch=1" +
        (activeSno ? `&sno=${encodeURIComponent(activeSno)}` : "")
    });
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
    user: res.locals.user,
    isDraftTest,
    isDraftStudentMode: false,
    draftStudent: null,
    switchStudentUrl: ""
  });
}

router.get("/link/:teacherSlug/:code", async (req, res) => {
  try {
    const shareSlug = `${req.params.teacherSlug}/${req.params.code}`;
    let test = await Test.findOne({ shareSlug });
    if (!test && mongoose.isValidObjectId(req.params.code)) {
      test = await Test.findById(req.params.code);
    }
    return await renderTestPlayer(req, res, test, { viaShareLink: true });
  } catch (err) {
    console.log(err);
    res.status(500).send("❌ Server Error");
  }
});

router.get("/test/:id", async (req, res) => {
  try {
    const test = await Test.findById(req.params.id);
    return await renderTestPlayer(req, res, test, { viaShareLink: false });
  } catch (err) {
    console.log(err);
    res.send("❌ Server Error");
  }
});

// ================= DRAFT STUDENT REGISTRATION (TEACHER-SCOPED) =================
router.post("/draft-student/register", async (req, res) => {
  try {
    const { testId, name, email, phone } = req.body || {};
    if (!testId || !mongoose.isValidObjectId(testId)) {
      return res.status(400).json({ success: false, message: "Invalid test link." });
    }

    const test = await Test.findById(testId).select("_id createdBy name").lean();
    if (!test || !test.createdBy) {
      return res.status(404).json({ success: false, message: "Test not found." });
    }

    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").toLowerCase().trim();
    const cleanPhone = normalizePhone10(phone);

    if (cleanName.length < 2) {
      return res.status(400).json({ success: false, message: "Please enter your full name." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Please enter a valid Gmail / email address." });
    }
    if (!/^[0-9]{10}$/.test(cleanPhone)) {
      return res.status(400).json({ success: false, message: "Please enter a valid 10-digit phone number." });
    }

    const savedStudent = await TeacherDraftStudent.findOneAndUpdate(
      { teacherId: test.createdBy, email: cleanEmail },
      {
        $set: {
          name: cleanName,
          phone: cleanPhone,
          registeredViaTestId: test._id,
          lastVerifiedAt: new Date()
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );

    if (!req.session.verifiedDraftStudents) {
      req.session.verifiedDraftStudents = {};
    }
    req.session.verifiedDraftStudents[test.createdBy.toString()] = {
      studentId: savedStudent._id.toString(),
      name: savedStudent.name,
      email: savedStudent.email,
      phone: savedStudent.phone
    };
    const bodySno = parseSno(req.body?.sno);
    if (bodySno) {
      if (!req.session.draftTestSerials) req.session.draftTestSerials = {};
      req.session.draftTestSerials[test._id.toString()] = bodySno;
    }

    req.session.save((saveErr) => {
      if (saveErr) console.error("REGISTER SESSION SAVE ERR:", saveErr);
      emitTeacherDraftEvent(test.createdBy, "student_registered", {
        testId: test._id.toString(),
        sno: bodySno || null,
        name: savedStudent.name,
        email: savedStudent.email
      });
      return res.json({
        success: true,
        email: cleanEmail,
        message: "Registration complete! Starting your test..."
      });
    });
  } catch (err) {
    console.error("DRAFT STUDENT REGISTER ERROR:", err);
    return res.status(500).json({ success: false, message: "Server error while saving student details." });
  }
});

// ================= DRAFT STUDENT GMAIL VERIFY =================
router.post("/draft-student/verify", async (req, res) => {
  try {
    const { testId, email } = req.body || {};
    if (!testId || !mongoose.isValidObjectId(testId)) {
      return res.status(400).json({ success: false, message: "Invalid test link." });
    }

    const test = await Test.findById(testId).select("_id createdBy").lean();
    if (!test || !test.createdBy) {
      return res.status(404).json({ success: false, message: "Test not found." });
    }

    const cleanEmail = String(email || "").toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Please enter your registered Gmail address." });
    }

    const student = await TeacherDraftStudent.findOne({
      teacherId: test.createdBy,
      email: cleanEmail
    });

    if (!student) {
      return res.status(404).json({
        success: false,
        notFound: true,
        message: "This Gmail is not registered with this teacher yet. Please register your Name, Gmail & Phone first."
      });
    }

    student.lastVerifiedAt = new Date();
    await student.save();

    if (!req.session.verifiedDraftStudents) {
      req.session.verifiedDraftStudents = {};
    }
    req.session.verifiedDraftStudents[test.createdBy.toString()] = {
      studentId: student._id.toString(),
      name: student.name,
      email: student.email,
      phone: student.phone
    };
    const bodySno = parseSno(req.body?.sno);
    if (bodySno) {
      if (!req.session.draftTestSerials) req.session.draftTestSerials = {};
      req.session.draftTestSerials[test._id.toString()] = bodySno;
    }

    req.session.save((saveErr) => {
      if (saveErr) console.error("SESSION SAVE ERR:", saveErr);
      emitTeacherDraftEvent(test.createdBy, "student_verified", {
        testId: test._id.toString(),
        sno: bodySno || null,
        name: student.name,
        email: student.email
      });
      return res.json({
        success: true,
        student: { name: student.name, email: student.email }
      });
    });
  } catch (err) {
    console.error("DRAFT STUDENT VERIFY ERROR:", err);
    return res.status(500).json({ success: false, message: "Server error during Gmail verification." });
  }
});

// ================= DRAFT TEST SUBMIT (SERVER-GRADED, HIDDEN FROM STUDENT) =================
router.post("/draft-test/submit", async (req, res) => {
  try {
    const { testId, answers, timeTaken } = req.body || {};
    if (!testId || !mongoose.isValidObjectId(testId)) {
      return res.status(400).json({ success: false, msg: "Invalid test ID" });
    }

    const test = await Test.findById(testId).lean();
    if (!test || !test.createdBy) {
      return res.status(404).json({ success: false, msg: "Test not found" });
    }

    const teacherIdStr = test.createdBy.toString();
    const sessionEntry = req.session?.verifiedDraftStudents?.[teacherIdStr];
    if (!sessionEntry?.studentId) {
      return res.status(401).json({ success: false, msg: "Please verify your Gmail before submitting." });
    }

    const student = await TeacherDraftStudent.findOne({
      _id: sessionEntry.studentId,
      teacherId: test.createdBy
    });
    if (!student) {
      return res.status(401).json({ success: false, msg: "Student verification expired. Please verify again." });
    }

    const submittedMap = new Map();
    if (Array.isArray(answers)) {
      answers.forEach((a) => {
        if (a && Number.isInteger(Number(a.questionIndex))) {
          submittedMap.set(Number(a.questionIndex), a.selectedIndex === null || a.selectedIndex === undefined ? null : Number(a.selectedIndex));
        }
      });
    }

    const testQuestions = Array.isArray(test.questions) ? test.questions : [];
    let attemptedCount = 0;
    let notAttemptedCount = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let score = 0;
    let totalMarks = 0;

    const breakdown = testQuestions.map((q, idx) => {
      const maxPoints = Number(q.points || 1);
      totalMarks += maxPoints;
      const options = Array.isArray(q.options) ? q.options : [];
      const correctOption = options.find((opt) => typeof opt === "object" && opt.isCorrect);
      const correctText = typeof correctOption === "string" ? correctOption : (correctOption?.text || "");
      const questionText = q.text || q.question_en || q.question_hi || "";

      const selectedIdx = submittedMap.has(idx) ? submittedMap.get(idx) : null;
      const isAttempted = selectedIdx !== null && selectedIdx >= 0 && selectedIdx < options.length;

      if (!isAttempted) {
        notAttemptedCount++;
        return {
          questionIndex: idx,
          questionText,
          selectedIndex: null,
          selectedText: "Not Attempted",
          correctText,
          isCorrect: false,
          status: "skipped",
          pointsEarned: 0,
          maxPoints
        };
      }

      attemptedCount++;
      const selectedOpt = options[selectedIdx];
      const selectedText = typeof selectedOpt === "string" ? selectedOpt : (selectedOpt?.text || "");
      const isCorrect = Boolean(
        (typeof selectedOpt === "object" && selectedOpt.isCorrect) ||
        (correctText && selectedText === correctText)
      );

      let pointsEarned = 0;
      if (isCorrect) {
        correctCount++;
        pointsEarned = maxPoints;
        score += maxPoints;
      } else {
        wrongCount++;
      }

      return {
        questionIndex: idx,
        questionText,
        selectedIndex: selectedIdx,
        selectedText,
        correctText,
        isCorrect,
        status: isCorrect ? "correct" : "wrong",
        pointsEarned,
        maxPoints
      };
    });

    const accuracy = attemptedCount > 0 ? Math.round((correctCount / attemptedCount) * 100) : 0;
    const finalSno =
      parseSno(req.body?.sno) ||
      parseSno(req.session?.draftTestSerials?.[test._id.toString()]) ||
      null;

    const attempt = await DraftTestAttempt.create({
      teacherId: test.createdBy,
      testId: test._id,
      testName: test.name,
      sno: finalSno,
      studentId: student._id,
      studentName: student.name,
      studentEmail: student.email,
      studentPhone: student.phone,
      totalQuestions: testQuestions.length,
      attemptedCount,
      notAttemptedCount,
      correctCount,
      wrongCount,
      score,
      totalMarks,
      accuracy,
      timeTaken: String(timeTaken || "0 sec"),
      answers: breakdown,
      submittedAt: new Date()
    });

    student.attemptsCount = Number(student.attemptsCount || 0) + 1;
    await student.save();

    req.session.lastDraftSubmission = {
      attemptId: attempt._id.toString(),
      testName: test.name,
      studentName: student.name,
      studentEmail: student.email,
      timeTaken: attempt.timeTaken,
      submittedAt: attempt.submittedAt
    };

    req.session.save(() => {
      emitTeacherDraftEvent(test.createdBy, "attempt_submitted", {
        attemptId: attempt._id.toString(),
        testId: test._id.toString(),
        testName: test.name,
        sno: finalSno,
        studentName: student.name,
        studentEmail: student.email,
        score
      });
      return res.json({
        success: true,
        redirectUrl: `/National-Test-Series/draft-submitted?attemptId=${encodeURIComponent(attempt._id)}`
      });
    });
  } catch (err) {
    console.error("DRAFT TEST SUBMIT ERROR:", err);
    return res.status(500).json({ success: false, msg: "Server error while submitting test." });
  }
});

// ================= DRAFT TEST SUBMITTED CONFIRMATION (NO SCORES/ANSWERS SHOWN) =================
router.get("/draft-submitted", async (req, res) => {
  let info = req.session?.lastDraftSubmission || null;
  const attemptId = req.query.attemptId;

  if ((!info || (attemptId && info.attemptId !== String(attemptId))) && attemptId && mongoose.isValidObjectId(attemptId)) {
    const doc = await DraftTestAttempt.findById(attemptId)
      .select("testName studentName studentEmail timeTaken submittedAt teacherId")
      .lean();
    if (doc) {
      const sessionVerified = req.session?.verifiedDraftStudents?.[doc.teacherId?.toString()];
      if (sessionVerified && sessionVerified.email === doc.studentEmail) {
        info = {
          attemptId: doc._id.toString(),
          testName: doc.testName,
          studentName: doc.studentName,
          studentEmail: doc.studentEmail,
          timeTaken: doc.timeTaken,
          submittedAt: doc.submittedAt
        };
      }
    }
  }

  return res.render("NationalTestSeries/DraftTestSubmitted", {
    submission: info
  });
});
router.get("/history", async (req, res) => {
  try {
    const userId = req.session.userId;

    if (!userId) {
      return res.send("❌ Please login first");
    }

    let history = [];

    // Check user history first
    let user = await User.findById(userId)
      .populate({
        path: "viewHistory.test",
        populate: { path: "createdBy", select: "_id name profileImage" }
      });

    if (user && user.viewHistory.length > 0) {
      history = user.viewHistory;
    } else {
      // Fallback to teacher history
      let teacher = await Teacher.findById(userId)
        .populate({
          path: "viewHistory.test",
          populate: { path: "createdBy", select: "_id name profileImage" }
        });

      if (teacher) {
        history = teacher.viewHistory;
      }
    }

    // Filter out deleted or missing test references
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