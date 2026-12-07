const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");

const TeacherTest = require("../../../models/teacherTestModel");
const Teacher = require("../../../models/Teacher");
const User = require("../../../models/user");
const Organisation = require("../../../models/Organisation");
const MonetizationApplication = require("../../../models/Monetization/Application");
const PayoutRequest = require("../../../models/Monetization/PayoutRequest");

function getAuthUserId(req) {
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

async function findLoggedAccount(req) {
  const userId = getAuthUserId(req);
  if (!userId) return null;
  const account =
    (await User.findById(userId)) ||
    (await Teacher.findById(userId)) ||
    (await Organisation.findById(userId));
  return account || null;
}

async function findApplicationForAccount(account, includeAccountNumber = false) {
  if (!account) return null;
  const email = String(account.email || "").toLowerCase().trim();
  const query = MonetizationApplication.findOne({
    $or: [{ applicantId: account._id }, ...(email ? [{ email }] : [])]
  }).sort({ updatedAt: -1 });
  if (includeAccountNumber) query.select("+accountNumber");
  return query;
}

function maskAccountNumber(num) {
  const s = String(num || "").trim();
  if (s.length <= 4) return s;
  return "•".repeat(Math.max(0, s.length - 4)) + s.slice(-4);
}

async function computeCreatorEarnings(account, appDoc) {
  if (!account) {
    return {
      totalViews: 0,
      totalLikes: 0,
      totalEarned: 0,
      totalWithdrawn: 0,
      availableBalance: 0,
      perTestRecords: [],
      payouts: []
    };
  }

  const tests = await TeacherTest.find({ createdBy: account._id }).sort({ createdAt: -1 }).lean();
  const email = String(account.email || "").toLowerCase().trim();
  const payouts = await PayoutRequest.find({
    $or: [{ applicantId: account._id }, ...(email ? [{ email }] : [])]
  })
    .sort({ createdAt: -1 })
    .lean();

  let totalViews = 0;
  let totalLikes = 0;
  let totalEarned = 0;

  const isApproved = Boolean(appDoc && appDoc.status === "Approved");
  const perTestRecords = tests.map((t) => {
    const views = Number(t.views || 0);
    const likes = Number(t.likes || 0);
    totalViews += views;
    totalLikes += likes;
    // Exact rule: every 100 views on each test card earns ₹10 automatically
    const completedBlocks = Math.floor(views / 100);
    const earned = isApproved ? completedBlocks * 10 : 0;
    const viewsTowardNext = views % 100;
    totalEarned += earned;
    return {
      testId: t._id,
      testName: t.name,
      subject: t.subject || "General",
      views,
      likes,
      completedBlocks,
      viewsTowardNext,
      status: t.status,
      earned,
      createdAt: t.createdAt
    };
  });

  totalEarned = Number(totalEarned.toFixed(2));
  const totalPaid = Number(
    payouts
      .filter((p) => p.status === "Paid")
      .reduce((sum, p) => sum + Number(p.amount || 0), 0)
      .toFixed(2)
  );
  const totalWithdrawn = Number(
    payouts
      .filter((p) => p.status !== "Rejected")
      .reduce((sum, p) => sum + Number(p.amount || 0), 0)
      .toFixed(2)
  );
  const availableBalance = Number(Math.max(0, totalEarned - totalWithdrawn).toFixed(2));

  return {
    totalViews,
    totalLikes,
    totalEarned,
    totalPaid,
    totalWithdrawn,
    availableBalance,
    perTestRecords,
    payouts
  };
}

// ================= MONETIZATION STATUS API =================
router.get("/api/monetization-status", async (req, res) => {
  try {
    const account = await findLoggedAccount(req);
    if (!account) {
      return res.json({
        status: "Inactive",
        paymentAccount: "Not linked",
        estimatedEarnings: "₹0.00",
        rejectionReason: ""
      });
    }

    const appDoc = await findApplicationForAccount(account, true);
    if (!appDoc) {
      return res.json({
        status: "Inactive",
        paymentAccount: "Not linked",
        estimatedEarnings: "₹0.00",
        rejectionReason: ""
      });
    }

    const earnings = await computeCreatorEarnings(account, appDoc);
    let paymentAccount = "Not linked";
    if (appDoc.status === "Approved") {
      paymentAccount = "Active";
    } else if (appDoc.status === "Pending") {
      paymentAccount = "Pending";
    }

    return res.json({
      status: appDoc.status,
      paymentAccount,
      bankName: appDoc.bankName || "",
      accountNumberMasked: maskAccountNumber(appDoc.accountNumber),
      upiId: appDoc.upiId || "",
      estimatedEarnings: `₹${earnings.availableBalance.toFixed(2)}`,
      totalEarned: earnings.totalEarned,
      availableBalance: earnings.availableBalance,
      isEditVerification: Boolean(appDoc.isEditVerification),
      rejectionReason: appDoc.rejectionReason || ""
    });
  } catch (err) {
    console.log("MONETIZATION STATUS ERROR:", err);
    return res.json({
      status: "Inactive",
      paymentAccount: "Not linked",
      estimatedEarnings: "₹0.00",
      rejectionReason: ""
    });
  }
});

// ================= LEGACY ADMIN HELPER ROUTES =================
router.post("/admin/approve-monetization/:id", async (req, res) => {
  try {
    await MonetizationApplication.findByIdAndUpdate(req.params.id, {
      status: "Approved",
      approvedAt: new Date(),
      rejectionReason: ""
    });
    res.json({ success: true });
  } catch (err) {
    console.log(err);
    res.status(500).json({ success: false });
  }
});

router.post("/admin/reject-monetization/:id", async (req, res) => {
  try {
    await MonetizationApplication.findByIdAndUpdate(req.params.id, {
      status: "Rejected"
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false });
  }
});

router.get("/admin/approved-monetization", async (req, res) => {
  const data = await MonetizationApplication.find({ status: "Approved" }).select("+accountNumber");
  res.json(data);
});

router.get("/admin/approved-monetization-page", async (req, res) => {
  const users = await MonetizationApplication.find({ status: "Approved" }).select("+accountNumber");
  res.render("Admin/monetizationRequest/monetizationSeccsfully", { users });
});

// ================= ELIGIBILITY CHECK =================
router.get("/api/monetization/check", async (req, res) => {
  try {
    const account = await findLoggedAccount(req);
    if (!account) {
      return res.json({ success: false, message: "❌ Please login first" });
    }

    const existingApp = await findApplicationForAccount(account, false);
    if (existingApp && (existingApp.status === "Approved" || existingApp.status === "Pending")) {
      return res.json({
        success: false,
        message:
          existingApp.status === "Approved"
            ? "✅ Monetization is already Active on your account."
            : "⏳ Your monetization verification is currently under review by our Partner Verification Team."
      });
    }

    const followers = account.followers?.length || 0;
    const tests = await TeacherTest.find({ createdBy: account._id });
    let highestViews = 0;
    tests.forEach((test) => {
      highestViews = Math.max(highestViews, test.views || 0);
    });

    if (followers < 500) {
      return res.json({
        success: false,
        message: `❌ Monetization not available\n\nFollowers: ${followers}/500`
      });
    }

    if (highestViews < 1000) {
      return res.json({
        success: false,
        message: `❌ Monetization not available\n\nHighest Views: ${highestViews}/1000`
      });
    }

    return res.json({ success: true });
  } catch (err) {
    console.log("MONETIZATION CHECK ERROR:", err);
    return res.json({ success: false, message: "Server Error" });
  }
});

// ================= APPLY FORM =================
router.get("/monetization/apply", async (req, res) => {
  const account = await findLoggedAccount(req);
  const existingApp = account ? await findApplicationForAccount(account, true) : null;
  const isEdit = req.query.mode === "edit" && Boolean(existingApp);

  res.render("NationalTestSeries/Monetization/apply", {
    errorMsg: null,
    isEditMode: isEdit,
    formData: isEdit
      ? {
          fullName: existingApp.fullName || "",
          mobileNumber: existingApp.mobileNumber || "",
          email: existingApp.email || "",
          panNumber: existingApp.panNumber || "",
          address: existingApp.address || "",
          state: existingApp.state || "",
          district: existingApp.district || "",
          pincode: existingApp.pincode || "",
          bankName: existingApp.bankName || "",
          accountNumber: existingApp.accountNumber || "",
          confirmAccountNumber: existingApp.accountNumber || "",
          ifscCode: existingApp.ifscCode || "",
          upiId: existingApp.upiId || ""
        }
      : { email: account?.email || "", fullName: account?.name || "" }
  });
});

// ================= EDIT FORM PAGE (AUTOFILLED FOR RE-VERIFICATION) =================
router.get("/monetization/edit", async (req, res) => {
  const account = await findLoggedAccount(req);
  if (!account) {
    return res.redirect("/login?redirect=" + encodeURIComponent("/monetization/edit"));
  }

  const existingApp = await findApplicationForAccount(account, true);
  if (!existingApp) {
    return res.redirect("/monetization/apply");
  }

  return res.render("NationalTestSeries/Monetization/apply", {
    errorMsg: null,
    isEditMode: true,
    formData: {
      fullName: existingApp.fullName || "",
      mobileNumber: existingApp.mobileNumber || "",
      email: existingApp.email || "",
      panNumber: existingApp.panNumber || "",
      address: existingApp.address || "",
      state: existingApp.state || "",
      district: existingApp.district || "",
      pincode: existingApp.pincode || "",
      bankName: existingApp.bankName || "",
      accountNumber: existingApp.accountNumber || "",
      confirmAccountNumber: existingApp.accountNumber || "",
      ifscCode: existingApp.ifscCode || "",
      upiId: existingApp.upiId || ""
    }
  });
});

router.get("/monetization-request-submitted", (req, res) => {
  res.render("NationalTestSeries/Monetization/Monetization-request-submitted");
});

// ================= SUBMIT OR RE-SUBMIT EDIT FOR ADMIN VERIFICATION =================
router.post("/monetization/apply", async (req, res) => {
  const isEditMode = req.body.isEditMode === "true" || req.query.mode === "edit";
  try {
    const account = await findLoggedAccount(req);
    const body = { ...req.body };
    delete body.isEditMode;

    if (body.panNumber) body.panNumber = String(body.panNumber).toUpperCase().trim();
    if (body.ifscCode) body.ifscCode = String(body.ifscCode).toUpperCase().trim();
    if (body.email) body.email = String(body.email).toLowerCase().trim();

    if (body.confirmAccountNumber && body.accountNumber !== body.confirmAccountNumber) {
      return res.status(400).render("NationalTestSeries/Monetization/apply", {
        errorMsg: "Account Number and Confirm Account Number do not match.",
        isEditMode,
        formData: body
      });
    }
    delete body.confirmAccountNumber;

    const existingApp = account ? await findApplicationForAccount(account, false) : null;

    let savedApp;
    if (existingApp) {
      // Update existing record & set back to Pending so Admin must verify again!
      Object.assign(existingApp, {
        ...body,
        applicantId: account._id,
        status: "Pending",
        approvedAt: null,
        rejectionReason: "",
        isEditVerification: true,
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"]
      });
      savedApp = await existingApp.save();
    } else {
      savedApp = await MonetizationApplication.create({
        ...body,
        applicantId: account ? account._id : null,
        status: "Pending",
        isEditVerification: false,
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"]
      });
    }

    return res.render("NationalTestSeries/Monetization/Monetization-request-submitted", {
      applicationId: savedApp._id,
      isEditVerification: Boolean(savedApp.isEditVerification)
    });
  } catch (error) {
    console.error("APPLICATION ERROR:", error);

    let errorMsg = "Please check your details and try again.";
    if (error.name === "ValidationError" && error.errors) {
      const msgs = Object.values(error.errors).map((e) => {
        if (e.path === "panNumber") return "Invalid PAN number (10 chars required, e.g. ABCDE1234F)";
        if (e.path === "ifscCode") return "Invalid IFSC code (11 chars required, e.g. SBIN0001234)";
        return e.message;
      });
      errorMsg = msgs.join(" • ");
    } else if (error.code === 11000) {
      errorMsg = "An application with this PAN number has already been submitted.";
    }

    return res.status(400).render("NationalTestSeries/Monetization/apply", {
      errorMsg,
      isEditMode,
      formData: req.body || {}
    });
  }
});

// ================= EARNINGS & WITHDRAW PAGE =================
router.get("/monetization/earnings", async (req, res) => {
  try {
    const account = await findLoggedAccount(req);
    if (!account) {
      return res.redirect("/login?redirect=" + encodeURIComponent("/monetization/earnings"));
    }

    const appDoc = await findApplicationForAccount(account, true);
    const earnings = await computeCreatorEarnings(account, appDoc);

    return res.render("NationalTestSeries/Monetization/earnings", {
      account,
      application: appDoc
        ? {
            ...appDoc.toObject(),
            accountNumberMasked: maskAccountNumber(appDoc.accountNumber)
          }
        : null,
      earnings,
      statusMsg: req.query.msg || null,
      errMsg: req.query.err || null
    });
  } catch (err) {
    console.error("EARNINGS PAGE ERROR:", err);
    return res.status(500).send("Server Error loading earnings");
  }
});

// ================= LIVE EARNINGS SUMMARY JSON (for automatic view->₹10 refresh) =================
router.get("/api/monetization/earnings-summary", async (req, res) => {
  try {
    const account = await findLoggedAccount(req);
    if (!account) return res.status(401).json({ success: false });
    const appDoc = await findApplicationForAccount(account, true);
    const earnings = await computeCreatorEarnings(account, appDoc);
    return res.json({
      success: true,
      status: appDoc ? appDoc.status : "Inactive",
      earnings
    });
  } catch (err) {
    console.error("EARNINGS SUMMARY ERROR:", err);
    return res.status(500).json({ success: false });
  }
});

// ================= SUBMIT WITHDRAWAL REQUEST =================
router.post("/monetization/withdraw", async (req, res) => {
  try {
    const account = await findLoggedAccount(req);
    if (!account) {
      return res.redirect("/login?redirect=" + encodeURIComponent("/monetization/earnings"));
    }

    const appDoc = await findApplicationForAccount(account, true);
    if (!appDoc || appDoc.status !== "Approved") {
      return res.redirect(
        "/monetization/earnings?err=" +
          encodeURIComponent("Monetization must be Approved/Active to withdraw earnings.")
      );
    }

    const earnings = await computeCreatorEarnings(account, appDoc);
    const requestedAmount = Number(req.body.amount || earnings.availableBalance);

    if (!requestedAmount || requestedAmount < 100) {
      return res.redirect(
        "/monetization/earnings?err=" +
          encodeURIComponent("Minimum withdrawal threshold is ₹100.")
      );
    }

    if (requestedAmount > earnings.availableBalance) {
      return res.redirect(
        "/monetization/earnings?err=" +
          encodeURIComponent("Requested amount exceeds available balance.")
      );
    }

    await PayoutRequest.create({
      applicantId: account._id,
      email: appDoc.email,
      fullName: appDoc.fullName,
      amount: requestedAmount,
      bankName: appDoc.bankName,
      accountNumber: appDoc.accountNumber || "",
      accountNumberMasked: maskAccountNumber(appDoc.accountNumber),
      ifscCode: appDoc.ifscCode,
      upiId: appDoc.upiId || "",
      status: "Requested"
    });

    return res.redirect(
      "/monetization/earnings?msg=" +
        encodeURIComponent(`Withdrawal request of ₹${requestedAmount.toFixed(2)} submitted to our Finance & Payouts Team!`)
    );
  } catch (err) {
    console.error("WITHDRAW ERROR:", err);
    return res.redirect(
      "/monetization/earnings?err=" + encodeURIComponent("Server error while submitting withdrawal.")
    );
  }
});

module.exports = router;
