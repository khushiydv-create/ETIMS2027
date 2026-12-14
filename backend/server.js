require("dotenv").config();
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const { Pool } = require("pg");
const nodemailer = require("nodemailer");
const { GoogleGenAI } = require("@google/genai");

const app = express();
const PORT = process.env.PORT || 5000;

// --- CORS & STATIC MIDDLEWARE ---
const allowedOrigins = String(process.env.FRONTEND_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    }
  })
);
app.use(express.json());

// Never expose backend source, .env, or local files over HTTP
app.use("/backend", (req, res) => {
  return res.status(403).json({ ok: false, error: "Forbidden" });
});

if (process.env.SERVE_STATIC !== "false") {
  app.use(express.static(path.join(__dirname, ".."), { dotfiles: "deny" }));
}

function isValidAdminKey(req) {
  const configuredKey = String(process.env.ADMIN_SECRET_KEY || "").trim();
  if (!configuredKey) return false;
  const providedKey = String(req.headers["x-admin-key"] || req.body?.adminKey || "").trim();
  return providedKey.length > 0 && providedKey === configuredKey;
}

// --- 1. DATABASE SETUP (Neon PostgreSQL) ---
const DATABASE_URL = String(process.env.DATABASE_URL || "").trim();
if (!DATABASE_URL) {
  console.error("FATAL: DATABASE_URL is missing. Set your Neon PostgreSQL connection string in .env.");
  process.exit(1);
}

const isLocalPg = /localhost|127\.0\.0\.1/i.test(DATABASE_URL);
const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: isLocalPg ? false : { rejectUnauthorized: false }
});

async function initDatabase() {
  await pool.query(`
    CREATE SEQUENCE IF NOT EXISTS submission_code_seq START 1;

    CREATE TABLE IF NOT EXISTS submissions (
      id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      submission_code TEXT UNIQUE NOT NULL,
      author_name TEXT NOT NULL,
      author_email TEXT NOT NULL,
      author_category TEXT NOT NULL,
      co_authors TEXT,
      track TEXT NOT NULL,
      submission_type TEXT NOT NULL,
      paper_title TEXT NOT NULL,
      abstract TEXT NOT NULL,
      word_count INTEGER NOT NULL,
      file_original_name TEXT NOT NULL,
      file_mime_type TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS submission_files (
      submission_code TEXT PRIMARY KEY REFERENCES submissions(submission_code) ON DELETE CASCADE,
      file_original_name TEXT NOT NULL,
      file_mime_type TEXT NOT NULL,
      file_data BYTEA NOT NULL
    );

    CREATE TABLE IF NOT EXISTS registrations (
      id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      temp_ref_code TEXT UNIQUE NOT NULL,
      registration_code TEXT UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      institution TEXT NOT NULL,
      department TEXT NOT NULL,
      designation TEXT NOT NULL,
      category_id TEXT NOT NULL,
      category_label TEXT NOT NULL,
      fee_tier TEXT NOT NULL,
      amount_inr INTEGER NOT NULL,
      has_submitted_paper TEXT NOT NULL,
      submission_code TEXT REFERENCES submissions(submission_code) ON DELETE SET NULL,
      paper_title TEXT,
      payment_method TEXT NOT NULL,
      payment_ref TEXT NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'AWAITING_PAYMENT_VERIFICATION',
      rejection_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS committee_queries (
      id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      ticket_code TEXT UNIQUE NOT NULL,
      sender_name TEXT NOT NULL,
      sender_email TEXT NOT NULL,
      target_team TEXT NOT NULL,
      question TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      admin_reply TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS chat_logs (
      id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_message TEXT NOT NULL,
      bot_reply TEXT NOT NULL,
      needs_committee BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Keep submission_code_seq ahead of any existing rows
  await pool.query(`
    SELECT setval(
      'submission_code_seq',
      GREATEST(COALESCE((SELECT MAX(id) FROM submissions), 0), 1),
      COALESCE((SELECT MAX(id) FROM submissions), 0) > 0
    );
  `);
}

// --- GEMINI AI CHATBOT SETUP ---
const geminiClient = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

async function logChatTurn(userMessage, botReply, needsCommittee) {
  try {
    await pool.query(
      "INSERT INTO chat_logs (user_message, bot_reply, needs_committee) VALUES ($1, $2, $3)",
      [userMessage, botReply, Boolean(needsCommittee)]
    );
  } catch (err) {
    console.error("Chat log error:", err.message);
  }
}

const ETIMS_CHATBOT_PROMPT = `
You are the official AI Assistant for ETIMS 2027 (Emerging Technology, Innovation and Multidisciplinary Studies) at Netaji Subhas Institute of Technology (NSIT), Bihta, Patna, Bihar.
Key facts:
- Dates: July 23–24, 2027 (in-person at NSIT Campus, Bihta, Patna).
- Deadlines: Early Bird till 20 June 2027; Final Registration till 10 July 2027.
- Registration fees (Early Bird / Regular): Faculty ₹2,500 / ₹3,000; Industry ₹3,500 / ₹4,000; Research Scholars/PG ₹1,500 / ₹2,000; UG Students ₹800 / ₹1,000; Attendee ₹500 / ₹500.
- Tracks: 1. Computer Science & AI, 2. Civil Engineering & Infrastructure, 3. Electrical Engineering, 4. Mechanical & Manufacturing, 5. Electronics & Communication, 6. Applied Science, 7. Management, 8. Humanities & Library Science.
- Paper guidelines: ~250–300 words abstract, .pdf or .docx up to 15 MB, at least one author must register and present in person.
- Payment & verification: Pay via UPI QR / Paytm / UPI ID / Card, submit the 12-digit UTR to get a PAY-REF tracking ID. Status stays NOT REGISTERED YET until organizers verify the UTR and issue an ETIMS27-REG ID.

Rules:
- Answer clearly and concisely in 2–4 sentences.
- If a user asks for something you cannot verify (custom fee waivers, special accommodation, unpublished schedule changes, or personal account issues), explain that briefly and put NEEDS_COMMITTEE=true at the very end.
`;

// --- 2. ALLOWED CATEGORIES, TRACKS & SUBMISSION TYPES ---
const ALLOWED_CATEGORIES = [
  "UG Student",
  "Research Scholar / PG Student",
  "Faculty / Academician",
  "Industry Professional",
  "Student Attendee / Co-Author"
];

const ALLOWED_SUBMISSION_TYPES = [
  "Full Paper (Oral Presentation)",
  "Poster Presentation",
  "Extended Abstract / Short Paper"
];

const ALLOWED_TRACKS = [
  "Track 1: Computer Science & Artificial Intelligence",
  "Track 2: Civil Engineering & Infrastructure",
  "Track 3: Electrical Engineering",
  "Track 4: Mechanical and Manufacturing Engineering",
  "Track 5: Electronics and Communication Engineering",
  "Track 6: Applied Science",
  "Track 7: Management",
  "Track 8: Humanities and Library Science"
];

// --- 3. FILE UPLOAD SETUP (Memory Storage -> Neon BYTEA, .pdf & .docx ONLY, MAX 15 MB) ---
const ALLOWED_EXTS = new Set([".pdf", ".docx"]);
const ALLOWED_MIMES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTS.has(ext) || !ALLOWED_MIMES.has(file.mimetype)) {
      return cb(new Error("Only .pdf and .docx files are allowed."));
    }
    cb(null, true);
  }
});

// --- 4. EMAIL SENDER SETUP (HTTPS APIs for Render Free + SMTP fallback) ---
function createMailTransporter() {
  const user = (process.env.SMTP_USER || "").trim();
  const pass = (process.env.SMTP_PASS || "").trim();

  if (!user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host: (process.env.SMTP_HOST || "smtp.gmail.com").trim(),
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user, pass }
  });
}

function getActiveEmailMode() {
  if ((process.env.BREVO_API_KEY || "").trim()) return "brevo";
  if ((process.env.RESEND_API_KEY || "").trim()) return "resend";
  if ((process.env.MAIL_WEBHOOK_URL || "").trim()) return "webhook";
  if ((process.env.SMTP_USER || "").trim() && (process.env.SMTP_PASS || "").trim()) return "smtp";
  return "preview-log";
}

async function sendPortalEmail({ to, subject, text, replyTo }) {
  const fromEmail = (process.env.FROM_EMAIL || process.env.SMTP_USER || "").trim();
  const fromName = (process.env.FROM_NAME || "ETIMS 2027 Portal").trim();
  const brevoKey = (process.env.BREVO_API_KEY || "").trim();
  const resendKey = (process.env.RESEND_API_KEY || "").trim();
  const webhookUrl = (process.env.MAIL_WEBHOOK_URL || "").trim();

  if (brevoKey) {
    const payload = {
      sender: { name: fromName, email: fromEmail },
      to: [{ email: to }],
      subject,
      textContent: text
    };
    if (replyTo) payload.replyTo = { email: replyTo };

    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "accept": "application/json",
        "content-type": "application/json",
        "api-key": brevoKey
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Brevo API ${res.status}: ${errBody}`);
    }
    return { sent: true, mode: "brevo" };
  }

  if (resendKey) {
    const payload = {
      from: `${fromName} <${fromEmail}>`,
      to: [to],
      subject,
      text
    };
    if (replyTo) payload.reply_to = replyTo;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "authorization": `Bearer ${resendKey}`
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Resend API ${res.status}: ${errBody}`);
    }
    return { sent: true, mode: "resend" };
  }

  if (webhookUrl) {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        secret: (process.env.MAIL_WEBHOOK_SECRET || "").trim(),
        to,
        subject,
        text,
        replyTo: replyTo || "",
        fromName
      }),
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Mail webhook ${res.status}: ${errBody}`);
    }
    return { sent: true, mode: "webhook" };
  }

  const transporter = createMailTransporter();
  if (!transporter) {
    console.log("Email transport not configured — preview only:", { to, subject });
    return { sent: false, mode: "preview-log", error: "No email provider configured." };
  }

  await transporter.sendMail({
    from: `"${fromName}" <${fromEmail}>`,
    to,
    ...(replyTo ? { replyTo } : {}),
    subject,
    text
  });
  return { sent: true, mode: "smtp" };
}

async function sendConfirmationEmail(record) {
  const result = await sendPortalEmail({
    to: record.author_email,
    subject: `ETIMS 2027 Submission Confirmation — ${record.submission_code}`,
    text: [
      `Dear ${record.author_name},`,
      ``,
      `Your submission for ETIMS 2027 has been received and saved.`,
      ``,
      `Submission ID   : ${record.submission_code}`,
      `Paper Title     : ${record.paper_title}`,
      `Track           : ${record.track}`,
      `Submission Type : ${record.submission_type}`,
      `Author Category : ${record.author_category}`,
      `Co-Authors      : ${record.co_authors || "None"}`,
      `Abstract Words  : ${record.word_count} words`,
      `Uploaded File   : ${record.file_original_name}`,
      `Submitted (UTC) : ${record.created_at}`
    ].join("\n")
  });
  if (result.sent) console.log("Confirmation email sent to:", record.author_email);
  return result;
}

// --- HEALTH CHECK ROUTE (for Render & keep-alive pings) ---
app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    return res.json({
      ok: true,
      status: "healthy",
      database: "postgresql",
      emailMode: getActiveEmailMode(),
      geminiEnabled: Boolean(geminiClient)
    });
  } catch (err) {
    return res.status(503).json({ ok: false, status: "unhealthy", error: err.message });
  }
});

// --- 5. SUBMISSION ROUTE ---
app.post("/api/submissions", (req, res) => {
  upload.single("paperFile")(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || "File upload failed." });
    }

    const client = await pool.connect();
    let inTransaction = false;

    try {
      const {
        authorName,
        authorEmail,
        authorCategory,
        coAuthors,
        track,
        submissionType,
        paperTitle,
        abstract
      } = req.body;

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!authorName || !authorName.trim()) {
        return res.status(400).json({ error: "Author name is required." });
      }
      if (!authorEmail || !emailRegex.test(authorEmail.trim())) {
        return res.status(400).json({ error: "Please enter a valid email address." });
      }
      if (!ALLOWED_CATEGORIES.includes(authorCategory)) {
        return res.status(400).json({ error: "Please select a valid author category." });
      }
      if (!ALLOWED_TRACKS.includes(track)) {
        return res.status(400).json({ error: "Please select a valid conference track." });
      }
      if (!ALLOWED_SUBMISSION_TYPES.includes(submissionType)) {
        return res.status(400).json({ error: "Please select a valid submission type." });
      }
      if (!paperTitle || paperTitle.trim().length < 5) {
        return res.status(400).json({ error: "Paper title must be at least 5 characters." });
      }
      if (!abstract || !abstract.trim()) {
        return res.status(400).json({ error: "Abstract is required." });
      }

      const wordCount = abstract.trim().split(/\s+/).filter(Boolean).length;
      if (wordCount < 150 || wordCount > 350) {
        return res.status(400).json({
          error: `Abstract word count is ${wordCount}. Please keep it around 250–300 words (allowed range: 150–350 words).`
        });
      }

      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ error: "Please attach a .pdf or .docx paper file." });
      }

      const formattedCoAuthors = (coAuthors || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .join(", ");

      await client.query("BEGIN");
      inTransaction = true;

      const seqRes = await client.query("SELECT nextval('submission_code_seq') AS seq");
      const submissionCode = `ETIMS27-${String(seqRes.rows[0].seq).padStart(4, "0")}`;
      const createdAt = new Date().toISOString();

      const insertSub = await client.query(
        `
        INSERT INTO submissions (
          submission_code, author_name, author_email, author_category, co_authors,
          track, submission_type, paper_title, abstract, word_count,
          file_original_name, file_mime_type, file_size_bytes, created_at
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10,
          $11, $12, $13, $14
        )
        RETURNING *
        `,
        [
          submissionCode,
          authorName.trim(),
          authorEmail.trim().toLowerCase(),
          authorCategory,
          formattedCoAuthors,
          track,
          submissionType,
          paperTitle.trim(),
          abstract.trim(),
          wordCount,
          req.file.originalname,
          req.file.mimetype,
          req.file.size,
          createdAt
        ]
      );

      await client.query(
        `
        INSERT INTO submission_files (submission_code, file_original_name, file_mime_type, file_data)
        VALUES ($1, $2, $3, $4)
        `,
        [submissionCode, req.file.originalname, req.file.mimetype, req.file.buffer]
      );

      await client.query("COMMIT");
      inTransaction = false;

      const record = insertSub.rows[0];
      let emailResult = { sent: false, mode: "skipped" };
      try {
        emailResult = await sendConfirmationEmail(record);
      } catch (mailErr) {
        console.error("Email send error:", mailErr.message);
      }

      return res.status(201).json({
        message: "Submission stored successfully in database!",
        submissionCode: record.submission_code,
        wordCount: record.word_count,
        emailStatus: emailResult
      });
    } catch (dbErr) {
      if (inTransaction) {
        await client.query("ROLLBACK").catch(() => {});
      }
      console.error("Database/server error:", dbErr);
      return res.status(500).json({ error: "Failed to save submission on server." });
    } finally {
      client.release();
    }
  });
});

// ============================================================================
// ETIMS 2027 — REGISTRATION & PAYMENT MODULE (LINKED TO SUBMISSIONS TABLE)
// ============================================================================

const REGISTRATION_CATEGORIES = {
  // TODO: REMOVE AFTER TESTING
  TEST_1RS: {
    id: "TEST_1RS",
    label: "Test Payment Category (₹1)",
    early: 1,
    regular: 1
  },
  FACULTY: {
    id: "FACULTY",
    label: "Faculty / Academicians",
    early: 2500,
    regular: 3000
  },
  INDUSTRY: {
    id: "INDUSTRY",
    label: "Industry Professionals",
    early: 3500,
    regular: 4000
  },
  SCHOLAR_PG: {
    id: "SCHOLAR_PG",
    label: "Research Scholars / PG",
    early: 1500,
    regular: 2000
  },
  UG_STUDENT: {
    id: "UG_STUDENT",
    label: "UG Students",
    early: 800,
    regular: 1000
  },
  ATTENDEE: {
    id: "ATTENDEE",
    label: "Non-presenting Co-author / Attendee",
    early: 500,
    regular: 500
  }
};

function getRegistrationWindow() {
  const earlyDeadline = new Date(
    (process.env.EARLY_BIRD_DEADLINE || "2027-06-20T23:59:59+05:30").trim()
  ).getTime();
  const finalDeadline = new Date(
    (process.env.FINAL_REGISTRATION_DEADLINE || "2027-07-10T23:59:59+05:30").trim()
  ).getTime();

  const now = Date.now();
  if (now > finalDeadline) {
    return { isOpen: false, tier: "closed" };
  }
  return {
    isOpen: true,
    tier: now <= earlyDeadline ? "early" : "regular"
  };
}

function generateTempRefCode() {
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `PAY-REF-${rand}`;
}

function generateOfficialRegistrationCode() {
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `ETIMS27-REG-${rand}`;
}

async function sendPaymentSubmittedEmail(record) {
  return sendPortalEmail({
    to: record.email,
    subject: `ETIMS 2027 Payment Under Verification — ${record.temp_ref_code}`,
    text: [
      `Dear ${record.full_name},`,
      ``,
      `We have received your registration application and payment reference (UTR: ${record.payment_ref}) for INR ${record.amount_inr}.`,
      ``,
      `IMPORTANT: You are NOT registered yet. Your official Registration ID will be issued only after your payment is verified in our bank account.`,
      ``,
      `Temporary Tracking ID : ${record.temp_ref_code}`,
      `Category              : ${record.category_label} (${record.category_id})`,
      `Fee Tier              : ${record.fee_tier.toUpperCase()}`,
      `Amount Claimed        : INR ${record.amount_inr}`,
      `Submitted UTR / Ref   : ${record.payment_ref}`,
      `Current Status        : AWAITING PAYMENT VERIFICATION (Not Registered Yet)`,
      ``,
      `Track your status anytime on the ETIMS 2027 Registration Portal using ${record.temp_ref_code}.`
    ].join("\n")
  });
}

async function sendRegistrationConfirmedEmail(record) {
  return sendPortalEmail({
    to: record.email,
    subject: `Registration Confirmed! Official ID: ${record.registration_code} — ETIMS 2027`,
    text: [
      `Dear ${record.full_name},`,
      ``,
      `Your payment of INR ${record.amount_inr} (UTR: ${record.payment_ref}) has been verified! You are now officially registered for ETIMS 2027.`,
      ``,
      `OFFICIAL REGISTRATION ID : ${record.registration_code}`,
      `Category                 : ${record.category_label} (${record.category_id})`,
      `Amount Paid              : INR ${record.amount_inr}`,
      `Status                   : REGISTERED & VERIFIED`,
      record.has_submitted_paper === "YES"
        ? `Linked Paper ID          : ${record.submission_code}\nPaper Title              : ${record.paper_title}`
        : `Participant Type         : Attendee / Non-presenting Participant`,
      ``,
      `Conference Dates: July 23–24, 2027 | Venue: NSIT, Bihta, Patna`
    ].join("\n")
  });
}

async function sendPaymentRejectedEmail(record) {
  return sendPortalEmail({
    to: record.email,
    subject: `Registration Not Completed — Payment Not Received (${record.temp_ref_code})`,
    text: [
      `Dear ${record.full_name},`,
      ``,
      `You are NOT registered for ETIMS 2027 because no valid payment of INR ${record.amount_inr} was received against your submitted UTR/Reference (${record.payment_ref}).`,
      ``,
      `Reason : ${record.rejection_reason || "Payment not received in conference bank account / invalid UTR."}`,
      ``,
      `Please complete your payment and submit a valid 12-digit UTR number on the ETIMS 2027 Registration Portal to receive your Registration ID.`
    ].join("\n")
  });
}

app.get("/api/registration-config", (req, res) => {
  const regWindow = getRegistrationWindow();
  const upiId = (process.env.CONFERENCE_UPI_ID || "khushiydv43@oksbi").trim();
  const upiName = (process.env.CONFERENCE_UPI_NAME || "ETIMS 2027 NSIT").trim();

  const categories = Object.values(REGISTRATION_CATEGORIES).map((cat) => ({
    ...cat,
    activeAmount: regWindow.isOpen ? cat[regWindow.tier] : cat.regular
  }));

  res.json({
    ok: true,
    isOpen: regWindow.isOpen,
    activeTier: regWindow.tier,
    earlyDeadline: "20 June 2027",
    finalDeadline: "10 July 2027",
    upiId,
    upiName,
    categories
  });
});

app.get("/api/submissions/lookup/:code", async (req, res) => {
  try {
    const code = String(req.params.code || "").trim().toUpperCase();
    if (!code) {
      return res.status(400).json({ ok: false, error: "Please enter a Paper ID." });
    }

    const result = await pool.query(
      "SELECT submission_code, paper_title, author_name, track FROM submissions WHERE UPPER(submission_code) = $1",
      [code]
    );
    const paper = result.rows[0];

    if (!paper) {
      return res.status(404).json({
        ok: false,
        error: "Paper ID not found in ETIMS 2027 submissions. Check the ID sent to your email."
      });
    }

    return res.json({ ok: true, paper });
  } catch (err) {
    console.error("Submission lookup error:", err);
    return res.status(500).json({ ok: false, error: "Failed to verify Paper ID." });
  }
});

app.get("/api/admin/overview", async (req, res) => {
  if (!isValidAdminKey(req)) {
    return res.status(401).json({ ok: false, error: "Invalid or missing organizer password." });
  }

  try {
    const [regRes, subRes] = await Promise.all([
      pool.query("SELECT * FROM registrations ORDER BY id DESC"),
      pool.query("SELECT * FROM submissions ORDER BY id DESC")
    ]);

    return res.json({
      ok: true,
      registrations: regRes.rows,
      submissions: subRes.rows
    });
  } catch (err) {
    console.error("Admin overview error:", err);
    return res.status(500).json({ ok: false, error: "Failed to fetch database overview." });
  }
});

app.post("/api/registrations", async (req, res) => {
  try {
    const regWindow = getRegistrationWindow();
    if (!regWindow.isOpen) {
      return res.status(403).json({
        ok: false,
        error: "Online registration for ETIMS 2027 closed on 10 July 2027."
      });
    }

    const fullName = String(req.body.fullName || "").trim();
    const email = String(req.body.email || "").trim();
    const phone = String(req.body.phone || "").trim();
    const institution = String(req.body.institution || "").trim();
    const department = String(req.body.department || "").trim();
    const designation = String(req.body.designation || "").trim();
    const categoryId = String(req.body.categoryId || "").trim().toUpperCase();
    const hasSubmittedPaper = String(req.body.hasSubmittedPaper || "").trim().toUpperCase();
    const submissionCode = String(req.body.submissionCode || "").trim().toUpperCase();
    const paperTitle = String(req.body.paperTitle || "").trim();
    const paymentMethod = String(req.body.paymentMethod || "").trim();
    const paymentRef = String(req.body.paymentRef || "").trim();

    if (!fullName || !email || !phone || !institution || !department || !designation) {
      return res.status(400).json({
        ok: false,
        error: "Name, email, phone, institute/organization, department, and designation are required."
      });
    }

    const category = REGISTRATION_CATEGORIES[categoryId];
    if (!category) {
      return res.status(400).json({ ok: false, error: "Please select a valid registration category." });
    }

    if (hasSubmittedPaper !== "YES" && hasSubmittedPaper !== "NO") {
      return res.status(400).json({ ok: false, error: "Please select Yes or No for paper submission." });
    }

    if (!paymentMethod || !paymentRef) {
      return res.status(400).json({
        ok: false,
        error: "Please choose a payment method and enter your UTR / transaction reference."
      });
    }

    const duplicateUtr = await pool.query(
      "SELECT temp_ref_code FROM registrations WHERE UPPER(payment_ref) = $1 AND payment_status != 'REJECTED_UNPAID'",
      [paymentRef.toUpperCase()]
    );

    if (duplicateUtr.rows.length > 0) {
      return res.status(409).json({
        ok: false,
        error: "This UTR / Transaction Reference has already been submitted."
      });
    }

    let linkedPaperCode = null;
    let verifiedPaperTitle = null;

    if (hasSubmittedPaper === "YES") {
      if (!submissionCode || !paperTitle) {
        return res.status(400).json({
          ok: false,
          error: "Paper ID and Paper Title are required when you select Yes."
        });
      }

      const existingPaperRes = await pool.query(
        "SELECT submission_code FROM submissions WHERE UPPER(submission_code) = $1",
        [submissionCode]
      );
      const existingPaper = existingPaperRes.rows[0];

      if (!existingPaper) {
        return res.status(404).json({
          ok: false,
          error: `Paper ID "${submissionCode}" was not found in our submission records.`
        });
      }

      linkedPaperCode = existingPaper.submission_code;
      verifiedPaperTitle = paperTitle;
    }

    const feeTier = regWindow.tier;
    const amountInr = category[feeTier];
    const tempRefCode = generateTempRefCode();
    const createdAt = new Date().toISOString();

    const insertRes = await pool.query(
      `
      INSERT INTO registrations (
        temp_ref_code, registration_code, full_name, email, phone, institution, department,
        designation, category_id, category_label, fee_tier, amount_inr,
        has_submitted_paper, submission_code, paper_title,
        payment_method, payment_ref, payment_status, created_at
      )
      VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, 'AWAITING_PAYMENT_VERIFICATION', $17)
      RETURNING *
      `,
      [
        tempRefCode,
        fullName,
        email,
        phone,
        institution,
        department,
        designation,
        category.id,
        category.label,
        feeTier,
        amountInr,
        hasSubmittedPaper,
        linkedPaperCode,
        verifiedPaperTitle,
        paymentMethod,
        paymentRef,
        createdAt
      ]
    );

    const record = insertRes.rows[0];

    let emailResult = { sent: false };
    try {
      emailResult = await sendPaymentSubmittedEmail(record);
    } catch (mailErr) {
      console.error("Payment pending email failed:", mailErr.message);
    }

    return res.status(201).json({
      ok: true,
      registration: record,
      emailSent: emailResult.sent
    });
  } catch (err) {
    console.error("Registration error:", err);
    return res.status(500).json({ ok: false, error: "Server error while saving application." });
  }
});

app.get("/api/registrations/status/:code", async (req, res) => {
  try {
    const code = String(req.params.code || "").trim().toUpperCase();
    const result = await pool.query(
      `SELECT temp_ref_code, registration_code, full_name, category_label, amount_inr, payment_ref, payment_status, rejection_reason
       FROM registrations
       WHERE UPPER(temp_ref_code) = $1 OR UPPER(registration_code) = $1`,
      [code]
    );
    const reg = result.rows[0];

    if (!reg) {
      return res.status(404).json({ ok: false, error: "Tracking / Registration ID not found." });
    }

    return res.json({ ok: true, registration: reg });
  } catch (err) {
    console.error("Status lookup error:", err);
    return res.status(500).json({ ok: false, error: "Failed to look up registration status." });
  }
});

app.post("/api/admin/registrations/:tempRef/verify", async (req, res) => {
  if (!isValidAdminKey(req)) {
    return res.status(401).json({ ok: false, error: "Invalid or missing organizer password." });
  }

  try {
    const tempRef = String(req.params.tempRef || "").trim().toUpperCase();
    const existingRes = await pool.query(
      "SELECT * FROM registrations WHERE UPPER(temp_ref_code) = $1",
      [tempRef]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      return res.status(404).json({ ok: false, error: "Temporary Reference ID not found." });
    }

    const officialRegCode = existing.registration_code || generateOfficialRegistrationCode();
    const updatedRes = await pool.query(
      `UPDATE registrations
       SET registration_code = $1, payment_status = 'VERIFIED', rejection_reason = NULL
       WHERE UPPER(temp_ref_code) = $2
       RETURNING *`,
      [officialRegCode, tempRef]
    );
    const updated = updatedRes.rows[0];

    let emailResult = { sent: false };
    try {
      emailResult = await sendRegistrationConfirmedEmail(updated);
    } catch (mailErr) {
      console.error("Confirmation email failed:", mailErr.message);
    }

    return res.json({
      ok: true,
      registration: updated,
      emailSent: emailResult.sent
    });
  } catch (err) {
    console.error("Verify registration error:", err);
    return res.status(500).json({ ok: false, error: "Failed to verify registration." });
  }
});

app.post("/api/admin/registrations/:tempRef/reject", async (req, res) => {
  if (!isValidAdminKey(req)) {
    return res.status(401).json({ ok: false, error: "Invalid or missing organizer password." });
  }

  try {
    const tempRef = String(req.params.tempRef || "").trim().toUpperCase();
    const reason = String(
      req.body?.reason || "You are not registered because payment was not received for this UTR."
    ).trim();

    const existingRes = await pool.query(
      "SELECT * FROM registrations WHERE UPPER(temp_ref_code) = $1",
      [tempRef]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ ok: false, error: "Temporary Reference ID not found." });
    }

    const updatedRes = await pool.query(
      `UPDATE registrations
       SET registration_code = NULL, payment_status = 'REJECTED_UNPAID', rejection_reason = $1
       WHERE UPPER(temp_ref_code) = $2
       RETURNING *`,
      [reason, tempRef]
    );
    const updated = updatedRes.rows[0];

    let emailResult = { sent: false };
    try {
      emailResult = await sendPaymentRejectedEmail(updated);
    } catch (mailErr) {
      console.error("Rejection email failed:", mailErr.message);
    }

    return res.json({
      ok: true,
      registration: updated,
      emailSent: emailResult.sent
    });
  } catch (err) {
    console.error("Reject registration error:", err);
    return res.status(500).json({ ok: false, error: "Failed to reject registration." });
  }
});

// --- DELETE REGISTRATIONS & SUBMISSIONS ---
app.delete("/api/admin/registrations/:tempRef", async (req, res) => {
  try {
    if (!isValidAdminKey(req)) {
      return res.status(401).json({ ok: false, error: "Invalid or missing organizer password." });
    }

    const tempRef = String(req.params.tempRef || "").trim().toUpperCase();
    const result = await pool.query(
      "DELETE FROM registrations WHERE UPPER(temp_ref_code) = $1",
      [tempRef]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ ok: false, error: `Entry ${tempRef} not found.` });
    }

    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.delete("/api/admin/submissions/:code", async (req, res) => {
  try {
    if (!isValidAdminKey(req)) {
      return res.status(401).json({ ok: false, error: "Invalid or missing organizer password." });
    }

    const code = String(req.params.code || "").trim().toUpperCase();
    const result = await pool.query(
      "DELETE FROM submissions WHERE UPPER(submission_code) = $1",
      [code]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ ok: false, error: `Paper ${code} not found.` });
    }

    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.delete("/api/admin/database/clear", async (req, res) => {
  try {
    if (!isValidAdminKey(req)) {
      return res.status(401).json({ ok: false, error: "Invalid or missing organizer password." });
    }

    await pool.query("TRUNCATE TABLE registrations, submission_files, submissions RESTART IDENTITY CASCADE");
    await pool.query("ALTER SEQUENCE submission_code_seq RESTART WITH 1");

    return res.json({ ok: true, message: "All entries deleted from Neon PostgreSQL database." });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// --- CHATBOT & COMMITTEE QUERIES ---
app.post("/api/chatbot", async (req, res) => {
  const message = String(req.body?.message || "").trim();
  if (!message) {
    return res.status(400).json({ ok: false, error: "Please enter a question." });
  }

  const cleaned = message.toLowerCase().replace(/[^a-z0-9? ]/g, "").trim();

  if (/^(etims|etims 2027|what is etims|about etims)\??$/i.test(cleaned)) {
    const reply =
      "ETIMS 2027 is the 1st National Conference on Emerging Technology, Innovation and Multidisciplinary Studies at NSIT, Bihta, Patna on July 23–24, 2027 (in-person). Ask about dates, registration fees, tracks, UTR status, or click 'Ask Conveners / Student Committee' for direct help.";
    await logChatTurn(message, reply, false);
    return res.json({ ok: true, reply, needsCommittee: false });
  }

  if (/^(hi|hello|hey|help|menu)\??$/i.test(cleaned)) {
    const reply =
      "Hi! Ask me about ETIMS?, dates (July 23–24, 2027 at NSIT Bihta), fees, paper submission, or paste a PAY-REF / ETIMS27 ID. You can also click 'Ask Conveners / Student Committee' anytime.";
    await logChatTurn(message, reply, false);
    return res.json({ ok: true, reply, needsCommittee: false });
  }

  const refMatch = message.match(/\b(PAY-REF-[A-Z0-9-]+|ETIMS27-REG-[A-Z0-9-]+|ETIMS27-[A-Z0-9-]+)\b/i);
  if (refMatch) {
    const code = refMatch[1].toUpperCase();
    if (code.startsWith("PAY-REF-") || code.startsWith("ETIMS27-REG-")) {
      const regRes = await pool.query(
        "SELECT * FROM registrations WHERE UPPER(temp_ref_code) = $1 OR UPPER(registration_code) = $1",
        [code]
      );
      const reg = regRes.rows[0];
      if (reg) {
        const reply =
          reg.payment_status === "VERIFIED"
            ? `Status for ${code}: OFFICIALLY REGISTERED (ID: ${reg.registration_code}) for ${reg.full_name}.`
            : reg.payment_status === "REJECTED_UNPAID"
            ? `Status for ${code}: NOT REGISTERED — Payment not received (${reg.rejection_reason || "UTR mismatch"}).`
            : `Status for ${code}: NOT REGISTERED YET — Awaiting verification of UTR ${reg.payment_ref}.`;
        await logChatTurn(message, reply, false);
        return res.json({ ok: true, reply, needsCommittee: false });
      }
    } else {
      const subRes = await pool.query(
        "SELECT * FROM submissions WHERE UPPER(submission_code) = $1",
        [code]
      );
      const sub = subRes.rows[0];
      if (sub) {
        const reply = `Paper ${code} ("${sub.paper_title}" by ${sub.author_name}) is recorded for ETIMS 2027.`;
        await logChatTurn(message, reply, false);
        return res.json({ ok: true, reply, needsCommittee: false });
      }
    }
  }

  if (geminiClient) {
    try {
      const aiRes = await geminiClient.models.generateContent({
        model: (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim(),
        contents: message,
        config: {
          systemInstruction: ETIMS_CHATBOT_PROMPT,
          temperature: 0.4
        }
      });

      const raw = String(aiRes.text || "").trim();
      const needsCommittee = raw.includes("NEEDS_COMMITTEE=true");
      const reply =
        raw.replace(/NEEDS_COMMITTEE=true/g, "").trim() ||
        "I couldn't confirm that directly. Please use the form below to reach the Conference Conveners & Student Committee.";

      await logChatTurn(message, reply, needsCommittee);
      return res.json({ ok: true, reply, needsCommittee });
    } catch (err) {
      console.error("Gemini error:", err.message);
    }
  }

  if (cleaned.includes("date") || cleaned.includes("when") || cleaned.includes("venue") || cleaned.includes("where")) {
    const reply =
      "ETIMS 2027 is on July 23–24, 2027 at NSIT, Bihta, Patna (in-person). Early Bird ends 20 June 2027; Final Registration ends 10 July 2027.";
    await logChatTurn(message, reply, false);
    return res.json({ ok: true, reply, needsCommittee: false });
  }

  if (cleaned.includes("fee") || cleaned.includes("cost") || cleaned.includes("utr") || cleaned.includes("pay")) {
    const reply =
      "Fees (Early Bird / Regular): Faculty ₹2,500/₹3,000, Industry ₹3,500/₹4,000, Scholars/PG ₹1,500/₹2,000, UG ₹800/₹1,000, Attendee ₹500. Submit your 12-digit UTR on registration portal to get a PAY-REF tracking ID.";
    await logChatTurn(message, reply, false);
    return res.json({ ok: true, reply, needsCommittee: false });
  }

  const fallbackReply =
    "I couldn't solve that automatically. Please submit your question below to the Conference Conveners & Student Committee so they can reply shortly.";
  await logChatTurn(message, fallbackReply, true);
  return res.json({ ok: true, reply: fallbackReply, needsCommittee: true });
});

app.post("/api/chatbot/escalate", async (req, res) => {
  const senderName = String(req.body?.name || "").trim();
  const senderEmail = String(req.body?.email || "").trim();
  const targetTeam = String(req.body?.targetTeam || "Conference Conveners & Student Committee").trim();
  const question = String(req.body?.question || "").trim();

  if (!senderName || !senderEmail || !question) {
    return res.status(400).json({ ok: false, error: "Please fill in your name, email, and question." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
    return res.status(400).json({ ok: false, error: "Please enter a valid email address." });
  }

  try {
    const ticketCode = `QRY-${Math.floor(100000 + Math.random() * 900000)}`;
    await pool.query(
      `INSERT INTO committee_queries (ticket_code, sender_name, sender_email, target_team, question)
       VALUES ($1, $2, $3, $4, $5)`,
      [ticketCode, senderName, senderEmail, targetTeam, question]
    );

    const notifyTo = (process.env.COMMITTEE_NOTIFY_EMAIL || process.env.SMTP_USER || process.env.FROM_EMAIL || "").trim();

    if (notifyTo) {
      sendPortalEmail({
        to: notifyTo,
        replyTo: senderEmail,
        subject: `[ETIMS 2027 ${ticketCode}] ${targetTeam} — ${senderName}`,
        text: `Ticket: ${ticketCode}\nTeam: ${targetTeam}\nFrom: ${senderName} (${senderEmail})\n\nQuestion:\n${question}`
      }).catch((err) => console.error("Committee email error:", err.message));
    }

    return res.json({
      ok: true,
      ticketCode,
      message: `Your question (${ticketCode}) has been sent to the ${targetTeam} and will be answered shortly on your given email.`
    });
  } catch (err) {
    console.error("Escalate query error:", err);
    return res.status(500).json({ ok: false, error: "Failed to submit committee query." });
  }
});

app.get("/api/admin/queries", async (req, res) => {
  if (!isValidAdminKey(req)) {
    return res.status(401).json({ ok: false, error: "Invalid or missing organizer password." });
  }
  try {
    const result = await pool.query("SELECT * FROM committee_queries ORDER BY id DESC");
    return res.json({ ok: true, queries: result.rows });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/api/admin/queries/:id/resolve", async (req, res) => {
  if (!isValidAdminKey(req)) {
    return res.status(401).json({ ok: false, error: "Invalid or missing organizer password." });
  }

  const queryId = Number(req.params.id);
  const adminReply = String(req.body?.adminReply || "").trim();

  if (!Number.isInteger(queryId) || queryId <= 0) {
    return res.status(400).json({ ok: false, error: "Invalid query ID." });
  }
  if (!adminReply) {
    return res.status(400).json({ ok: false, error: "Please enter a reply or resolution note." });
  }

  try {
    const existingRes = await pool.query("SELECT * FROM committee_queries WHERE id = $1", [queryId]);
    const existing = existingRes.rows[0];
    if (!existing) {
      return res.status(404).json({ ok: false, error: "Committee query not found." });
    }

    const updatedRes = await pool.query(
      `UPDATE committee_queries
       SET status = 'RESOLVED', admin_reply = $1
       WHERE id = $2
       RETURNING *`,
      [adminReply, queryId]
    );
    const updated = updatedRes.rows[0];

    let emailSent = false;
    let emailError = "";

    if (existing.sender_email) {
      try {
        const emailResult = await sendPortalEmail({
          to: existing.sender_email,
          subject: `[ETIMS 2027 ${existing.ticket_code}] Response from ${existing.target_team}`,
          text: `Hello ${existing.sender_name},\n\nYour ETIMS 2027 query (${existing.ticket_code}) regarding "${existing.question}" has been answered by ${existing.target_team}:\n\n${adminReply}\n\n— ETIMS 2027 Organizing Team (NSIT, Bihta, Patna)`
        });
        emailSent = Boolean(emailResult.sent);
        if (!emailSent) emailError = emailResult.error || "No email provider configured.";
      } catch (err) {
        emailError = err.message;
        console.error("Query reply email error:", err.message);
      }
    } else {
      emailError = "Sender email is missing on this query.";
    }

    return res.json({ ok: true, query: updated, emailSent, emailError });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.delete("/api/admin/queries/resolved", async (req, res) => {
  if (!isValidAdminKey(req)) {
    return res.status(401).json({ ok: false, error: "Invalid or missing organizer password." });
  }

  try {
    const info = await pool.query("DELETE FROM committee_queries WHERE status = 'RESOLVED'");
    return res.json({ ok: true, deletedCount: info.rowCount });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/admin/submissions/:code/file", async (req, res) => {
  const providedKey = String(
    req.headers["x-admin-key"] || req.query.key || req.body?.adminKey || ""
  ).trim();
  const configuredKey = String(process.env.ADMIN_SECRET_KEY || "").trim();

  if (!configuredKey || providedKey !== configuredKey) {
    return res.status(401).json({ ok: false, error: "Invalid or missing organizer password." });
  }

  try {
    const code = String(req.params.code || "").trim().toUpperCase();
    const fileRes = await pool.query(
      "SELECT file_original_name, file_mime_type, file_data FROM submission_files WHERE UPPER(submission_code) = $1",
      [code]
    );
    const fileRow = fileRes.rows[0];

    if (!fileRow || !fileRow.file_data) {
      return res.status(404).json({ ok: false, error: "Uploaded file record not found in database." });
    }

    const safeName = path.basename(fileRow.file_original_name || `${code}.pdf`).replace(/"/g, "");
    res.setHeader("Content-Type", fileRow.file_mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
    return res.send(fileRow.file_data);
  } catch (err) {
    console.error("File download error:", err);
    return res.status(500).json({ ok: false, error: "Failed to retrieve uploaded file." });
  }
});

initDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`ETIMS 2027 Backend Server running on port ${PORT} (Neon PostgreSQL connected)`);
    });
  })
  .catch((err) => {
    console.error("Failed to initialize PostgreSQL database:", err);
    process.exit(1);
  });
