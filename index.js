const express = require('express');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');

const app = express();
app.use(express.json());

// Firebase setup
const serviceAccount = require('./serviceAccountKey.json');

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

const db = admin.firestore();

// Email setup
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: "ykolachii@gmail.com",
    pass: "vndnswgxfbmtmxwe"
  }
});

// Send Email Function
async function sendEmailOTP(email, otp) {
  await transporter.sendMail({
    from: "ykolachii@gmail.com",
    to: email,
    subject: "Your OTP Code",
    text: `Your OTP is ${otp}`
  });
}

// API keys
const validApiKeys = ["abc123", "testkey456"];

// Rate limit tracking
let usage = {};

// API key check
function checkApiKey(req, res, next) {
  const apiKey = req.query.api_key;

  if (!apiKey || !validApiKeys.includes(apiKey)) {
    return res.json({
      success: false,
      message: "Invalid API Key"
    });
  }

  next();
}

// Rate limit
function rateLimit(req, res, next) {
  const apiKey = req.query.api_key;
  const now = Date.now();

  if (!usage[apiKey]) usage[apiKey] = [];

  usage[apiKey] = usage[apiKey].filter(
    time => now - time < 60 * 1000
  );

  if (usage[apiKey].length >= 5) {
    return res.json({
      success: false,
      message: "Rate limit exceeded"
    });
  }

  usage[apiKey].push(now);
  next();
}

// Home
app.get('/', (req, res) => {
  res.send('OTP SaaS Running');
});

// Send OTP
app.get('/send-otp', checkApiKey, rateLimit, async (req, res) => {
  const user = req.query.user;

  if (!user) {
    return res.json({ success: false, message: "User required" });
  }

  const safeUser = user.replace(/[.@]/g, "_");

  // 🔴 CHECK if OTP already exists (cooldown)
  const existing = await db.collection('otps').doc(safeUser).get();

  if (existing.exists) {
    const data = existing.data();

    // Block if within 1 minute
    if (Date.now() < data.expiry - 60000) {
      return res.json({
        success: false,
        message: "Wait before requesting again"
      });
    }
  }

  const otp = Math.floor(100000 + Math.random() * 900000);
  const expiry = Date.now() + 2 * 60 * 1000;

  await db.collection('otps').doc(safeUser).set({
    otp: otp,
    expiry: expiry,
    attempts: 0
  });

  try {
    await sendEmailOTP(user, otp);
  } catch (error) {
    return res.json({
      success: false,
      message: "Failed to send email"
    });
  }

  res.json({
    success: true,
    message: "OTP sent"
  });
});

// Verify OTP
app.get('/verify-otp', checkApiKey, async (req, res) => {
  const user = req.query.user;
  const userOtp = req.query.otp;

  if (!user || !userOtp) {
    return res.json({
      success: false,
      message: "User and OTP required"
    });
  }

  const safeUser = user.replace(/[.@]/g, "_");

  const doc = await db.collection('otps').doc(safeUser).get();

  if (!doc.exists) {
    return res.json({
      success: false,
      message: "No OTP found"
    });
  }

  const data = doc.data();

  if (data.attempts >= 3) {
    return res.json({
      success: false,
      message: "Too many attempts"
    });
  }

  if (Date.now() > data.expiry) {
    return res.json({
      success: false,
      message: "OTP Expired"
    });
  }

  if (userOtp == data.otp) {
    await db.collection('otps').doc(safeUser).delete();

    return res.json({
      success: true,
      message: "OTP Correct"
    });
  }

  await db.collection('otps').doc(safeUser).update({
    attempts: data.attempts + 1
  });

  return res.json({
    success: false,
    message: "Wrong OTP"
  });
});

app.listen(3000, () => {
  console.log('OTP SaaS running on port 3000');
});