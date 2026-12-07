const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");

router.post("/login", authController.login);
router.get("/logout", authController.logout);
router.get("/firebase-config", authController.getFirebaseClientConfig);
router.post("/firebase-google", authController.firebaseGoogleAuth);
router.get("/google", authController.googleAuthStart);
router.get("/google/callback", authController.googleAuthCallback);
router.post("/forgot-password", authController.forgotPassword);
router.post("/reset-password", authController.resetPassword);
router.post("/verify-otp", authController.verifyOTP);

module.exports = router;
