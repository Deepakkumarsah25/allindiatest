const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const TeacherTest = require("../../models/teacherTestModel");
const User = require("../../models/user");
const Teacher = require("../../models/Teacher");
const TeacherDraftStudent = require("../../models/TeacherDraftStudent");
const DraftTestAttempt = require("../../models/DraftTestAttempt");
const { notifyFollowersOnTestPublish } = require("../../utils/notificationHelper");
const { subscribeTeacherStream, emitTeacherDraftEvent } = require("../../utils/draftLiveEvents");
const upload = require("../../middlewares/upload");
const cloudinary =
  require("../../config/cloudinary");

const streamifier =
  require("streamifier");
// 🔥 TEMP STORE (user wise questions)
let tempQuestionsStore = {};
const inFlightCreatePromises = new Map();

function getAuthUser(req) {
  const token = req.cookies?.token;
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || "secret123");
      if (decoded?.userId) {
        return { userId: decoded.userId, role: decoded.role };
      }
    } catch (_) {
      // Fallback to active express-session if JWT cookie expired
    }
  }
  if (req.session?.userId) {
    return {
      userId: req.session.userId.toString(),
      role: req.session.userRole || "student",
    };
  }
  return null;
}

function slugifyName(name) {
  const cleaned = (name || "teacher")
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "teacher";
}

async function getCreatorName(userId) {
  const account =
    (await Teacher.findById(userId).select("name")) ||
    (await User.findById(userId).select("name"));
  return account?.name || "teacher";
}

async function buildShareLinkData(userId, existingTest = null) {
  const creatorName = await getCreatorName(userId);
  const teacherSlug = slugifyName(creatorName);

  if (existingTest?.shareLink && existingTest?.shareSlug && existingTest?.teacherSlug === teacherSlug) {
    return {
      teacherSlug: existingTest.teacherSlug,
      shareSlug: existingTest.shareSlug,
      shareLink: existingTest.shareLink,
    };
  }

  const code = crypto.randomBytes(4).toString("hex");
  const shareSlug = `${teacherSlug}/${code}`;
  const shareLink = `/National-Test-Series/link/${shareSlug}`;
  return { teacherSlug, shareSlug, shareLink };
}


function uploadToCloudinary(fileBuffer) {

  return new Promise((resolve, reject) => {

    const stream =
      cloudinary.uploader.upload_stream(

        {
          folder: "RID-Bharat-Thumbnails"
        },

        (error, result) => {

          if (error) {

            reject(error);

          } else {

            resolve(result);

          }

        }

      );

    streamifier
      .createReadStream(fileBuffer)
      .pipe(stream);

  });

}
// ================= SAVE TEMP QUESTIONS =================
router.post("/save-temp-questions", (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.status(401).json({
        success: false,
        loginRequired: true,
        msg: "Please login first"
      });
    }

    tempQuestionsStore[auth.userId] = req.body.questions || [];

    console.log("Saved Temp Questions:", tempQuestionsStore[auth.userId]);

    res.json({ success: true });
  } catch (err) {
    console.log(err);
    res.status(401).json({
      success: false,
      loginRequired: true,
      msg: "Session expired, please login again"
    });
  }
});


// ================= CREATE TEST =================
router.post(
  "/create-test",

  (req, res, next) => {

    if (
        req.headers["content-type"] &&
        req.headers["content-type"].includes("multipart/form-data")
    ) {

        upload.single("thumbnail")(req, res, function(err){

            if(err){

                console.log("MULTER ERROR:", err);

                return res.status(500).json({
                    success:false,
                    msg: err.message
                });

            }

            next();

        });

    }

    else {

        next();

    }

},

  async (req, res) => {

    try {

      console.log("BODY:", req.body);
      console.log("FILE:", req.file);

      const auth = getAuthUser(req);

      if (!auth) {

        return res.status(401).json({
          success: false,
          msg: "Login required"
        });

      }

      // Synchronize concurrent create-test requests before any await so both receive the single created result
      if (inFlightCreatePromises.has(auth.userId)) {
        try {
          const existingPayload = await inFlightCreatePromises.get(auth.userId);
          return res.json(existingPayload);
        } catch (inFlightErr) {
          return res.status(500).json({
            success: false,
            msg: inFlightErr?.message || "Server error"
          });
        }
      }

      const testName = (req.body.name || "").trim();
      const visibility = req.body.visibility || "private";
      const claimedQuestions = tempQuestionsStore[auth.userId] || [];
      if (claimedQuestions.length) {
        delete tempQuestionsStore[auth.userId];
      }

      const createPromise = (async () => {
        // Guard against rapid duplicate retries right after creation
        if (testName) {
          const recentDuplicate = await TeacherTest.findOne({
            createdBy: auth.userId,
            name: testName,
            visibility,
            createdAt: { $gte: new Date(Date.now() - 15000) }
          });
          if (recentDuplicate) {
            return {
              success: true,
              duplicatePrevented: true,
              msg:
                visibility === "private"
                  ? "Test link generated successfully"
                  : "Test created successfully",
              shareLink: recentDuplicate.shareLink,
              test: recentDuplicate
            };
          }
        }

        if (!claimedQuestions.length) {
          return {
            success: false,
            msg: "No questions found"
          };
        }

        const formattedQuestions =
          claimedQuestions.map((q) => {

            let options = [];

            if (
              q.type === "TF" ||
              q.type === "True/False"
            ) {

              options = [

                {
                  text: "True",
                  isCorrect:
                    q.correctAnswer === "True"
                },

                {
                  text: "False",
                  isCorrect:
                    q.correctAnswer === "False"
                }

              ];

            } else {

              options =
                (q.options || []).map(
                  (opt) => ({

                    text:
                      typeof opt === "string"
                        ? opt
                        : opt.text,

                    isCorrect:
                      opt.isCorrect || false

                  })
                );

            }

            return {

              text:
                q.q || q.text,

              type:
                q.type || "MCQ",

              points:
                q.marks || 1,

              options

            };

          });

        let thumbnailPath = "";

        if (req.file) {

          const result =
            await uploadToCloudinary(
              req.file.buffer
            );

          thumbnailPath =
            result.secure_url;

        }

        const linkData =
          visibility === "private"
            ? await buildShareLinkData(auth.userId)
            : { teacherSlug: "", shareSlug: "", shareLink: "" };

        const newTest =
          new TeacherTest({

            createdBy:
              auth.userId,

            creatorModel:
              auth.role === "teacher"
                ? "Teacher"
                : "User",

            name:
              testName || req.body.name,

            description:
              req.body.description,

            subject:
              req.body.subject || "General",

            duration:
              Number(req.body.duration) || 60,

            thumbnail:
              thumbnailPath,

            visibility:
              visibility,

            questions:
              formattedQuestions,

            status:
              visibility === "public"
                ? "published"
                : "pending",

            teacherSlug: linkData.teacherSlug,

            shareSlug: linkData.shareSlug,

            shareLink: linkData.shareLink,

            linkSerialCounter: visibility === "private" ? 1 : 0

          });

        await newTest.save();

        if (newTest.status === "published") {
          try {
            await notifyFollowersOnTestPublish(newTest);
          } catch (notifErr) {
            console.error("CREATE TEST NOTIFY ERROR:", notifErr);
          }
        }

        console.log("✅ TEST CREATED");

        return {
          success: true,
          msg:
            visibility === "private"
              ? "Test link generated successfully"
              : "Test created successfully",
          shareLink: newTest.shareLink,
          sno: newTest.linkSerialCounter || 1,
          testId: newTest._id,
          test: newTest
        };
      })();

      inFlightCreatePromises.set(auth.userId, createPromise);
      try {
        const payload = await createPromise;
        return res.json(payload);
      } catch (saveErr) {
        // Restore claimed questions if saving failed so teacher does not lose them
        if (claimedQuestions.length && !tempQuestionsStore[auth.userId]) {
          tempQuestionsStore[auth.userId] = claimedQuestions;
        }
        throw saveErr;
      } finally {
        inFlightCreatePromises.delete(auth.userId);
      }

    }

    catch (err) {

      console.log(
        "❌ CREATE TEST ERROR:",
        err
      );

      res.status(500).json({

        success: false,

        msg:
          err.message ||
          "Server error"

      });

    }

  }
);


// ================= MY CHANNEL =================
router.get("/teacher/channel", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.redirect("/login?redirect=" + encodeURIComponent(req.originalUrl || "/National-Test-Series/teacher/channel"));
    }

    if (req.query.tab === "results") {
      const qs = req.query.testId ? `?testId=${encodeURIComponent(String(req.query.testId))}` : "";
      return res.redirect(`/National-Test-Series/teacher/student-results${qs}`);
    }
    if (req.query.tab === "students") {
      return res.redirect("/National-Test-Series/teacher/students");
    }

    const tests = await TeacherTest.find({
      $or: [
        { createdBy: auth.userId },
        { teacher: auth.userId } // old support
      ]
    })
      .populate({ path: "createdBy", select: "_id name profileImage" })
      .sort({ createdAt: -1 });

    res.render("NationalTestSeries/teacher/channel", {
      tests,
      user: res.locals.user
    });

  } catch (err) {
    console.log("CHANNEL ERROR:", err);
    res.status(500).send("Error loading channel");
  }
});

// ================= DEDICATED REGISTERED STUDENTS PAGE =================
router.get("/teacher/students", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.redirect("/login?redirect=" + encodeURIComponent(req.originalUrl || "/National-Test-Series/teacher/students"));
    }
    return res.render("NationalTestSeries/teacher/students", {
      user: res.locals.user
    });
  } catch (err) {
    console.error("TEACHER STUDENTS PAGE ERROR:", err);
    return res.status(500).send("Error loading students page");
  }
});

// ================= DEDICATED STUDENT RESULTS PAGE =================
router.get("/teacher/student-results", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.redirect("/login?redirect=" + encodeURIComponent(req.originalUrl || "/National-Test-Series/teacher/student-results"));
    }
    return res.render("NationalTestSeries/teacher/student-results", {
      user: res.locals.user,
      initialTestId: typeof req.query.testId === "string" ? req.query.testId : "",
      initialSno: typeof req.query.sno === "string" ? req.query.sno : ""
    });
  } catch (err) {
    console.error("STUDENT RESULTS PAGE ERROR:", err);
    return res.status(500).send("Error loading student results page");
  }
});

// ================= REAL-TIME SSE STREAM FOR DRAFT STUDENTS & RESULTS =================
router.get("/api/teacher/draft-stream", (req, res) => {
  const auth = getAuthUser(req);
  if (!auth) {
    return res.status(401).json({ success: false, msg: "Login required" });
  }
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") {
    res.flushHeaders();
  }
  subscribeTeacherStream(auth.userId, res);
});

// ================= TEACHER-ONLY DRAFT STUDENTS & RESULTS DASHBOARD API =================
router.get("/api/teacher/draft-dashboard", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.status(401).json({ success: false, msg: "Login required" });
    }

    const teacherId = auth.userId;
    const filterTestId = req.query.testId && mongoose.isValidObjectId(req.query.testId)
      ? req.query.testId
      : null;

    const [students, allAttempts, tests] = await Promise.all([
      TeacherDraftStudent.find({ teacherId }).sort({ createdAt: -1 }).lean(),
      DraftTestAttempt.find({ teacherId }).sort({ submittedAt: -1 }).lean(),
      TeacherTest.find({ createdBy: teacherId })
        .select("_id name subject status shareLink linkSerialCounter serialLabels deletedSerials createdAt")
        .sort({ createdAt: -1 })
        .lean()
    ]);

    const countsByTest = {};
    allAttempts.forEach((a) => {
      const tid = a.testId ? a.testId.toString() : "";
      if (tid) countsByTest[tid] = (countsByTest[tid] || 0) + 1;
    });

    const attempts = filterTestId
      ? allAttempts.filter((a) => String(a.testId) === String(filterTestId))
      : allAttempts;

    return res.json({
      success: true,
      students,
      attempts,
      totalAttemptsAll: allAttempts.length,
      countsByTest,
      tests
    });
  } catch (err) {
    console.error("TEACHER DRAFT DASHBOARD ERROR:", err);
    return res.status(500).json({ success: false, msg: "Server error" });
  }
});

router.post("/api/teacher/draft-students", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.status(401).json({ success: false, msg: "Login required" });
    }

    const cleanName = String(req.body?.name || "").trim();
    const cleanEmail = String(req.body?.email || "").toLowerCase().trim();
    let cleanPhone = String(req.body?.phone || "").replace(/\D/g, "");
    if (cleanPhone.length === 12 && cleanPhone.startsWith("91")) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.length === 11 && cleanPhone.startsWith("0")) cleanPhone = cleanPhone.slice(1);

    if (cleanName.length < 2) {
      return res.status(400).json({ success: false, msg: "Student name is required" });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, msg: "Valid Gmail / email is required" });
    }
    if (!/^[0-9]{10}$/.test(cleanPhone)) {
      return res.status(400).json({ success: false, msg: "Valid 10-digit phone number is required" });
    }

    const student = await TeacherDraftStudent.findOneAndUpdate(
      { teacherId: auth.userId, email: cleanEmail },
      { $set: { name: cleanName, phone: cleanPhone } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    emitTeacherDraftEvent(auth.userId, "student_added", { studentId: student._id.toString() });
    return res.json({ success: true, student });
  } catch (err) {
    console.error("ADD TEACHER DRAFT STUDENT ERROR:", err);
    return res.status(500).json({ success: false, msg: "Server error" });
  }
});

router.delete("/api/teacher/draft-students/:studentId", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.status(401).json({ success: false, msg: "Login required" });
    }
    const deleted = await TeacherDraftStudent.findOneAndDelete({
      _id: req.params.studentId,
      teacherId: auth.userId
    });
    if (!deleted) {
      return res.status(404).json({ success: false, msg: "Student not found" });
    }
    emitTeacherDraftEvent(auth.userId, "student_deleted", { studentId: req.params.studentId });
    return res.json({ success: true });
  } catch (err) {
    console.error("DELETE TEACHER DRAFT STUDENT ERROR:", err);
    return res.status(500).json({ success: false, msg: "Server error" });
  }
});

router.delete("/api/teacher/draft-attempts/:attemptId", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.status(401).json({ success: false, msg: "Login required" });
    }
    const deleted = await DraftTestAttempt.findOneAndDelete({
      _id: req.params.attemptId,
      teacherId: auth.userId
    });
    if (!deleted) {
      return res.status(404).json({ success: false, msg: "Result record not found" });
    }
    emitTeacherDraftEvent(auth.userId, "attempt_deleted", { attemptId: req.params.attemptId });
    return res.json({ success: true });
  } catch (err) {
    console.error("DELETE DRAFT ATTEMPT ERROR:", err);
    return res.status(500).json({ success: false, msg: "Server error" });
  }
});

// ================= RENAME OR DELETE S.NO BATCH (TEACHER ONLY) =================
router.post("/api/teacher/draft-serial/rename", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.status(401).json({ success: false, msg: "Login required" });
    }
    const { testId, sno, label } = req.body || {};
    if (!testId || !mongoose.isValidObjectId(testId)) {
      return res.status(400).json({ success: false, msg: "Invalid testId" });
    }
    const snoNum = parseInt(sno, 10);
    if (!Number.isInteger(snoNum) || snoNum < 1) {
      return res.status(400).json({ success: false, msg: "Invalid serial number" });
    }

    const test = await TeacherTest.findOne({ _id: testId, createdBy: auth.userId });
    if (!test) {
      return res.status(404).json({ success: false, msg: "Test not found" });
    }

    const cleanLabel = String(label || "").trim().slice(0, 80);
    const existing = Array.isArray(test.serialLabels) ? test.serialLabels.filter((x) => Number(x.sno) !== snoNum) : [];
    if (cleanLabel) {
      existing.push({ sno: snoNum, label: cleanLabel });
    }
    test.serialLabels = existing;
    await test.save();

    emitTeacherDraftEvent(auth.userId, "serial_renamed", { testId, sno: snoNum, label: cleanLabel });
    return res.json({ success: true, sno: snoNum, label: cleanLabel });
  } catch (err) {
    console.error("RENAME SERIAL ERROR:", err);
    return res.status(500).json({ success: false, msg: "Server error" });
  }
});

router.delete("/api/teacher/draft-serial", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.status(401).json({ success: false, msg: "Login required" });
    }
    const testId = req.body?.testId || req.query?.testId;
    const snoRaw = req.body?.sno ?? req.query?.sno;
    if (!testId || !mongoose.isValidObjectId(testId)) {
      return res.status(400).json({ success: false, msg: "Invalid testId" });
    }

    const test = await TeacherTest.findOne({ _id: testId, createdBy: auth.userId });
    if (!test) {
      return res.status(404).json({ success: false, msg: "Test not found" });
    }

    if (String(snoRaw) === "direct") {
      const delRes = await DraftTestAttempt.deleteMany({
        teacherId: auth.userId,
        testId: test._id,
        $or: [{ sno: null }, { sno: { $exists: false } }]
      });
      emitTeacherDraftEvent(auth.userId, "serial_deleted", { testId: test._id.toString(), sno: "direct" });
      return res.json({ success: true, deletedAttempts: delRes.deletedCount || 0 });
    }

    const snoNum = parseInt(snoRaw, 10);
    if (!Number.isInteger(snoNum) || snoNum < 1) {
      return res.status(400).json({ success: false, msg: "Invalid serial number" });
    }

    const delRes = await DraftTestAttempt.deleteMany({
      teacherId: auth.userId,
      testId: test._id,
      sno: snoNum
    });

    const deletedSet = new Set((test.deletedSerials || []).map((n) => Number(n)));
    deletedSet.add(snoNum);
    if (Array.isArray(test.serialLabels)) {
      test.serialLabels = test.serialLabels.filter((x) => Number(x.sno) !== snoNum);
    }

    const remainingAttemptSnos = await DraftTestAttempt.distinct("sno", {
      teacherId: auth.userId,
      testId: test._id,
      sno: { $gt: 0 }
    });
    const remainingAttemptSet = new Set(
      (remainingAttemptSnos || []).map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
    );

    const prevCounter = Math.max(0, Number(test.linkSerialCounter || 0));
    let maxActive = 0;
    for (let s = 1; s <= prevCounter; s += 1) {
      if (!deletedSet.has(s) || remainingAttemptSet.has(s)) {
        maxActive = s;
      }
    }
    remainingAttemptSet.forEach((s) => {
      if (s > maxActive) maxActive = s;
    });

    test.linkSerialCounter = maxActive;
    if (maxActive === 0) {
      test.deletedSerials = [];
      test.serialLabels = [];
    } else {
      test.deletedSerials = Array.from(deletedSet).filter(
        (n) => Number.isFinite(n) && n > 0 && n < maxActive && !remainingAttemptSet.has(n)
      );
    }
    await test.save();

    emitTeacherDraftEvent(auth.userId, "serial_deleted", { testId: test._id.toString(), sno: snoNum });
    return res.json({
      success: true,
      sno: snoNum,
      deletedAttempts: delRes.deletedCount || 0,
      linkSerialCounter: test.linkSerialCounter
    });
  } catch (err) {
    console.error("DELETE SERIAL ERROR:", err);
    return res.status(500).json({ success: false, msg: "Server error" });
  }
});


// ================= PUBLIC TEST =================
router.get("/all-tests", async (req, res) => {
  try {
    const tests = await TeacherTest.find({
      visibility: "public"
    })
      .populate({
        path: "createdBy",
        select: "name"
      })
      .sort({ createdAt: -1 });

    res.render("NationalTestSeries/NationalTest", { tests });

  } catch (err) {
    console.log(err);
    res.send("Error loading tests");
  }
});


// ================= DELETE =================
router.delete("/delete/:id", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.status(401).json({
        success: false,
        msg: "Login required"
      });
    }

    // ✅ FIND TEST
    const test = await TeacherTest.findById(req.params.id);

    if (!test) {
      return res.status(404).json({
        success: false,
        msg: "Test not found"
      });
    }

    // 🔥 OWNER CHECK (IMPORTANT)
    if (test.createdBy.toString() !== auth.userId) {
      return res.status(403).json({
        success: false,
        msg: "You can delete only your own test"
      });
    }

    // ✅ DELETE
    await TeacherTest.findByIdAndDelete(req.params.id);

    res.json({ success: true });

  } catch (err) {
    console.log("DELETE ERROR:", err);
    res.status(500).json({ success: false, msg: "Server error" });
  }
});

// ================= GENERATE TEST LINK (DRAFT ONLY) =================
router.post("/generate-link/:id", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.status(401).json({
        success: false,
        msg: "Login required"
      });
    }

    const test = await TeacherTest.findById(req.params.id);
    if (!test) {
      return res.status(404).json({
        success: false,
        msg: "Test not found"
      });
    }

    if (test.createdBy.toString() !== auth.userId) {
      return res.status(403).json({
        success: false,
        msg: "Unauthorized"
      });
    }

    if (test.status === "published") {
      return res.status(400).json({
        success: false,
        msg: "Share links for draft access are only available while the test is in draft mode."
      });
    }

    const linkData = await buildShareLinkData(auth.userId, test);
    test.teacherSlug = linkData.teacherSlug;
    test.shareSlug = linkData.shareSlug;
    test.shareLink = linkData.shareLink;

    const deletedSet = new Set((test.deletedSerials || []).map((n) => Number(n)));
    let targetSno = Number(test.linkSerialCounter || 0);
    if (targetSno < 1) {
      targetSno = 1;
    } else {
      const currentHasAttempts = await DraftTestAttempt.exists({
        teacherId: auth.userId,
        testId: test._id,
        sno: targetSno
      });
      if (currentHasAttempts || deletedSet.has(targetSno)) {
        targetSno += 1;
      }
    }
    while (deletedSet.has(targetSno)) {
      targetSno += 1;
    }
    test.linkSerialCounter = targetSno;
    await test.save();

    res.json({
      success: true,
      shareLink: test.shareLink,
      sno: test.linkSerialCounter,
      testId: test._id,
      teacherSlug: test.teacherSlug
    });
  } catch (err) {
    console.log("GENERATE LINK ERROR:", err);
    res.status(500).json({
      success: false,
      msg: "Server error"
    });
  }
});

// ================= NEXT SERIAL NUMBER FOR DRAFT TEST LINK =================
router.post("/next-link-serial/:id", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.status(401).json({ success: false, msg: "Login required" });
    }

    const test = await TeacherTest.findById(req.params.id);
    if (!test) {
      return res.status(404).json({ success: false, msg: "Test not found" });
    }
    if (test.createdBy.toString() !== auth.userId) {
      return res.status(403).json({ success: false, msg: "Unauthorized" });
    }

    const deletedSet = new Set((test.deletedSerials || []).map((n) => Number(n)));
    let nextSno = Math.max(0, Number(test.linkSerialCounter || 0)) + 1;
    while (deletedSet.has(nextSno)) {
      nextSno += 1;
    }
    test.linkSerialCounter = nextSno;
    await test.save();

    emitTeacherDraftEvent(auth.userId, "serial_created", { testId: test._id.toString(), sno: nextSno });
    return res.json({
      success: true,
      sno: nextSno,
      shareLink: test.shareLink
    });
  } catch (err) {
    console.error("NEXT LINK SERIAL ERROR:", err);
    return res.status(500).json({ success: false, msg: "Server error" });
  }
});

// ================= MAKE TEST LIVE =================

router.post("/live/:id", async (req, res) => {

  try {

    const auth = getAuthUser(req);

    if (!auth) {

      return res.status(401).json({
        success: false,
        msg: "Login required"
      });

    }

    const test = await TeacherTest.findById(
      req.params.id
    );

    if (!test) {

      return res.status(404).json({
        success: false,
        msg: "Test not found"
      });

    }

    // OWNER CHECK
    if (
      test.createdBy.toString()
      !== auth.userId
    ) {

      return res.status(403).json({
        success: false,
        msg: "Unauthorized"
      });

    }

    test.status = "published";
    test.visibility = "public";

    await test.save();

    try {
      await notifyFollowersOnTestPublish(test);
    } catch (notifErr) {
      console.error("LIVE TEST NOTIFY ERROR:", notifErr);
    }

    res.json({
      success: true
    });

  }

  catch (err) {

    console.log(err);

    res.status(500).json({
      success: false
    });

  }

});
// ================= TEST DETAILS PAGE =================
router.get("/test-details", (req, res) => {
  res.render("NationalTestSeries/test-details");
});

// ================= CREATE TEST PAGE =================
router.get("/cre", (req, res) => {
  res.render("NationalTestSeries/CreateTest/CreateTest.ejs");
});

module.exports = router;