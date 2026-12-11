const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");

const User = require("../../models/user");
const Teacher = require("../../models/Teacher");
const Organisation = require("../../models/Organisation");
const TeacherTest = require("../../models/teacherTestModel");
const SupportRequest = require("../../models/SupportRequest");
const Feedback = require("../../models/Feedback");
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

// ================= HELP CENTER PAGE =================
router.get("/help", async (req, res) => {
  try {
    const resolved = await resolveAuthenticatedAccount(req);
    const activeUser = res.locals.user || resolved?.doc || null;
    res.render("NationalTestSeries/help/help.ejs", {
      user: activeUser,
      initialTopic: typeof req.query.topic === "string" ? req.query.topic : ""
    });
  } catch (err) {
    console.error("HELP PAGE LOAD ERROR:", err);
    res.render("NationalTestSeries/help/help.ejs", {
      user: res.locals.user || null,
      initialTopic: ""
    });
  }
});

// ================= SUBMIT HELP / SUPPORT REQUEST =================
router.post("/api/help/submit", async (req, res) => {
  try {
    const resolved = await resolveAuthenticatedAccount(req);
    const name = String(req.body?.name || resolved?.doc?.name || "").trim();
    const email = String(req.body?.email || resolved?.doc?.email || "").toLowerCase().trim();
    const category = String(req.body?.category || "Other").trim();
    const subject = String(req.body?.subject || "").trim();
    const message = String(req.body?.message || "").trim();

    if (name.length < 2) {
      return res.status(400).json({ success: false, msg: "Please enter your full name." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, msg: "Please enter a valid email address." });
    }
    if (subject.length < 3) {
      return res.status(400).json({ success: false, msg: "Please enter a brief subject for your request." });
    }
    if (message.length < 10) {
      return res.status(400).json({ success: false, msg: "Please describe your issue in at least 10 characters." });
    }

    const allowedCategories = new Set([
      "Account & Login",
      "Creating Tests & AI",
      "Draft Links & S.No",
      "Results & Ranking",
      "Monetization & Payouts",
      "Technical Issue",
      "Other"
    ]);
    const cleanCategory = allowedCategories.has(category) ? category : "Other";
    const ticketCode = `HLP-${Date.now().toString(36).toUpperCase().slice(-6)}${Math.floor(10 + Math.random() * 90)}`;

    const created = await SupportRequest.create({
      ticketCode,
      userId: resolved?.doc?._id || null,
      name,
      email,
      category: cleanCategory,
      subject,
      message
    });

    return res.json({
      success: true,
      ticketCode: created.ticketCode,
      msg: "Your support request has been submitted successfully."
    });
  } catch (err) {
    console.error("HELP SUBMIT ERROR:", err);
    return res.status(500).json({ success: false, msg: "Unable to submit your request right now. Please try again." });
  }
});

// ================= FEEDBACK PAGE & SUBMISSION =================
router.get("/feedback", async (req, res) => {
  try {
    const resolved = await resolveAuthenticatedAccount(req);
    const activeUser = res.locals.user || resolved?.doc || null;
    const recentFeedbacks = activeUser?._id
      ? await Feedback.find({ userId: activeUser._id }).sort({ createdAt: -1 }).limit(8).lean()
      : [];
    res.render("NationalTestSeries/feedback/feedback.ejs", {
      user: activeUser,
      recentFeedbacks
    });
  } catch (err) {
    console.error("FEEDBACK PAGE LOAD ERROR:", err);
    res.render("NationalTestSeries/feedback/feedback.ejs", {
      user: res.locals.user || null,
      recentFeedbacks: []
    });
  }
});

router.post("/api/feedback/submit", async (req, res) => {
  try {
    const resolved = await resolveAuthenticatedAccount(req);
    const name = String(req.body?.name || resolved?.doc?.name || "").trim();
    const email = String(req.body?.email || resolved?.doc?.email || "").toLowerCase().trim();
    const rating = Number(req.body?.rating);
    const category = String(req.body?.category || "App Experience").trim();
    const message = String(req.body?.message || "").trim();
    const pageUrl = String(req.body?.pageUrl || "").trim().slice(0, 300);

    if (name.length < 2) {
      return res.status(400).json({ success: false, msg: "Please enter your full name." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, msg: "Please enter a valid email address." });
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ success: false, msg: "Please select a rating from 1 to 5 stars." });
    }
    if (message.length < 5) {
      return res.status(400).json({ success: false, msg: "Please write at least 5 characters in your feedback." });
    }

    const allowedCategories = new Set([
      "App Experience",
      "Feature Suggestion",
      "Test & Exam Quality",
      "AI Generator",
      "Bug Report",
      "Other"
    ]);
    const cleanCategory = allowedCategories.has(category) ? category : "App Experience";
    const feedbackCode = `FDB-${Date.now().toString(36).toUpperCase().slice(-6)}${Math.floor(10 + Math.random() * 90)}`;

    const created = await Feedback.create({
      feedbackCode,
      userId: resolved?.doc?._id || null,
      name,
      email,
      rating,
      category: cleanCategory,
      message,
      pageUrl
    });

    return res.json({
      success: true,
      feedbackCode: created.feedbackCode,
      feedback: {
        feedbackCode: created.feedbackCode,
        rating: created.rating,
        category: created.category,
        message: created.message,
        createdAt: created.createdAt
      },
      msg: "Thank you! Your feedback has been submitted."
    });
  } catch (err) {
    console.error("FEEDBACK SUBMIT ERROR:", err);
    return res.status(500).json({ success: false, msg: "Unable to submit feedback right now. Please try again." });
  }
});

// ================= AI HELP CHATBOT ASSISTANT =================
const SITE_HELP_SYSTEM_PROMPT = `You are the official AI Help Assistant for "All India Test (RIDTECH)".
Your job is to directly answer user questions clearly and accurately about ALL features of this platform (and answer general/study questions in plain words if asked), WITHOUT ever generating code:

1. Creating Tests & AI Generator (Create Test → Test Details):
   - Users can generate MCQs, True/False, or Mixed questions using a Topic Prompt or PDF Upload (up to 15 MB), or add questions manually via "+ Create Test".
   - Default AI language is Hindi (English is also available).
   - After clicking "Save All", teachers enter Test Name, Duration (default 60 minutes), optional Description, and tap anywhere on the Cover Thumbnail box to choose an image.
   - Choose "Share Link" (saves private Draft with S.No batch tracking) or "Publish (Test)" (publishes publicly on All India Test).

2. Your Channel, Draft Links & S.No Tracking:
   - Channel tabs: All, Live, Draft, Students, and Student Results.
   - First draft link starts at S.No #1. Every Copy or WhatsApp Share creates a new S.No so different batches or dates stay separated.
   - In Student Results, teachers can rename an S.No ("Edit Name") or delete it. Deleting all S.Nos resets the counter so the next link restarts from S.No #1.

3. Student Verification, Live Results & Automatic Ranking:
   - Draft links require student Gmail verification ("Verify Gmail") or quick one-time "New Registration" (Full Name, Gmail, 10-digit Phone). Registration details remain private to that teacher only.
   - Student Results and Registered Students update live automatically without refreshing the page.
   - Results are automatically ranked (#1, #2, #3...) by highest Score first, and on tied scores the student who finished in less time ranks higher. Teachers can inspect answers, copy the batch link, and export CSV/Excel.

4. Taking Exams & Palette Colors:
   - Green = Answered, Gray = Not Attempted, Blue = Marked (via Mark button), White = Visited.
   - On the last question, the "Next" button hides automatically so students click "Submit Test".
   - Draft/Private tests enforce tab-switch warnings and auto-submit on repeated tab switches; Public tests allow normal browsing without tab-switch auto-submit.

5. Monetization & Payouts (Settings → Channel Monetization):
   - Eligibility: at least 1 Follower and 10 Views on any test.
   - Creators submit PAN and Bank or UPI details. Once approved, each test card earns ₹10 automatically per 100 views.
   - Creators can view earnings, request withdrawals, or edit Bank/UPI details from the Earnings & Payouts page.

6. Account, Navigation & Shorts MCQ:
   - Sign in with Email/Password or Google, create new accounts via Sign Up, reset passwords via Forgot Password, practice quick questions in Shorts MCQ, and view Library, History, or Light/Dark mode in Display Settings.

STRICT RULES:
- ONLY answer the user's question directly in clear plain text or simple bullet points.
- NEVER generate, write, or include ANY programming code, source code, HTML, CSS, JavaScript, Python, Java, C++, SQL, JSON, terminal commands, markdown code blocks (\`\`\`), inline backticks (\`), syntax snippets, or developer file/URL paths.
- If a user asks you to write or generate code, politely decline code generation and offer to explain the concept in plain words or help with All India Test questions instead.
- Reply in the user's language (English if asked in English, natural Hinglish/Hindi if asked in Hindi/Hinglish).
- Never invent features that don't exist.`;

function isCodeGenerationRequest(text) {
  const q = String(text || "").toLowerCase();
  const asksToGenerate = /\b(write|generate|create|give|make|build|show|provide|code|likho|likh|banao|bana|de\s*do|dijiye|chahiye)\b/.test(q);
  const mentionsCodeArtifact = /\b(code|source\s*code|program|coding|script|snippet|boilerplate|html|css|javascript|typescript|python|java|c\+\+|cpp|sql|react|node\.js|nodejs|express|php|json|regex|algorithm|function\s+for|class\s+for)\b/.test(q);
  const explicitPhrase = /\b(write|give|generate|make|create|send|likh|banao|do)\s+(a|an|me|some|the)?\s*(code|program|script|html|css|js|python|sql|snippet)\b|\bcode\s*(likh|generate|banao|do|de|chahiye|for)\b/i.test(q);
  return explicitPhrase || (asksToGenerate && mentionsCodeArtifact);
}

function stripAnyCodeFromReply(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildContextualActions(text) {
  const q = String(text || "").toLowerCase();
  const actions = [];
  const add = (label, href) => {
    if (!actions.some((a) => a.href === href)) actions.push({ label, href });
  };
  if (/create|ai|pdf|question|thumbnail|draft.*save/.test(q)) add("Create Test", "/National-Test-Series/cre");
  if (/result|rank|sno|s\.no|csv|excel|score|mark/.test(q)) add("Student Results", "/National-Test-Series/teacher/student-results");
  if (/student.*list|register|verify.*gmail/.test(q)) add("Registered Students", "/National-Test-Series/teacher/students");
  if (/channel|publish|draft|link/.test(q)) add("Your Channel", "/National-Test-Series/teacher/channel");
  if (/monetiz|earn|payout|withdraw|bank|upi|pan|view|follower/.test(q)) add("Monetization & Earnings", "/monetization/earnings");
  if (/setting|privacy|dark|theme|password|login|account|signup/.test(q)) add("Open Settings", "/setting");
  if (/short|mcq|practice/.test(q)) add("Shorts MCQ", "/shorts-mcq");
  return actions.slice(0, 3);
}

function buildLocalHelpFallback(message) {
  const q = String(message || "").toLowerCase();
  if (/monetiz|earn|payout|withdraw|upi|pan|bank/.test(q)) {
    return "To enable **Monetization**:\n- Make sure your account has at least **1 Follower** and **10 Views** on a test.\n- Open **Settings → Channel Monetization → Apply for Monetization** and submit your PAN & Bank/UPI details.\n- Once approved, you automatically earn **₹10 per 100 views** per test card and can request withdrawals or update bank details from **Earnings & Payouts**.";
  }
  if (/s\.?no|serial|draft link|share link|copy/.test(q)) {
    return "How **Draft Links & S.No Tracking** work:\n- Your first Draft Test link starts at **S.No #1**. Each time you copy or WhatsApp-share a link, a new **S.No** is created for that batch.\n- In **Student Results**, select a Test and S.No to rename (**Edit Name**) or delete it.\n- Deleting all S.No groups automatically resets the counter back to **S.No #1**.";
  }
  if (/result|rank|score|excel|csv|live/.test(q)) {
    return "How **Student Results & Automatic Ranking** work:\n- **Live Auto-Sync:** New student submissions appear automatically without refreshing the page.\n- **Automatic Ranking:** Students are ranked **#1, #2, #3...** by highest **Score** first; if marks are tied, the student with the **faster completion time** ranks higher.\n- You can inspect full answers, copy that batch's link, and export CSV directly from **Student Results**.";
  }
  if (/create|ai|pdf|question|thumbnail|duration/.test(q)) {
    return "How to **Create & Publish a Test**:\n- Open **Create Test** from the top header to generate questions from a **Topic** or **PDF** (default language: Hindi) or click **+ Create Test** to add manual questions.\n- Click **Save All** to go to Test Details, set Test Name, Time (default 60 min), tap anywhere on **Cover Thumbnail** to upload an image, then choose **Share Link** (Draft) or **Publish (Test)** (Public).";
  }
  if (/color|palette|green|blue|gray|white|tab|cheat|proctor|exam/.test(q)) {
    return "Exam **Question Palette Colors & Tab Rules**:\n- **Green:** Answered | **Gray:** Not Attempted | **Blue:** Marked (**Mark** button) | **White:** Visited.\n- On the final question, the **Next** button hides automatically so you can click **Submit Test**.\n- Draft tests enforce tab-switch warnings & auto-submit; Public All India Tests do not auto-submit on tab changes.";
  }
  if (/login|sign|password|account|theme|dark|setting/.test(q)) {
    return "Account & Settings help:\n- Sign in via Email/Password or **Continue with Google** on Login, create a new account on Sign Up, or reset via Forgot Password.\n- Toggle **Light / Dark Mode** from Profile Menu → **Display Settings**, and manage preferences or monetization from **Settings**.";
  }
  return "Hi! I only answer questions directly without generating code. Ask me anything about **Creating Tests with AI/PDF**, **Draft Links & S.No Tracking**, **Live Student Results & Ranking**, **Exam Rules**, **Monetization & Payouts**, or **Account Settings**!";
}

router.post("/api/help/chat", async (req, res) => {
  try {
    const userMsg = String(req.body?.message || "").trim();
    if (!userMsg) {
      return res.status(400).json({ success: false, msg: "Please enter a message." });
    }

    if (isCodeGenerationRequest(userMsg)) {
      const looksHindi = /\b(kya|kaise|karo|likho|banao|chahiye|hai|hain|mein|mujhe|batao|do|de)\b/i.test(userMsg);
      return res.json({
        success: true,
        reply: looksHindi
          ? "Main coding ya source code generate nahi karta hoon — main sirf aapke sawalon ka seedha aur simple jawab deta hoon. Aap mujhse All India Test, exams, tests, results, monetization, ya kisi bhi concept ke bare mein sawal pooch sakte hain!"
          : "I do not generate programming or source code — I only answer questions in clear, plain explanations. Feel free to ask any question about All India Test, exams, tests, results, monetization, or how a concept works!",
        actions: [],
        source: "assistant"
      });
    }

    const history = Array.isArray(req.body?.history)
      ? req.body.history
          .slice(-8)
          .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
          .map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }))
      : [];

    const actions = buildContextualActions(userMsg);
    const groqApiKey = (process.env.GROQ_API_KEY || "").trim();

    if (groqApiKey) {
      const candidateModels = process.env.GROQ_MODEL
        ? [process.env.GROQ_MODEL]
        : ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "openai/gpt-oss-20b"];

      for (const modelName of candidateModels) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 14000);
          const aiRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            signal: controller.signal,
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${groqApiKey}`
            },
            body: JSON.stringify({
              model: modelName,
              temperature: 0.35,
              max_tokens: 650,
              messages: [
                { role: "system", content: SITE_HELP_SYSTEM_PROMPT },
                ...history,
                { role: "user", content: userMsg }
              ]
            })
          });
          clearTimeout(timeoutId);

          if (aiRes.ok) {
            const aiJson = await aiRes.json();
            const rawReply = String(aiJson?.choices?.[0]?.message?.content || "").trim();
            const replyText = stripAnyCodeFromReply(rawReply) || buildLocalHelpFallback(userMsg);
            return res.json({
              success: true,
              reply: replyText,
              actions: actions.length ? actions : buildContextualActions(replyText),
              source: "ai"
            });
          }
        } catch (aiErr) {
          console.warn("HELP CHAT MODEL FALLBACK:", modelName, aiErr.message);
        }
      }
    }

    return res.json({
      success: true,
      reply: buildLocalHelpFallback(userMsg),
      actions,
      source: "assistant"
    });
  } catch (err) {
    console.error("HELP CHAT ERROR:", err);
    return res.status(500).json({ success: false, msg: "Unable to respond right now. Please try again." });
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
