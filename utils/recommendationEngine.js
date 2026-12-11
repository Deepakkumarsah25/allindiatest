const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const User = require("../models/user");
const Teacher = require("../models/Teacher");
const Organisation = require("../models/Organisation");
const SavedTest = require("../models/SavedTest");

const TOPIC_STOPWORDS = new Set([
  "test", "tests", "mock", "exam", "exams", "quiz", "paper", "papers",
  "series", "full", "mini", "practice", "set", "part", "general", "live",
  "public", "draft", "all", "india", "the", "and", "for", "with", "new"
]);

const EXAM_BUCKETS = {
  ssc: ["ssc", "cgl", "chsl", "mts", "cpo", "gd", "stenographer", "staff selection"],
  banking: ["bank", "banking", "ibps", "sbi", "rbi", "nabard", "insurance", "lic"],
  railway: ["railway", "rrb", "ntpc", "group d", "alp", "loco pilot", "rpf"],
  upsc: ["upsc", "ias", "ips", "ifs", "civil service", "cse", "nda", "cds", "capf", "epfo"],
  neet: ["neet", "mbbs", "aiims", "medical", "biology", "botany", "zoology"],
  jee: ["jee", "iit", "nit", "engineering", "btech", "physics", "chemistry", "calculus"],
  state: ["state", "pcs", "bpsc", "uppsc", "mppsc", "rpsc", "ras", "ukpsc", "hpsc", "ppsc", "wbcs", "jpsc", "cgpsc", "patwari", "lekhpal"],
  police: ["police", "defence", "defense", "army", "navy", "airforce", "agniveer", "constable", "daroga", "sub inspector", "bsf", "crpf"],
  teaching: ["teach", "teaching", "ctet", "tet", "uptet", "stet", "htet", "reet", "kvs", "nvs", "dsssb", "bed", "pedagogy"],
  computer: ["computer", "python", "java", "javascript", "html", "css", "sql", "coding", "programming", "react", "node", "ccc", "dca", "adca", "excel", "tally", "software", "web"],
  class10: ["class 10", "10th", "matric", "high school", "cbse 10", "bseb 10", "ncert 10"],
  class12: ["class 12", "12th", "inter", "intermediate", "cbse 12", "bseb 12", "ncert 12"],
  entrance: ["entrance", "cuet", "clat", "cat", "mat", "gate", "jam", "polytechnic", "iti", "navodaya", "sainik"]
};

function resolveActiveUserId(req) {
  if (req?.session?.userId) return req.session.userId.toString();
  const token = req?.cookies?.token;
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || "secret123");
      if (decoded?.userId) return decoded.userId.toString();
    } catch (_) {}
  }
  return null;
}

function extractTopicTokens(text) {
  const cleaned = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f\s]+/g, " ");
  const raw = cleaned.split(/\s+/).filter(Boolean);
  const tokens = [];
  for (const w of raw) {
    if (w.length < 2) continue;
    if (TOPIC_STOPWORDS.has(w)) continue;
    tokens.push(w);
  }
  return Array.from(new Set(tokens));
}

function detectExamBuckets(text) {
  const lower = String(text || "").toLowerCase();
  const hits = [];
  for (const [bucket, terms] of Object.entries(EXAM_BUCKETS)) {
    const matched = terms.some((term) => {
      if (term.length <= 3 && /^[a-z0-9]+$/i.test(term)) {
        return new RegExp(`\\b${term}\\b`, "i").test(lower);
      }
      return lower.includes(term);
    });
    if (matched) hits.push(bucket);
  }
  return hits;
}

function addWeight(map, key, weight) {
  if (!key || !weight) return;
  const k = String(key).trim().toLowerCase();
  if (!k) return;
  map[k] = (map[k] || 0) + weight;
}

function addTestSignalToProfile(profile, testObj, weight, markViewed = false) {
  if (!testObj) return;
  const tid = testObj._id ? testObj._id.toString() : "";
  if (markViewed && tid) profile.viewedTestIds.add(tid);

  const sub = String(testObj.subject || "").trim().toLowerCase();
  if (sub && sub !== "general") {
    addWeight(profile.subjectScores, sub, weight);
  }

  const combinedText = `${testObj.name || ""} ${testObj.subject || ""} ${testObj.description || ""}`;
  for (const tok of extractTopicTokens(combinedText)) {
    addWeight(profile.keywordScores, tok, weight);
  }
  for (const bucket of detectExamBuckets(combinedText)) {
    addWeight(profile.categoryScores, bucket, weight);
  }

  const creatorId = testObj.createdBy?._id
    ? testObj.createdBy._id.toString()
    : (testObj.createdBy ? testObj.createdBy.toString() : "");
  if (creatorId) {
    addWeight(profile.teacherScores, creatorId, weight);
  }
}

function recordSessionAffinity(req, signal) {
  if (!req || !req.session || !signal) return;
  if (!Array.isArray(req.session.recentAffinity)) {
    req.session.recentAffinity = [];
  }
  req.session.recentAffinity.unshift({
    testId: signal.testId ? String(signal.testId) : "",
    name: String(signal.name || "").slice(0, 120),
    subject: String(signal.subject || "").slice(0, 80),
    description: String(signal.description || "").slice(0, 200),
    teacherId: signal.teacherId ? String(signal.teacherId) : "",
    ts: Date.now()
  });
  req.session.recentAffinity = req.session.recentAffinity.slice(0, 25);
}

async function buildUserInterestProfile(req, candidateTests = []) {
  const profile = {
    hasSignals: false,
    subjectScores: {},
    keywordScores: {},
    categoryScores: {},
    teacherScores: {},
    viewedTestIds: new Set()
  };

  const userId = resolveActiveUserId(req);
  let accountDoc = null;

  if (userId && mongoose.Types.ObjectId.isValid(userId)) {
    accountDoc =
      (await User.findById(userId)
        .populate({ path: "viewHistory.test", select: "_id name subject description createdBy" })
        .lean()) ||
      (await Teacher.findById(userId)
        .populate({ path: "viewHistory.test", select: "_id name subject description createdBy" })
        .lean()) ||
      (await Organisation.findById(userId).lean());
  }

  // 1. Most recent viewHistory (strongest recency decay so current test type tops the feed)
  if (accountDoc && Array.isArray(accountDoc.viewHistory) && accountDoc.viewHistory.length > 0) {
    const sortedViews = [...accountDoc.viewHistory]
      .filter((item) => item && item.test)
      .sort((a, b) => new Date(b.viewedAt || 0) - new Date(a.viewedAt || 0))
      .slice(0, 40);

    sortedViews.forEach((item, idx) => {
      const recencyWeight = 1.2 + 2.8 / (1 + idx * 0.3);
      addTestSignalToProfile(profile, item.test, recencyWeight, true);
      profile.hasSignals = true;
    });
  }

  // 2. Completed User.testHistory subjects
  if (accountDoc && Array.isArray(accountDoc.testHistory) && accountDoc.testHistory.length > 0) {
    const recentTests = [...accountDoc.testHistory].slice(-25).reverse();
    recentTests.forEach((entry, idx) => {
      const sub = String(entry?.subject || "").trim().toLowerCase();
      if (!sub || sub === "general") return;
      const w = 1.4 + 2.0 / (1 + idx * 0.35);
      addWeight(profile.subjectScores, sub, w);
      for (const tok of extractTopicTokens(sub)) addWeight(profile.keywordScores, tok, w);
      for (const b of detectExamBuckets(sub)) addWeight(profile.categoryScores, b, w);
      profile.hasSignals = true;
    });
  }

  // 3. Followed teachers
  if (accountDoc && Array.isArray(accountDoc.following) && accountDoc.following.length > 0) {
    accountDoc.following.forEach((f) => {
      const fid = f?.user ? f.user.toString() : "";
      if (fid) {
        addWeight(profile.teacherScores, fid, 3.0);
        profile.hasSignals = true;
      }
    });
  }

  // 4. Saved tests in Library & Liked tests
  if (userId && mongoose.Types.ObjectId.isValid(userId)) {
    const savedRows = await SavedTest.find({ userId })
      .sort({ createdAt: -1 })
      .limit(20)
      .populate({ path: "testId", select: "_id name subject description createdBy" })
      .lean();

    savedRows.forEach((row, idx) => {
      if (row && row.testId) {
        addTestSignalToProfile(profile, row.testId, 2.2 / (1 + idx * 0.15), false);
        profile.hasSignals = true;
      }
    });

    candidateTests.forEach((t) => {
      if (Array.isArray(t.likedBy) && t.likedBy.some((id) => id && id.toString() === userId)) {
        addTestSignalToProfile(profile, t, 2.0, false);
        profile.hasSignals = true;
      }
    });
  }

  // 5. Real-time session activity (works immediately after opening a test or answering Shorts MCQ)
  const sessionEvents = Array.isArray(req?.session?.recentAffinity) ? req.session.recentAffinity : [];
  sessionEvents.slice(0, 20).forEach((ev, idx) => {
    const w = 1.6 + 2.6 / (1 + idx * 0.35);
    addTestSignalToProfile(
      profile,
      {
        _id: ev.testId || undefined,
        name: ev.name || "",
        subject: ev.subject || "",
        description: ev.description || "",
        createdBy: ev.teacherId || undefined
      },
      w,
      false
    );
    profile.hasSignals = true;
  });

  return profile;
}

function scoreTestForProfile(test, profile) {
  if (!test) return 0;

  let score = 0;
  const testId = test._id ? test._id.toString() : "";
  const combinedText = `${test.name || ""} ${test.subject || ""} ${test.description || ""}`;
  const sub = String(test.subject || "").trim().toLowerCase();
  const creatorId = test.createdBy?._id
    ? test.createdBy._id.toString()
    : (test.createdBy ? test.createdBy.toString() : "");

  if (profile && profile.hasSignals) {
    let relevance = 0;

    // Exam category bucket match (e.g. SSC, Python/Computer, Banking)
    for (const bucket of detectExamBuckets(combinedText)) {
      relevance += (profile.categoryScores[bucket] || 0) * 65;
    }

    // Subject match
    if (sub && sub !== "general") {
      for (const [prefSub, w] of Object.entries(profile.subjectScores)) {
        if (sub === prefSub || sub.includes(prefSub) || prefSub.includes(sub)) {
          relevance += w * 70;
        }
      }
    }

    // Topic/title keyword match (so taking "Python" boosts all "Python" / coding tests)
    const testTokens = extractTopicTokens(combinedText);
    let matchedTokenHits = 0;
    for (const tok of testTokens) {
      if (profile.keywordScores[tok]) {
        relevance += profile.keywordScores[tok] * 80;
        matchedTokenHits++;
      } else {
        for (const [prefTok, w] of Object.entries(profile.keywordScores)) {
          if (prefTok.length >= 3 && (tok.includes(prefTok) || prefTok.includes(tok))) {
            relevance += w * 40;
            matchedTokenHits++;
            break;
          }
        }
      }
    }

    // Creator / followed teacher affinity
    if (creatorId && profile.teacherScores[creatorId]) {
      relevance += profile.teacherScores[creatorId] * 35;
    }

    score += relevance;

    // Slight novelty boost for unseen tests that match the user's interest
    // so fresh related tests sit above already-viewed ones of the same topic
    if (relevance > 0 && testId && !profile.viewedTestIds.has(testId)) {
      score += 45;
    }
  }

  // Quality & freshness tie-breakers (always applies, especially for cold-start guests)
  const ageHours = test.createdAt
    ? Math.max(0, (Date.now() - new Date(test.createdAt).getTime()) / 3600000)
    : 720;
  const freshness = Math.max(0, 40 - ageHours * 0.25);
  const engagement = Math.min(35, (Number(test.views) || 0) * 0.02 + (Number(test.likes) || 0) * 3);

  return score + freshness + engagement;
}

function rankTestsForUser(tests, profile) {
  if (!Array.isArray(tests) || tests.length === 0) return [];
  return [...tests]
    .map((t) => ({ test: t, _recScore: scoreTestForProfile(t, profile) }))
    .sort((a, b) => b._recScore - a._recScore)
    .map((x) => x.test);
}

function buildRecommendedShortsQuestions(rankedTests, maxQuestions = 80) {
  const queues = [];

  for (const test of rankedTests) {
    const qs = Array.isArray(test.questions) ? test.questions : [];
    if (qs.length === 0) continue;

    const creatorName =
      (test.createdBy?.channelName && test.createdBy.channelName.trim()) ||
      test.createdBy?.name ||
      "Educator";
    const creatorImage = test.createdBy?.profileImage || "";

    const items = qs.map((q) => ({
      text: q.text,
      options: q.options || [],
      testId: test._id,
      testName: test.name || "Practice Test",
      subject: test.subject || "General",
      teacher: {
        _id: test.createdBy?._id || null,
        name: creatorName,
        profileImage: creatorImage
      }
    }));
    queues.push(items);
  }

  // Interleave in small bursts (2 Qs per test across top recommended tests first)
  // so slides #1..#6 come immediately from the top related tests with smooth variety
  const output = [];
  const cursors = new Array(queues.length).fill(0);
  const burstSize = 2;

  let added = true;
  while (added && output.length < maxQuestions) {
    added = false;
    for (let i = 0; i < queues.length && output.length < maxQuestions; i++) {
      const qList = queues[i];
      let taken = 0;
      while (cursors[i] < qList.length && taken < burstSize && output.length < maxQuestions) {
        output.push(qList[cursors[i]++]);
        taken++;
        added = true;
      }
    }
  }

  return output;
}

module.exports = {
  resolveActiveUserId,
  extractTopicTokens,
  detectExamBuckets,
  recordSessionAffinity,
  buildUserInterestProfile,
  scoreTestForProfile,
  rankTestsForUser,
  buildRecommendedShortsQuestions
};
