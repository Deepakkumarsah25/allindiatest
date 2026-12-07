const express = require("express");
const multer = require("multer");
const { PDFParse } = require("pdf-parse");

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB PDF limit
  fileFilter: (req, file, cb) => {
    const isPdf =
      file.mimetype === "application/pdf" ||
      (file.originalname && file.originalname.toLowerCase().endsWith(".pdf"));
    if (isPdf) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF files are allowed"), false);
    }
  },
});

function handleOptionalPdfUpload(req, res, next) {
  const contentType = req.headers["content-type"] || "";
  if (contentType.includes("multipart/form-data")) {
    upload.single("pdf")(req, res, (err) => {
      if (err) {
        return res.status(400).json({
          success: false,
          msg: err.message || "PDF upload failed",
        });
      }
      next();
    });
  } else {
    next();
  }
}

function normalizeQuestions(rawList, defaultMarks = 1) {
  if (!Array.isArray(rawList)) return [];

  const normalized = [];
  for (const item of rawList) {
    const qText = (item.q || item.text || item.question || "").toString().trim();
    if (!qText) continue;

    const rawType = (item.type || "MCQ").toString().toUpperCase();
    const isTF = rawType === "TF" || rawType === "TRUE/FALSE" || rawType === "TRUE_FALSE";
    const marks = Math.max(1, Math.min(100, parseInt(item.marks, 10) || defaultMarks || 1));

    if (isTF) {
      let correctVal = "True";
      if (typeof item.correctAnswer === "string") {
        correctVal = item.correctAnswer.trim().toLowerCase() === "false" ? "False" : "True";
      } else if (Array.isArray(item.options)) {
        const trueOpt = item.options.find(
          (o) => typeof o === "object" && (o.text || "").toLowerCase() === "true"
        );
        if (trueOpt && trueOpt.isCorrect === false) correctVal = "False";
      }

      normalized.push({
        q: qText,
        type: "TF",
        typeLabel: "True/False",
        marks,
        correctAnswer: correctVal,
        options: [
          { text: "True", isCorrect: correctVal === "True" },
          { text: "False", isCorrect: correctVal === "False" },
        ],
      });
    } else {
      let options = [];
      if (Array.isArray(item.options) && item.options.length >= 2) {
        options = item.options
          .map((opt) => {
            if (typeof opt === "string") {
              return { text: opt.trim(), isCorrect: false };
            }
            return {
              text: (opt.text || opt.label || "").toString().trim(),
              isCorrect: Boolean(opt.isCorrect),
            };
          })
          .filter((o) => o.text.length > 0);
      }

      if (options.length < 2) continue;

      let correctOpt = options.find((o) => o.isCorrect);
      if (!correctOpt && item.correctAnswer) {
        const target = item.correctAnswer.toString().trim().toLowerCase();
        correctOpt = options.find((o) => o.text.toLowerCase() === target);
        if (correctOpt) correctOpt.isCorrect = true;
      }
      if (!correctOpt) {
        options[0].isCorrect = true;
        correctOpt = options[0];
      } else {
        let found = false;
        options = options.map((o) => {
          if (o.isCorrect && !found) {
            found = true;
            return { ...o, isCorrect: true };
          }
          return { ...o, isCorrect: false };
        });
      }

      normalized.push({
        q: qText,
        type: "MCQ",
        typeLabel: "Multiple Choice",
        marks,
        correctAnswer: correctOpt.text,
        options,
      });
    }
  }

  return normalized;
}

function buildPrompt({ mode, topic, pdfText, count, questionType, difficulty, language, marks }) {
  const typeInstruction =
    questionType === "TF"
      ? 'Generate ONLY True/False questions (type: "TF").'
      : questionType === "MIXED"
      ? 'Generate a balanced mix of Multiple Choice (type: "MCQ" with 4 options) and True/False (type: "TF") questions.'
      : 'Generate ONLY Multiple Choice questions (type: "MCQ") with 4 distinct options each and exactly 1 correct option.';

  const langInstruction =
    language === "Hindi"
      ? "Write all questions and options in pure, natural Hindi (Devanagari script)."
      : language === "Bilingual"
      ? "Write questions in clear English with Hindi explanation/terms in parentheses where helpful."
      : "Write all questions and options in clear, accurate English.";

  const sourceBlock =
    mode === "pdf"
      ? `SOURCE PDF CONTENT:\n"""\n${pdfText.slice(0, 22000)}\n"""\n${
          topic ? `Focus especially on topic: "${topic}".\n` : ""
        }`
      : `TOPIC: "${topic}"\n`;

  const exampleSchema =
    questionType === "TF"
      ? `{
  "questions": [
    {
      "q": "Statement for True/False",
      "type": "TF",
      "marks": ${marks},
      "correctAnswer": "True",
      "options": [
        { "text": "True", "isCorrect": true },
        { "text": "False", "isCorrect": false }
      ]
    }
  ]
}`
      : `{
  "questions": [
    {
      "q": "Question text here",
      "type": "MCQ",
      "marks": ${marks},
      "correctAnswer": "Exact text of the correct option",
      "options": [
        { "text": "Option A text", "isCorrect": true },
        { "text": "Option B text", "isCorrect": false },
        { "text": "Option C text", "isCorrect": false },
        { "text": "Option D text", "isCorrect": false }
      ]
    }
  ]
}`;

  return `You are an expert exam question paper creator for Indian competitive & academic tests.
${sourceBlock}
Generate exactly ${count} ${difficulty}-level exam questions.
${typeInstruction}
${langInstruction}
Default marks per question: ${marks}.
Ensure every question is factually accurate, non-repetitive, and has clear, plausible distractors.

Return ONLY valid JSON (no markdown fences, no extra text) matching this exact schema:
${exampleSchema}`;
}

function extractJsonFromText(rawText) {
  const cleaned = (rawText || "")
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("AI returned invalid JSON format");
  }
}

async function callGroq({ apiKey, model, prompt }) {
  const candidates = model
    ? [model]
    : ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"];

  let lastError = null;
  for (const candidateModel of candidates) {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: candidateModel,
        temperature: 0.4,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "You are a precise exam question generator. Always respond with valid JSON only.",
          },
          { role: "user", content: prompt },
        ],
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      lastError = new Error(data?.error?.message || `Groq API error (${response.status})`);
      // Retry next available model if model doesn't exist or isn't accessible
      if (response.status === 404 || (data?.error?.message || "").includes("does not exist")) {
        continue;
      }
      throw lastError;
    }

    const text = data?.choices?.[0]?.message?.content;
    if (!text) {
      lastError = new Error("Empty response from Groq API");
      continue;
    }
    return extractJsonFromText(text);
  }

  throw lastError || new Error("Groq API failed");
}

router.post("/ai-generate-questions", handleOptionalPdfUpload, async (req, res) => {
  try {
    const groqApiKey = (process.env.GROQ_API_KEY || "").trim();
    if (!groqApiKey) {
      return res.status(500).json({
        success: false,
        msg: "GROQ_API_KEY .env file mein set nahi hai.",
      });
    }

    const topic = (req.body.topic || "").toString().trim();
    const count = Math.max(1, Math.min(30, parseInt(req.body.count, 10) || 5));
    const questionType = (req.body.questionType || "MCQ").toString().toUpperCase();
    const difficulty = (req.body.difficulty || "Medium").toString();
    const language = (req.body.language || "English").toString();
    const marks = Math.max(1, Math.min(100, parseInt(req.body.marks, 10) || 1));
    const hasPdf = Boolean(req.file && req.file.buffer);
    const mode = hasPdf ? "pdf" : "topic";

    if (mode === "topic" && !topic) {
      return res.status(400).json({
        success: false,
        msg: "Please enter a topic or upload a PDF file.",
      });
    }

    let pdfText = "";
    if (hasPdf) {
      const parser = new PDFParse({ data: req.file.buffer });
      try {
        const parsedPdf = await parser.getText();
        pdfText = (parsedPdf?.text || "").trim();
      } catch (pdfErr) {
        console.log("PDF Parse Warning:", pdfErr.message);
      } finally {
        if (typeof parser.destroy === "function") {
          await parser.destroy().catch(() => {});
        }
      }

      if (pdfText.length < 30) {
        return res.status(400).json({
          success: false,
          msg: "Is PDF se readable text extract nahi ho paya (ye scanned image PDF ho sakta hai). Text-based PDF upload karein.",
        });
      }
    }

    const prompt = buildPrompt({
      mode,
      topic,
      pdfText,
      count,
      questionType,
      difficulty,
      language,
      marks,
    });

    const aiData = await callGroq({
      apiKey: groqApiKey,
      model: process.env.GROQ_MODEL || "",
      prompt,
    });

    const rawQuestions = aiData.questions || aiData;
    const questions = normalizeQuestions(rawQuestions, marks);

    if (!questions.length) {
      return res.status(500).json({
        success: false,
        msg: "Groq AI se questions generate nahi ho paye. Kripya dobara try karein.",
      });
    }

    return res.json({
      success: true,
      provider: "groq",
      extractedChars: pdfText.length,
      questions,
    });
  } catch (err) {
    console.error("GROQ AI QUESTION GENERATION ERROR:", err);
    return res.status(500).json({
      success: false,
      msg: err.message || "Groq AI generation failed",
    });
  }
});

module.exports = router;
