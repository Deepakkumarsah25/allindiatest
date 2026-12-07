const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");

const User = require("../../models/user");
const Teacher = require("../../models/Teacher");
const Organisation = require("../../models/Organisation");
const TeacherTest = require("../../models/teacherTestModel");
const { sendEmail } = require("../../utils/sendEmail");
const upload = require("../../middlewares/upload");
const cloudinary = require("../../config/cloudinary");
const streamifier = require("streamifier");

function uploadProfileImageToCloudinary(fileBuffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "ridtech_channel_avatars" },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
    streamifier.createReadStream(fileBuffer).pipe(stream);
  });
}

const MODEL_BY_ROLE = {
  student: User,
  user: User,
  teacher: Teacher,
  organisation: Organisation,
};

function getAuthIdentity(req) {
  if (req.session?.userId) {
    return {
      userId: req.session.userId.toString(),
      role: (req.session.userRole || "").toLowerCase(),
    };
  }
  const token = req.cookies?.token;
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || "secret123");
      if (decoded?.userId) {
        return {
          userId: decoded.userId.toString(),
          role: (decoded.role || "").toLowerCase(),
        };
      }
    } catch (_) {
      return null;
    }
  }
  return null;
}

async function resolveAuthenticatedAccount(req) {
  const auth = getAuthIdentity(req);
  if (!auth?.userId) return null;

  const preferredModel = MODEL_BY_ROLE[auth.role];
  if (preferredModel) {
    const found = await preferredModel.findById(auth.userId);
    if (found) {
      return {
        doc: found,
        Model: preferredModel,
        role: auth.role || "student",
      };
    }
  }

  for (const [roleName, Model] of [
    ["teacher", Teacher],
    ["student", User],
    ["organisation", Organisation],
  ]) {
    const found = await Model.findById(auth.userId);
    if (found) {
      return { doc: found, Model, role: roleName };
    }
  }

  return null;
}

function formatCurrentUser(resolved) {
  if (!resolved) return null;
  const { doc, role } = resolved;
  return {
    _id: doc._id.toString(),
    name: doc.name || "",
    channelName: doc.channelName || doc.name || "",
    channelBio: doc.channelBio || "",
    profileImage: doc.profileImage || "",
    email: doc.email || "",
    phone: doc.phone || "",
    role,
    emailPreferences: Boolean(doc.emailPreferences),
    preferredLanguage: doc.preferredLanguage === "Hindi" ? "Hindi" : "English",
    privacySettings: {
      showProfilePublicly: doc.privacySettings?.showProfilePublicly !== false,
      saveViewHistory: doc.privacySettings?.saveViewHistory !== false,
      pauseHistory: Boolean(doc.privacySettings?.pauseHistory),
    },
    createdAt: doc.createdAt,
  };
}

function escapeHtmlText(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Send website update / feature announcement email to all accounts
 * that enabled Email preferences (`emailPreferences: true`).
 */
async function notifyFeatureUpdateSubscribers(title, message) {
  const [users, teachers, orgs] = await Promise.all([
    User.find({ emailPreferences: true, email: { $exists: true, $ne: "" } }).select("email name").lean(),
    Teacher.find({ emailPreferences: true, email: { $exists: true, $ne: "" } }).select("email name").lean(),
    Organisation.find({ emailPreferences: true, email: { $exists: true, $ne: "" } }).select("email name").lean(),
  ]);

  const uniqueRecipients = new Map();
  [...users, ...teachers, ...orgs].forEach((acc) => {
    const normalized = (acc.email || "").trim().toLowerCase();
    if (normalized && !uniqueRecipients.has(normalized)) {
      uniqueRecipients.set(normalized, acc.name || "User");
    }
  });

  const safeTitle = escapeHtmlText(title || "RIDTECH Website Update");
  const safeMsg = escapeHtmlText(message || "A new feature update is now live on RIDTECH.").replace(/\n/g, "<br>");

  const results = { total: uniqueRecipients.size, sent: 0, failed: 0 };
  for (const [recipientEmail, recipientName] of uniqueRecipients.entries()) {
    const html = `
      <div style="font-family:Segoe UI,Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;">
        <h2 style="color:#0f172a;margin:0 0 12px;">${safeTitle}</h2>
        <p style="color:#334155;font-size:15px;line-height:1.6;">Hi ${escapeHtmlText(recipientName)},</p>
        <p style="color:#334155;font-size:15px;line-height:1.6;">${safeMsg}</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;" />
        <p style="color:#64748b;font-size:12px;margin:0;">You are receiving this email because Email preferences are enabled in your RIDTECH Settings.</p>
      </div>
    `;
    try {
      await sendEmail(recipientEmail, title || "RIDTECH Update Notification", html);
      results.sent++;
    } catch (_) {
      results.failed++;
    }
  }
  return results;
}

async function loadSettingsPageData(req, initialSection = "account") {
  const resolved = await resolveAuthenticatedAccount(req);
  const currentUser = formatCurrentUser(resolved);
  let stats = {
    viewHistoryCount: 0,
    testHistoryCount: 0,
    followersCount: 0,
    followingCount: 0,
    createdTestsCount: 0,
  };
  if (resolved?.doc) {
    const { doc } = resolved;
    const createdTestsCount = await TeacherTest.countDocuments({
      $or: [{ createdBy: doc._id }, { teacher: doc._id }],
    });
    stats = {
      viewHistoryCount: Array.isArray(doc.viewHistory) ? doc.viewHistory.length : 0,
      testHistoryCount: Array.isArray(doc.testHistory) ? doc.testHistory.length : 0,
      followersCount: Array.isArray(doc.followers) ? doc.followers.length : 0,
      followingCount: Array.isArray(doc.following) ? doc.following.length : 0,
      createdTestsCount,
    };
  }
  return {
    resolved,
    viewData: {
      currentUser,
      user: req.res?.locals?.user || currentUser,
      stats,
      initialSection,
    },
  };
}

// ================= SETTINGS MAIN PAGE =================
router.get("/setting", async (req, res) => {
  try {
    const allowedSections = new Set([
      "account",
      "notification",
      "privacy",
      "billing",
      "monetization",
      "advanced",
      "channelCustomization",
      "manageAccount",
      "privacyDashboard",
    ]);
    const requested = allowedSections.has(req.query.section) ? req.query.section : "account";
    const { viewData } = await loadSettingsPageData(req, requested);
    res.render("NationalTestSeries/settings/setting.ejs", viewData);
  } catch (err) {
    console.error("SETTINGS LOAD ERROR:", err);
    res.render("NationalTestSeries/settings/setting.ejs", {
      currentUser: null,
      user: res.locals.user || null,
      stats: { viewHistoryCount: 0, testHistoryCount: 0, followersCount: 0, followingCount: 0, createdTestsCount: 0 },
      initialSection: "account",
    });
  }
});

// ================= SUB-PAGES RENDERED INLINE WITH SETTINGS SIDEBAR =================
router.get("/setting/channel-customization", async (req, res) => {
  try {
    const { resolved, viewData } = await loadSettingsPageData(req, "channelCustomization");
    if (!resolved) {
      return res.redirect("/login?redirect=" + encodeURIComponent("/setting/channel-customization"));
    }
    res.render("NationalTestSeries/settings/setting.ejs", viewData);
  } catch (err) {
    console.error("CHANNEL CUSTOMIZATION PAGE ERROR:", err);
    res.status(500).send("Error loading channel customization");
  }
});

router.get("/setting/manage-account", async (req, res) => {
  try {
    const { resolved, viewData } = await loadSettingsPageData(req, "manageAccount");
    if (!resolved) {
      return res.redirect("/login?redirect=" + encodeURIComponent("/setting/manage-account"));
    }
    res.render("NationalTestSeries/settings/setting.ejs", viewData);
  } catch (err) {
    console.error("MANAGE ACCOUNT PAGE ERROR:", err);
    res.status(500).send("Error loading manage account");
  }
});

router.get("/setting/privacy-dashboard", async (req, res) => {
  try {
    const { resolved, viewData } = await loadSettingsPageData(req, "privacyDashboard");
    if (!resolved) {
      return res.redirect("/login?redirect=" + encodeURIComponent("/setting/privacy-dashboard"));
    }
    res.render("NationalTestSeries/settings/setting.ejs", viewData);
  } catch (err) {
    console.error("PRIVACY DASHBOARD PAGE ERROR:", err);
    res.status(500).send("Error loading privacy dashboard");
  }
});

// ================= SAVE ACCOUNT PREFERENCES (Email Prefs & Language) =================
router.post("/api/settings/account-preferences", async (req, res) => {
  try {
    const resolved = await resolveAuthenticatedAccount(req);
    if (!resolved) {
      return res.status(401).json({ success: false, loginRequired: true, msg: "Please login first" });
    }

    const { doc } = resolved;
    const updates = {};
    let turnedOnEmailPrefs = false;

    if (typeof req.body.emailPreferences === "boolean") {
      if (req.body.emailPreferences && !doc.emailPreferences) {
        turnedOnEmailPrefs = true;
      }
      doc.emailPreferences = req.body.emailPreferences;
      updates.emailPreferences = doc.emailPreferences;
    }

    if (req.body.preferredLanguage === "Hindi" || req.body.preferredLanguage === "English") {
      doc.preferredLanguage = req.body.preferredLanguage;
      updates.preferredLanguage = doc.preferredLanguage;
    }

    await doc.save();

    let emailNotificationSent = false;
    if (turnedOnEmailPrefs && doc.email) {
      try {
        await sendEmail(
          doc.email,
          "RIDTECH Email Notifications Enabled",
          `
            <div style="font-family:Segoe UI,Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;padding:22px;border:1px solid #e5e7eb;border-radius:12px;">
              <h2 style="color:#0f172a;margin:0 0 10px;">Email Notifications Activated</h2>
              <p style="color:#334155;font-size:15px;line-height:1.6;">Hi ${escapeHtmlText(doc.name || "User")},</p>
              <p style="color:#334155;font-size:15px;line-height:1.6;">
                You have enabled website update and new feature email alerts on RIDTECH. Whenever a new feature or website update launches, we will notify you directly at <strong>${escapeHtmlText(doc.email)}</strong>.
              </p>
            </div>
          `
        );
        emailNotificationSent = true;
      } catch (mailErr) {
        console.log("Email pref confirmation skipped:", mailErr?.message || mailErr);
      }
    }

    return res.json({
      success: true,
      msg: "Preferences saved",
      emailNotificationSent,
      preferences: {
        emailPreferences: Boolean(doc.emailPreferences),
        preferredLanguage: doc.preferredLanguage || "English",
      },
    });
  } catch (err) {
    console.error("SAVE PREFERENCES ERROR:", err);
    res.status(500).json({ success: false, msg: "Failed to save preferences" });
  }
});

// ================= UPDATE CHANNEL NAME, PHOTO & BRANDING =================
router.post(
  "/api/settings/channel-customization",
  (req, res, next) => {
    if (req.headers["content-type"] && req.headers["content-type"].includes("multipart/form-data")) {
      upload.single("profileImage")(req, res, function (err) {
        if (err) {
          return res.status(400).json({ success: false, msg: err.message || "Invalid image file" });
        }
        next();
      });
    } else {
      next();
    }
  },
  async (req, res) => {
    try {
      const resolved = await resolveAuthenticatedAccount(req);
      if (!resolved) {
        return res.status(401).json({ success: false, loginRequired: true, msg: "Please login first" });
      }

      const newChannelName = (req.body.channelName || "").trim();
      const newChannelBio = (req.body.channelBio || "").trim();

      if (!newChannelName || newChannelName.length < 2 || newChannelName.length > 80) {
        return res.status(400).json({
          success: false,
          msg: "Channel name must be between 2 and 80 characters",
        });
      }

      const { doc } = resolved;

      if (req.file) {
        if (!req.file.mimetype.startsWith("image/")) {
          return res.status(400).json({ success: false, msg: "Only image files are allowed" });
        }
        const uploadResult = await uploadProfileImageToCloudinary(req.file.buffer);
        doc.profileImage = uploadResult.secure_url;
      }

      doc.name = newChannelName;
      doc.channelName = newChannelName;
      doc.channelBio = newChannelBio.slice(0, 300);
      await doc.save();

      return res.json({
        success: true,
        msg: "Channel updated successfully",
        channelName: doc.name,
        channelBio: doc.channelBio,
        profileImage: doc.profileImage || "",
      });
    } catch (err) {
      console.error("UPDATE CHANNEL ERROR:", err);
      res.status(500).json({ success: false, msg: "Failed to update channel" });
    }
  }
);

// ================= UPDATE EMAIL REAL-TIME =================
router.post("/api/settings/update-email", async (req, res) => {
  try {
    const resolved = await resolveAuthenticatedAccount(req);
    if (!resolved) {
      return res.status(401).json({ success: false, loginRequired: true, msg: "Please login first" });
    }

    const newEmail = (req.body.email || "").trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(newEmail)) {
      return res.status(400).json({ success: false, msg: "Please enter a valid email address" });
    }

    const { doc, role } = resolved;
    const currentEmail = (doc.email || "").trim().toLowerCase();
    if (newEmail === currentEmail) {
      return res.json({ success: true, msg: "Email is already up to date", email: doc.email });
    }

    // Check uniqueness across User, Teacher, and Organisation
    const [existingUser, existingTeacher, existingOrg] = await Promise.all([
      User.findOne({ email: newEmail, _id: { $ne: doc._id } }).select("_id").lean(),
      Teacher.findOne({ email: newEmail, _id: { $ne: doc._id } }).select("_id").lean(),
      Organisation.findOne({ email: newEmail, _id: { $ne: doc._id } }).select("_id").lean(),
    ]);

    if (existingUser || existingTeacher || existingOrg) {
      return res.status(409).json({
        success: false,
        msg: "This email address is already registered with another account",
      });
    }

    doc.email = newEmail;
    await doc.save();

    if (req.session) {
      req.session.userEmail = newEmail;
    }

    // Refresh JWT cookie with updated email
    const newToken = jwt.sign(
      { userId: doc._id.toString(), email: newEmail, role },
      process.env.JWT_SECRET || "secret123",
      { expiresIn: "7d" }
    );
    res.cookie("token", newToken, {
      httpOnly: true,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.json({
      success: true,
      msg: "Email updated successfully",
      email: newEmail,
    });
  } catch (err) {
    console.error("UPDATE EMAIL ERROR:", err);
    res.status(500).json({ success: false, msg: "Failed to update email" });
  }
});

// ================= PRIVACY SETTINGS UPDATE =================
router.post("/api/settings/privacy", async (req, res) => {
  try {
    const resolved = await resolveAuthenticatedAccount(req);
    if (!resolved) {
      return res.status(401).json({ success: false, loginRequired: true, msg: "Please login first" });
    }

    const { doc } = resolved;
    doc.privacySettings = {
      showProfilePublicly:
        typeof req.body.showProfilePublicly === "boolean"
          ? req.body.showProfilePublicly
          : doc.privacySettings?.showProfilePublicly !== false,
      saveViewHistory:
        typeof req.body.saveViewHistory === "boolean"
          ? req.body.saveViewHistory
          : doc.privacySettings?.saveViewHistory !== false,
      pauseHistory:
        typeof req.body.pauseHistory === "boolean"
          ? req.body.pauseHistory
          : Boolean(doc.privacySettings?.pauseHistory),
    };

    await doc.save();

    return res.json({
      success: true,
      msg: "Privacy settings updated",
      privacySettings: doc.privacySettings,
    });
  } catch (err) {
    console.error("PRIVACY UPDATE ERROR:", err);
    res.status(500).json({ success: false, msg: "Failed to update privacy settings" });
  }
});

// ================= EXPORT PERSONAL DATA =================
router.get("/api/settings/export-data", async (req, res) => {
  try {
    const resolved = await resolveAuthenticatedAccount(req);
    if (!resolved) {
      return res.status(401).json({ success: false, msg: "Login required" });
    }

    const { doc, role } = resolved;
    const payload = {
      exportedAt: new Date().toISOString(),
      account: {
        id: doc._id.toString(),
        role,
        name: doc.name,
        channelName: doc.channelName || doc.name,
        email: doc.email,
        phone: doc.phone || "",
        preferredLanguage: doc.preferredLanguage || "English",
        emailPreferences: Boolean(doc.emailPreferences),
        privacySettings: doc.privacySettings || {},
        createdAt: doc.createdAt,
      },
      activity: {
        viewHistoryCount: Array.isArray(doc.viewHistory) ? doc.viewHistory.length : 0,
        testHistoryCount: Array.isArray(doc.testHistory) ? doc.testHistory.length : 0,
        followersCount: Array.isArray(doc.followers) ? doc.followers.length : 0,
        followingCount: Array.isArray(doc.following) ? doc.following.length : 0,
      },
    };

    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", 'attachment; filename="ridtech-account-data.json"');
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    console.error("EXPORT DATA ERROR:", err);
    res.status(500).json({ success: false, msg: "Export failed" });
  }
});

// ================= TRIGGER FEATURE / WEBSITE UPDATE NOTIFICATION EMAILS =================
router.post("/api/settings/send-feature-update", async (req, res) => {
  try {
    const resolved = await resolveAuthenticatedAccount(req);
    if (!resolved) {
      return res.status(401).json({ success: false, msg: "Login required" });
    }

    const title = (req.body.title || "").trim() || "RIDTECH New Feature & Website Update";
    const message =
      (req.body.message || "").trim() ||
      "New assessment tools and platform improvements are now live on RIDTECH.";

    const summary = await notifyFeatureUpdateSubscribers(title, message);
    return res.json({
      success: true,
      msg: `Update notification processed for ${summary.total} subscriber(s)`,
      summary,
    });
  } catch (err) {
    console.error("FEATURE UPDATE MAIL ERROR:", err);
    res.status(500).json({ success: false, msg: "Failed to send update emails" });
  }
});

module.exports = router;
module.exports.notifyFeatureUpdateSubscribers = notifyFeatureUpdateSubscribers;
