const express = require("express");
const path = require("path");
const session = require("express-session");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const MongoStore = require("connect-mongo");
const crypto = require("crypto");
const dns = require("dns");
const http = require("http");

const configureMiddleware = require("./config/middleware");

dotenv.config();

// Fix Node.js DNS defaulting to 127.0.0.1 on some Windows setups (causes querySrv ECONNREFUSED)
const dnsServers = dns.getServers();
if (!dnsServers.length || (dnsServers.length === 1 && dnsServers[0] === "127.0.0.1")) {
  dns.setServers(["8.8.8.8", "1.1.1.1"]);
}

const app = express();
// const port = process.env.PORT || 9192;
const PORT = Number(process.env.PORT) || 8080;
const server = http.createServer(app);

const mongoUrl = process.env.MONGODB_URI || process.env.MONGO_URI;
if (!mongoUrl) {
  console.error("❌ MONGODB_URI / MONGO_URI is not defined in .env file");
  process.exit(1);
}

// ========== SESSION CONFIGURATION (MUST BE BEFORE passport.session) ==========
app.use(
  session({
    secret: process.env.SESSION_SECRET || crypto.randomBytes(64).toString("hex"),
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
      mongoUrl: mongoUrl,
      collectionName: "sessions",
      ttl: 24 * 60 * 60, // 1 day in seconds
    }),
    cookie: {
      maxAge: 24 * 60 * 60 * 1000,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
    },
  })
);

// ========== CORE MIDDLEWARE ==========
configureMiddleware(app);
app.use(express.static(path.join(__dirname, "public")));

// ========== NO CACHE ==========
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  next();
});

// ========== VIEW ENGINE ==========
app.set("view engine", "ejs");
app.set("views", [
  path.join(__dirname, "views"),
  path.join(__dirname, "views", "NationalTestSeries"),
]);

// ========== GLOBAL USER MIDDLEWARE ==========
const User = require("./models/user");
const Teacher = require("./models/Teacher");
const Organisation = require("./models/Organisation");

app.use(async (req, res, next) => {
  res.locals.user = null;

  if (req.session && req.session.userId) {
    try {
      let user = null;

      if (req.session.userRole === "student") {
        user = await User.findById(req.session.userId);
      } else if (req.session.userRole === "teacher") {
        user = await Teacher.findById(req.session.userId);
      } else if (req.session.userRole === "organisation") {
        user = await Organisation.findById(req.session.userId);
      } else {
        user =
          (await User.findById(req.session.userId)) ||
          (await Teacher.findById(req.session.userId));
      }

      if (user) {
        if (user.isSuspended) {
          delete req.session.userId;
          delete req.session.userRole;
          delete req.session.userEmail;
          res.clearCookie("token");
        } else {
          res.locals.user = user;
        }
      }
    } catch (err) {
      console.log("User fetch error:", err);
    }
  }

  next();
});

// ========== ROOT REDIRECT TO ALL INDIA TEST ==========
app.get("/", (req, res) => {
  res.redirect("/National-Test-Series");
});

// ========== ALL INDIA TEST ROUTES ==========
const nationalTestRoutes = require("./routes/nationalTestSeries/nationalTest");
const teacherStudentTestRoutes = require("./routes/nationalTestSeries/teacherStudentTest");
const aiQuestionRoutes = require("./routes/nationalTestSeries/aiQuestionRoutes");
const followRoutes = require("./routes/nationalTestSeries/follow");
const shortRoutes = require("./routes/nationalTestSeries/shortroutes");
const settingsRoutes = require("./routes/nationalTestSeries/settingsRoutes");
const notificationRoutes = require("./routes/nationalTestSeries/notificationRoutes");
const monetizationRoutes = require("./routes/nationalTestSeries/MonetizationRouters/MonetizationApplication");
const adminMonetizationRoutes = require("./routes/admin/monetization");

app.use("/National-Test-Series", nationalTestRoutes);
app.use("/National-Test-Series", teacherStudentTestRoutes);
app.use("/National-Test-Series", aiQuestionRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api", followRoutes);
app.use("/", settingsRoutes);
app.use("/", shortRoutes);
app.use("/", monetizationRoutes);
app.use("/admin", adminMonetizationRoutes);

app.get("/test-details", (req, res) => {
  res.render("NationalTestSeries/test-details");
});

app.get("/cre", (req, res) => {
  res.render("NationalTestSeries/CreateTest/CreateTest.ejs");
});

app.get("/create-test", (req, res) => {
  res.redirect("/National-Test-Series/cre");
});

app.get("/ebook", (req, res) => {
  res.redirect("/National-Test-Series/library");
});

// ========== AUTH & USER ROUTES (for Login / Signup / Logout) ==========
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const authController = require("./controllers/authController");

app.use("/auth", authRoutes);
app.use("/user", userRoutes);
app.use("/api/user", userRoutes);

app.get("/login", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "Login", "login.html"));
});

app.get("/form", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "Signup", "form.html"));
});

app.get("/forgot-password", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "Forgot-Password", "forgot-password.html"));
});

app.get("/reset-password", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "Reset-Password", "reset-password.html"));
});

app.get("/logout", authController.logout);

// ========== CATCH-ALL 404 ==========
app.use((req, res) => {
  res.status(404).sendFile(path.join(__dirname, "public", "404", "404.html"));
});

// ========== DB + SERVER START ==========
async function startServer() {
  try {
    console.log("🔗 Connecting MongoDB...");

    await mongoose.connect(mongoUrl, {
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
    });

    console.log("✅ MongoDB Connected Successfully");

   server.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 All India Test Server running on port http://localhost:${PORT}`);
  console.log(`📘 Environment: ${process.env.NODE_ENV}`);
  console.log(`📘 Open: /National-Test-Series`);
});
  } catch (err) {
    console.error("❌ MongoDB Error:", err);
    process.exit(1);
  }
}
startServer();
