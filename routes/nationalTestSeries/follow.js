const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");

const Teacher = require("../../models/Teacher");
const User = require("../../models/user");
const TeacherTest = require("../../models/teacherTestModel");

function getLoggedUserId(req) {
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


// ================= FOLLOW / UNFOLLOW =================
router.post("/follow/:targetId", async (req, res) => {

  try {

    const userId = getLoggedUserId(req);
    const targetId = req.params.targetId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        msg: "Login required"
      });
    }

    // ❌ self follow block
    if (userId.toString() === targetId.toString()) {
      return res.json({
        success: false,
        msg: "You cannot follow yourself"
      });
    }

    // ================= CURRENT USER =================
    let currentUser = await User.findById(userId);
    let currentModel = "User";

    if (!currentUser) {
      currentUser = await Teacher.findById(userId);
      currentModel = "Teacher";
    }

    // ================= TARGET USER =================
    let targetUser = await User.findById(targetId);
    let targetModel = "User";

    if (!targetUser) {
      targetUser = await Teacher.findById(targetId);
      targetModel = "Teacher";
    }

    if (!currentUser || !targetUser) {
      return res.status(404).json({
        success: false,
        msg: "User not found"
      });
    }

    // ================= SAFE INIT =================
    currentUser.following =
      currentUser.following || [];

    targetUser.followers =
      targetUser.followers || [];

    // ================= CHECK FOLLOW =================
    const alreadyFollow =
      targetUser.followers.some(
        f => f.user && f.user.toString() === userId.toString()
      );
    // ================= UNFOLLOW =================
    if (alreadyFollow) {

      targetUser.followers =
        targetUser.followers.filter(
          f => f.user && f.user.toString() !== userId.toString()
        );

      currentUser.following =
        currentUser.following.filter(
          f => f.user && f.user.toString() !== targetId.toString()
        );

    }

    // ================= FOLLOW =================
    else {

      // prevent duplicate followers
      if (
        !targetUser.followers.some(
          f => f.user && f.user.toString() === userId.toString()
        )
      ) {
        targetUser.followers.push({
          user: userId,
          model: currentModel
        });
      }

      // prevent duplicate following
      if (
        !currentUser.following.some(
          f => f && f.user && f.user.toString() === targetId.toString()
        )
      ) {
        currentUser.following.push({
          user: targetId,
          model: targetModel
        });
      }

    }

    // ================= SAVE =================
    await currentUser.save();
    await targetUser.save();

    res.json({
      success: true,
      following: !alreadyFollow,
      followersCount: targetUser.followers.length,
      followerUser: {
        _id: currentUser._id,
        name: currentUser.name || "User",
        email: currentUser.email || "",
        profileImage: currentUser.profileImage || ""
      }
    });

  }

  catch (err) {

    console.log("FOLLOW ERROR:", err);

    res.status(500).json({
      success: false
    });

  }

});


// ================= MY FOLLOWERS PAGE =================
router.get("/teacher/followers", async (req, res) => {

  try {

    const userId = req.session.userId;

    let profileUser =
      await Teacher.findById(userId)
        .populate("followers.user")
        .populate("following.user")

    if (!profileUser) {

      profileUser =
        await User.findById(userId)
          .populate("followers.user")
          .populate("following.user")

    }

    if (!profileUser) {
      return res.send("User not found ❌");
    }

    res.render(
      "NationalTestSeries/Follower/FollowerTeacher",
      {
        teacher: profileUser,
        followers: profileUser.followers || [],
        following: profileUser.following || [],
        tests: [],
        isFollowing: false,
        isOwnProfile: true,
        loggedUserId: userId ? userId.toString() : null
      }
    );

  }

  catch (err) {

    console.log(err);

    res.send("Error");

  }

});


// ================= PROFILE PAGE =================
router.get("/profile/:id", async (req, res) => {

  try {

    const profileId = req.params.id;

    // ================= FIND PROFILE =================
    let profileUser =
      await Teacher.findById(profileId)
        .populate("followers.user")
        .populate("following.user")

    if (!profileUser) {

      profileUser =
        await User.findById(profileId)
          .populate("followers.user")
          .populate("following.user")

    }

    if (!profileUser) {
      return res.send("User not found ❌");
    }

    // ================= TESTS =================
    const tests =
      await TeacherTest.find({
        createdBy: profileId
      }).sort({ createdAt: -1 });

    // ================= IS FOLLOWING & OWN PROFILE =================
    const loggedUserId = getLoggedUserId(req);

    let isFollowing = false;

    if (loggedUserId) {

      isFollowing =
        profileUser.followers.some(f => {
          if (!f) return false;
          const followerUserId = f.user && f.user._id
            ? f.user._id.toString()
            : (f.user ? f.user.toString() : f._id.toString());
          return followerUserId === loggedUserId.toString();
        });

    }

    const isOwnProfile = Boolean(
      loggedUserId && loggedUserId.toString() === profileId.toString()
    );

    // ================= RENDER =================
    res.render(
      "NationalTestSeries/Follower/FollowerTeacher",
      {
        teacher: profileUser,
        followers: profileUser.followers || [],
        following: profileUser.following || [],
        tests,
        isFollowing,
        isOwnProfile,
        loggedUserId
      }
    );

  }

  catch (err) {

    console.log("PROFILE ERROR:", err);

    res.send("Error");

  }

});

module.exports = router;