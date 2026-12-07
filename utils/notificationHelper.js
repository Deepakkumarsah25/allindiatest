const Notification = require("../models/Notification");
const Teacher = require("../models/Teacher");
const User = require("../models/user");

/**
 * Fan out a YouTube-style notification to every follower when a teacher uploads/publishes a public test.
 */
async function notifyFollowersOnTestPublish(test) {
  if (!test || !test._id || !test.createdBy) return { created: 0 };
  if (test.status !== "published") return { created: 0 };

  const creatorId = test.createdBy._id ? test.createdBy._id : test.createdBy;
  const creatorIdStr = creatorId.toString();

  let creatorDoc = await Teacher.findById(creatorId).select(
    "name channelName profileImage followers"
  );
  let creatorModel = "Teacher";

  if (!creatorDoc) {
    creatorDoc = await User.findById(creatorId).select(
      "name channelName profileImage followers"
    );
    creatorModel = "User";
  }

  if (!creatorDoc || !Array.isArray(creatorDoc.followers) || creatorDoc.followers.length === 0) {
    return { created: 0 };
  }

  const teacherName =
    (creatorDoc.channelName && creatorDoc.channelName.trim()) ||
    creatorDoc.name ||
    "Teacher";
  const teacherImage = creatorDoc.profileImage || "";
  const testLink = `/National-Test-Series/test/${test._id}`;

  const followerEntries = [];
  const seenRecipients = new Set();
  for (const f of creatorDoc.followers) {
    if (!f || !f.user) continue;
    const rid = f.user.toString();
    if (rid === creatorIdStr || seenRecipients.has(rid)) continue;
    seenRecipients.add(rid);
    followerEntries.push({
      recipient: f.user,
      recipientModel: f.model === "Teacher" ? "Teacher" : "User"
    });
  }

  if (followerEntries.length === 0) return { created: 0 };

  // Filter out followers who muted notifications from this teacher
  const userIds = followerEntries.filter(x => x.recipientModel === "User").map(x => x.recipient);
  const teacherFollowerIds = followerEntries.filter(x => x.recipientModel === "Teacher").map(x => x.recipient);
  const mutedRecipientSet = new Set();

  if (userIds.length > 0) {
    const mutedUsers = await User.find({
      _id: { $in: userIds },
      mutedTeachers: creatorId
    }).select("_id");
    mutedUsers.forEach(u => mutedRecipientSet.add(u._id.toString()));
  }

  if (teacherFollowerIds.length > 0) {
    const mutedTeachers = await Teacher.find({
      _id: { $in: teacherFollowerIds },
      mutedTeachers: creatorId
    }).select("_id");
    mutedTeachers.forEach(t => mutedRecipientSet.add(t._id.toString()));
  }

  const ops = [];
  for (const entry of followerEntries) {
    if (mutedRecipientSet.has(entry.recipient.toString())) continue;
    ops.push({
      updateOne: {
        filter: { recipient: entry.recipient, test: test._id },
        update: {
          $setOnInsert: {
            recipient: entry.recipient,
            recipientModel: entry.recipientModel,
            teacher: creatorId,
            teacherModel: creatorModel,
            test: test._id,
            teacherName,
            teacherImage,
            testName: test.name || "New Test",
            testThumbnail: test.thumbnail || "",
            testLink,
            isRead: false,
            isHidden: false
          }
        },
        upsert: true
      }
    });
  }

  if (ops.length === 0) return { created: 0 };

  const result = await Notification.bulkWrite(ops, { ordered: false });
  return { created: result.upsertedCount || 0 };
}

module.exports = { notifyFollowersOnTestPublish };
