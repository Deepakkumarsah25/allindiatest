const User = require("../models/user");
const Teacher = require("../models/Teacher");
const Organisation = require("../models/Organisation");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const cookieParser = require("cookie-parser");

// const {jwtAuthMiddleware, generateToken} = require("../utils/jwt")
const jwt = require("jsonwebtoken");
const { sendEmail } = require("../utils/sendEmail");
const { storeOTP, validateOTP, findUserByEmail } = require("../utils/otpUtils");
// authController.js
exports.login = async (req, res) => {
  let { email, password } = req.body;
  if (!email) {
    return res.status(400).json({ success: false, message: "Email is required" });
  }

  email = email.toLowerCase().trim();



  try {
    // 🔹 Check in all collections
    let user = await User.findOne({ email });

    if (!user) {
      const Teacher = require("../models/Teacher");
      user = await Teacher.findOne({ email });
    }

    if (!user) {
      const Organisation = require("../models/Organisation");
      user = await Organisation.findOne({ email });
    }

    // 🔹 User not found
    if (!user) {
      return res.send("Invalid email or password");
    }

    // 🔹 Compare password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.send("Invalid email or password");
    }

    if (user.isSuspended) {
      return res.redirect("/login?googleError=" + encodeURIComponent("Your account has been suspended by our Trust & Safety Team. Please contact support."));
    }

    user.lastLoginAt = new Date();
    user.loginCount = Number(user.loginCount || 0) + 1;
    await user.save();

    // 🔹 Generate token
    const token = jwt.sign(
      { userId: user._id, role: user.role },
      process.env.JWT_SECRET || "secret123",
      { expiresIn: "1h" }
    );

    // 🔹 Set cookie
    res.cookie("token", token, {
      httpOnly: true,
      secure: false, // local development
      maxAge: 3600000,
    });
// 🔥 SESSION SAVE
req.session.userId = user._id;
req.session.userRole = user.role;
req.session.userEmail = user.email;

// 🔥 REDIRECT FIX
//const redirectUrl = req.session.redirectTo || "/rts/dashboard";
const redirectUrl = req.body.redirect || req.query.redirect;

// 🟢 STUDENT
if (user.role === "student") {
  return res.redirect(redirectUrl || "/National-Test-Series");
}

// 🟢 TEACHER 🔥
if (user.role === "teacher") {

  // agar redirect hai (like specific page)
  if (redirectUrl) {
    return res.redirect(redirectUrl);
  }

  // standalone AllindiaTest me All India Test par bhejo
  return res.redirect("/National-Test-Series");
}

    if (user.role === "organisation") {
      return res.redirect(redirectUrl || "/National-Test-Series");
    }

    if (user.role === "admin") {
      return res.redirect(redirectUrl || "/admin/monetization-requests-page");
    }

    return res.send("Invalid role");

  } catch (error) {
    console.error("Login error:", error);
    res.status(500).send("Server error");
  }
};

function getSafeRedirectUrl(rawUrl, fallback = "/National-Test-Series") {
  if (typeof rawUrl !== "string") return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  return trimmed;
}

function getDefaultRedirectForRole(role, explicitRedirect) {
  if (explicitRedirect && explicitRedirect !== "/National-Test-Series") {
    return explicitRedirect;
  }
  if (role === "admin") {
    return explicitRedirect || "/admin/monetization-requests-page";
  }
  return explicitRedirect || "/National-Test-Series";
}

function getGoogleCallbackUrl(req) {
  if (process.env.GOOGLE_CALLBACK_URL) {
    return process.env.GOOGLE_CALLBACK_URL.trim();
  }
  return `${req.protocol}://${req.get("host")}/auth/google/callback`;
}

exports.googleAuthStart = (req, res) => {
  const sourcePage = req.query.source === "signup" ? "/Signup/form.html" : "/login";
  const safeRedirect = getSafeRedirectUrl(req.query.redirect, "/National-Test-Series");
  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();

  if (!clientId || !clientSecret) {
    const msg = "Google login setup is pending on this server (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).";
    return res.redirect(`${sourcePage}?googleError=${encodeURIComponent(msg)}`);
  }

  const state = crypto.randomBytes(24).toString("hex");
  req.session.googleOAuthState = state;
  req.session.googleOAuthRedirect = safeRedirect;
  req.session.googleOAuthSource = sourcePage;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getGoogleCallbackUrl(req),
    response_type: "code",
    scope: "openid email profile",
    prompt: "select_account",
    state,
  });

  req.session.save(() => {
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });
};

exports.googleAuthCallback = async (req, res) => {
  const sourcePage = req.session?.googleOAuthSource === "/Signup/form.html" ? "/Signup/form.html" : "/login";
  const expectedState = req.session?.googleOAuthState;
  const savedRedirect = getSafeRedirectUrl(req.session?.googleOAuthRedirect, "/National-Test-Series");

  if (req.session) {
    delete req.session.googleOAuthState;
    delete req.session.googleOAuthRedirect;
    delete req.session.googleOAuthSource;
  }

  try {
    if (req.query.error) {
      return res.redirect(`${sourcePage}?googleError=${encodeURIComponent("Google sign-in was cancelled or denied.")}`);
    }

    const code = req.query.code;
    const state = req.query.state;
    if (!code || !expectedState || state !== expectedState) {
      return res.redirect(`${sourcePage}?googleError=${encodeURIComponent("Invalid Google login session. Please try again.")}`);
    }

    const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
    if (!clientId || !clientSecret) {
      return res.redirect(`${sourcePage}?googleError=${encodeURIComponent("Google login is not configured on this server.")}`);
    }

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: getGoogleCallbackUrl(req),
        grant_type: "authorization_code",
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      return res.redirect(`${sourcePage}?googleError=${encodeURIComponent("Could not verify Google account. Please try again.")}`);
    }

    const userInfoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile = await userInfoRes.json();
    if (!userInfoRes.ok || !profile.email || profile.email_verified === false) {
      return res.redirect(`${sourcePage}?googleError=${encodeURIComponent("Verified Google email address is required.")}`);
    }

    const email = profile.email.toLowerCase().trim();
    let user =
      (await User.findOne({ email })) ||
      (await Teacher.findOne({ email })) ||
      (await Organisation.findOne({ email }));

    if (!user) {
      const randomPassword = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
      user = await User.create({
        name: (profile.name || email.split("@")[0]).trim(),
        email,
        password: randomPassword,
        role: "student",
        profileImage: profile.picture || "",
      });
    } else if (!user.profileImage && profile.picture) {
      user.profileImage = profile.picture;
      await user.save();
    }

    if (user.isSuspended) {
      return res.redirect(`${sourcePage}?googleError=${encodeURIComponent("Your account has been suspended by our Trust & Safety Team. Please contact support.")}`);
    }

    user.lastLoginAt = new Date();
    user.loginCount = Number(user.loginCount || 0) + 1;
    await user.save();

    const { targetUrl } = issueAuthCookiesAndSession(req, res, user, savedRedirect);

    req.session.save(() => {
      res.redirect(targetUrl);
    });
  } catch (err) {
    console.error("GOOGLE AUTH ERROR:", err);
    return res.redirect(`${sourcePage}?googleError=${encodeURIComponent("Google sign-in failed due to a server error.")}`);
  }
};

function issueAuthCookiesAndSession(req, res, user, rawRedirect) {
  const role = user.role || "student";
  const token = jwt.sign(
    { userId: user._id, role },
    process.env.JWT_SECRET || "secret123",
    { expiresIn: "1h" }
  );

  res.cookie("token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 3600000,
  });

  req.session.userId = user._id;
  req.session.userRole = role;
  req.session.userEmail = user.email;

  const safeRedirect = getSafeRedirectUrl(rawRedirect, "/National-Test-Series");
  const targetUrl = getDefaultRedirectForRole(role, safeRedirect);
  return { role, targetUrl };
}

let cachedGoogleCerts = null;
let cachedGoogleCertsExpiry = 0;

async function getFirebasePublicCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts && now < cachedGoogleCertsExpiry) {
    return cachedGoogleCerts;
  }

  const response = await fetch(
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
  );
  if (!response.ok) {
    throw new Error("Failed to fetch Google public certificates");
  }

  const certs = await response.json();
  const cacheControl = response.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  cachedGoogleCerts = certs;
  cachedGoogleCertsExpiry = now + Math.max(60, maxAgeSeconds) * 1000;
  return certs;
}

async function verifyFirebaseIdToken(idToken, projectId) {
  const decodedHeader = jwt.decode(idToken, { complete: true });
  if (!decodedHeader || !decodedHeader.header) {
    throw new Error("Malformed Firebase ID token");
  }
  const { alg, kid } = decodedHeader.header;
  if (alg !== "RS256" || !kid) {
    throw new Error("Unsupported Firebase token algorithm");
  }

  let certs = await getFirebasePublicCerts(false);
  let cert = certs[kid];
  if (!cert) {
    certs = await getFirebasePublicCerts(true);
    cert = certs[kid];
  }
  if (!cert) {
    throw new Error("Unknown Firebase signing certificate");
  }

  const payload = jwt.verify(idToken, cert, {
    algorithms: ["RS256"],
    audience: projectId,
    issuer: `https://securetoken.google.com/${projectId}`,
  });

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!payload.sub || typeof payload.sub !== "string" || payload.sub.length > 128) {
    throw new Error("Invalid token subject");
  }
  if (typeof payload.auth_time === "number" && payload.auth_time > nowSeconds + 300) {
    throw new Error("Token auth_time is in the future");
  }
  if (!payload.email || payload.email_verified !== true) {
    throw new Error("Verified Google email is required");
  }
  if (payload.firebase?.sign_in_provider && payload.firebase.sign_in_provider !== "google.com") {
    throw new Error("Only Google sign-in provider is accepted");
  }

  return payload;
}

exports.getFirebaseClientConfig = (req, res) => {
  const apiKey = (process.env.FIREBASE_API_KEY || "").trim();
  const authDomain = (process.env.FIREBASE_AUTH_DOMAIN || "").trim();
  const projectId = (process.env.FIREBASE_PROJECT_ID || "").trim();
  const storageBucket = (process.env.FIREBASE_STORAGE_BUCKET || "").trim();
  const messagingSenderId = (process.env.FIREBASE_MESSAGING_SENDER_ID || "").trim();
  const appId = (process.env.FIREBASE_APP_ID || "").trim();

  if (!apiKey || !authDomain || !projectId || !appId) {
    return res.status(503).json({
      success: false,
      message: "Firebase configuration missing in server .env",
    });
  }

  return res.json({
    success: true,
    config: {
      apiKey,
      authDomain,
      projectId,
      storageBucket,
      messagingSenderId,
      appId,
    },
  });
};

exports.firebaseGoogleAuth = async (req, res) => {
  try {
    const projectId = (process.env.FIREBASE_PROJECT_ID || "").trim();
    if (!projectId) {
      return res.status(503).json({
        success: false,
        message: "FIREBASE_PROJECT_ID missing in server .env",
      });
    }

    const idToken = typeof req.body?.idToken === "string" ? req.body.idToken.trim() : "";
    if (!idToken) {
      return res.status(400).json({
        success: false,
        message: "Firebase ID token is required",
      });
    }

    const decoded = await verifyFirebaseIdToken(idToken, projectId);
    const email = decoded.email.toLowerCase().trim();
    const displayName = (decoded.name || email.split("@")[0]).trim();
    const photoUrl = typeof decoded.picture === "string" ? decoded.picture.trim() : "";

    let user =
      (await User.findOne({ email })) ||
      (await Teacher.findOne({ email })) ||
      (await Organisation.findOne({ email }));

    if (!user) {
      const randomPassword = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
      user = await User.create({
        name: displayName,
        email,
        password: randomPassword,
        role: "student",
        profileImage: photoUrl,
      });
    } else if (!user.profileImage && photoUrl) {
      user.profileImage = photoUrl;
      await user.save();
    }

    if (user.isSuspended) {
      return res.status(403).json({
        success: false,
        message: "Your account has been suspended by our Trust & Safety Team. Please contact support.",
      });
    }

    user.lastLoginAt = new Date();
    user.loginCount = Number(user.loginCount || 0) + 1;
    await user.save();

    const { targetUrl } = issueAuthCookiesAndSession(req, res, user, req.body?.redirect);

    req.session.save(() => {
      res.json({
        success: true,
        redirectUrl: targetUrl,
      });
    });
  } catch (err) {
    console.error("FIREBASE GOOGLE AUTH ERROR:", err.message || err);
    return res.status(401).json({
      success: false,
      message: "Google sign-in verification failed. Please try again.",
    });
  }
};


exports.logout = (req, res) => {

    res.clearCookie("token");

    req.session.destroy((err) => {

        if (err) {

            console.log(err);

            return res.status(500).json({
                success: false
            });

        }

        res.clearCookie("connect.sid");

        res.set({
            "Cache-Control": "no-store, no-cache, must-revalidate, private",
            "Pragma": "no-cache",
            "Expires": "0"
        });

        return res.json({
            success: true
        });

    });

};
exports.verifyOTP = async (req, res) => {
  const { email, otp } = req.body;

  try {
    const user = await findUserByEmail(email);

    const isValidOTP = await validateOTP(email, otp);

    if (!isValidOTP) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired OTP",
      });
    }

    // Clear used OTP fields after verification
    user.otp = null;
    user.otpExpiry = null;
    await user.save();

    res.status(200).json({
      success: true,
      message: "OTP verified successfully",
    });

  } catch (error) {
    console.error("Error verifying OTP:", error);
    res.status(500).json({ success: false });
  }
};

exports.forgotPassword = async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({
      success: false,
      error: "Email is required",
    });
  }

  try {
    const user = await findUserByEmail(email);

    if (!user) {
      return res.status(404).json({
        success: false,
        error: "No account found with this email",
      });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    await storeOTP(email, otp);

    const message = `
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">

<style>
body{
    margin:0;
    padding:0;
    background:#f4f7fb;
    font-family:Arial,sans-serif;
}

.wrapper{
    width:100%;
    padding:30px 0;
}

.container{
    max-width:650px;
    margin:auto;
    background:#ffffff;
    border-radius:16px;
    overflow:hidden;
    box-shadow:0 8px 30px rgba(0,0,0,0.08);
}

.header{
    background:linear-gradient(135deg,#2563eb,#1d4ed8);
    color:#fff;
    text-align:center;
    padding:35px;
}

.header h1{
    margin:0;
    font-size:32px;
}

.header p{
    margin-top:10px;
    opacity:.9;
}

.content{
    padding:35px;
    color:#333;
    line-height:1.8;
}

.otp-box{
    margin:25px 0;
    padding:20px;
    text-align:center;
    background:#f8fafc;
    border:2px dashed #2563eb;
    border-radius:12px;
}

.otp{
    font-size:42px;
    font-weight:bold;
    letter-spacing:8px;
    color:#2563eb;
}

.alert{
    margin-top:20px;
    background:#fff8e1;
    border-left:5px solid #f59e0b;
    padding:15px;
    border-radius:8px;
}

.footer{
    text-align:center;
    background:#f8fafc;
    padding:25px;
    color:#666;
    font-size:13px;
}
</style>
</head>

<body>

<div class="wrapper">
  <div class="container">

    <div class="header">
      <h1>RRID Tech Private Limited</h1>
      <p>Password Reset Verification</p>
    </div>

    <div class="content">
      <h2>Hello,</h2>

      <p>
        We received a request to reset the password for your RRID Tech Private Limited account.
      </p>

      <p>
        Use the OTP below to continue:
      </p>

      <div class="otp-box">
        <div class="otp">${otp}</div>
      </div>

      <p>
        This OTP is valid for <strong>10 minutes</strong>.
      </p>

      <div class="alert">
        <strong>Security Notice:</strong><br>
        Never share this OTP with anyone.
        RRID Tech Private Limited will never ask for your OTP via call, email or message.
      </div>
    </div>

    <div class="footer">
      © ${new Date().getFullYear()} RRID Tech Private Limited. All Rights Reserved.
      <br>
      This is an automated email. Please do not reply.
    </div>

  </div>
</div>

</body>
</html>
`;

    await sendEmail(
      email,
      "RID Bharat Password Reset OTP",
      message
    );

    return res.status(200).json({
      success: true,
      message: "OTP sent successfully",
    });

  } catch (error) {
    console.error("Error sending OTP:", error);

    return res.status(500).json({
      success: false,
      error: "Internal server error",
    });
  }
};
exports.resetPassword = async (req, res) => {
  const { email, newPassword } = req.body;

  try {
    let user = await User.findOne({ email });

    if (!user) {
      const Teacher = require("../models/Teacher");
      user = await Teacher.findOne({ email });
    }

    if (!user) {
      const Organisation = require("../models/Organisation");
      user = await Organisation.findOne({ email });
    }

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedPassword;
    await user.save();

    res.json({ success: true, message: "Password reset successful" });

  } catch (error) {
    console.error("Reset error:", error);
    res.status(500).json({ success: false });
  }
};
exports.logout = (req, res) => {
    res.clearCookie("token"); // agar JWT use kar raha hai
    req.session?.destroy?.(); // agar session use ho raha hai

    return res.redirect("/login");
};