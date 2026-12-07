const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const TeacherTest = require("../../models/teacherTestModel");
const User = require("../../models/user");
const Teacher = require("../../models/Teacher");
const { notifyFollowersOnTestPublish } = require("../../utils/notificationHelper");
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

            shareLink: linkData.shareLink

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
      return res.redirect("/login?redirect=" + encodeURIComponent("/National-Test-Series/teacher/channel"));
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
        msg: "Live test ke liye draft test link nahi banta"
      });
    }

    const linkData = await buildShareLinkData(auth.userId, test);
    test.teacherSlug = linkData.teacherSlug;
    test.shareSlug = linkData.shareSlug;
    test.shareLink = linkData.shareLink;
    await test.save();

    res.json({
      success: true,
      shareLink: test.shareLink,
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