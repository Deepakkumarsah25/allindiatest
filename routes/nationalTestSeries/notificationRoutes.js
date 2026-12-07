const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");

const Notification = require("../../models/Notification");
const Teacher = require("../../models/Teacher");
const User = require("../../models/user");

function getAuthUser(req) {
  if (req.session?.userId) {
    return {
      userId: req.session.userId.toString(),
      role: req.session.userRole || "student"
    };
  }
  const token = req.cookies?.token;
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || "secret123");
      if (decoded?.userId) {
        return {
          userId: decoded.userId.toString(),
          role: decoded.role || "student"
        };
      }
    } catch (_) {}
  }
  return null;
}

// GET /api/notifications - list notifications for logged-in user
router.get("/", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) {
      return res.json({
        success: true,
        loggedIn: false,
        notifications: [],
        unreadCount: 0
      });
    }

    const docs = await Notification.find({
      recipient: auth.userId,
      isHidden: { $ne: true }
    })
      .sort({ createdAt: -1 })
      .limit(35)
      .populate("teacher", "name channelName profileImage")
      .populate("test", "name thumbnail status")
      .lean();

    const notifications = docs
      .filter(doc => !doc.test || doc.test.status === "published")
      .map(doc => {
        const liveTeacher = doc.teacher && typeof doc.teacher === "object" ? doc.teacher : null;
        const liveTest = doc.test && typeof doc.test === "object" ? doc.test : null;
        const teacherName =
          (liveTeacher?.channelName && liveTeacher.channelName.trim()) ||
          liveTeacher?.name ||
          doc.teacherName ||
          "Teacher";
        return {
          _id: doc._id,
          teacherId: liveTeacher?._id || doc.teacher,
          teacherName,
          teacherImage: liveTeacher?.profileImage || doc.teacherImage || "",
          testId: liveTest?._id || doc.test,
          testName: liveTest?.name || doc.testName,
          testThumbnail: liveTest?.thumbnail || doc.testThumbnail || "",
          testLink: doc.testLink || `/National-Test-Series/test/${liveTest?._id || doc.test}`,
          isRead: Boolean(doc.isRead),
          createdAt: doc.createdAt
        };
      });

    const unreadCount = notifications.reduce(
      (sum, item) => sum + (item.isRead ? 0 : 1),
      0
    );

    return res.json({
      success: true,
      loggedIn: true,
      notifications,
      unreadCount
    });
  } catch (err) {
    console.error("NOTIFICATIONS FETCH ERROR:", err);
    return res.status(500).json({ success: false, notifications: [], unreadCount: 0 });
  }
});

// POST /api/notifications/:id/read - mark single notification read
router.post("/:id/read", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) return res.status(401).json({ success: false });

    await Notification.updateOne(
      { _id: req.params.id, recipient: auth.userId },
      { $set: { isRead: true } }
    );
    return res.json({ success: true });
  } catch (err) {
    console.error("NOTIFICATION READ ERROR:", err);
    return res.status(500).json({ success: false });
  }
});

// POST /api/notifications/read-all - mark all visible notifications read
router.post("/read-all", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) return res.status(401).json({ success: false });

    await Notification.updateMany(
      { recipient: auth.userId, isHidden: { $ne: true }, isRead: false },
      { $set: { isRead: true } }
    );
    return res.json({ success: true });
  } catch (err) {
    console.error("NOTIFICATION READ ALL ERROR:", err);
    return res.status(500).json({ success: false });
  }
});

// POST /api/notifications/:id/hide - hide single notification
router.post("/:id/hide", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) return res.status(401).json({ success: false });

    await Notification.updateOne(
      { _id: req.params.id, recipient: auth.userId },
      { $set: { isHidden: true, isRead: true } }
    );
    return res.json({ success: true });
  } catch (err) {
    console.error("NOTIFICATION HIDE ERROR:", err);
    return res.status(500).json({ success: false });
  }
});

// POST /api/notifications/mute-teacher/:teacherId - turn off all notifications from a teacher
router.post("/mute-teacher/:teacherId", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    if (!auth) return res.status(401).json({ success: false });

    const { teacherId } = req.params;
    await Promise.all([
      User.updateOne({ _id: auth.userId }, { $addToSet: { mutedTeachers: teacherId } }),
      Teacher.updateOne({ _id: auth.userId }, { $addToSet: { mutedTeachers: teacherId } }),
      Notification.updateMany(
        { recipient: auth.userId, teacher: teacherId },
        { $set: { isHidden: true, isRead: true } }
      )
    ]);

    return res.json({ success: true });
  } catch (err) {
    console.error("MUTE TEACHER ERROR:", err);
    return res.status(500).json({ success: false });
  }
});

module.exports = router;
