const express = require('express');
const mongoose = require('mongoose');
const bodyParser = require('body-parser');
const path = require('path');
const User = require('./models/User');
const PDFDocument = require('pdfkit');
const session = require('express-session');
const axios = require('axios'); // ✅ for M-Pesa API calls

const app = express();

// Middleware
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json()); // ✅ allow JSON for payment requests
app.use(express.static(path.join(__dirname, '../frontend')));
app.use(session({
  secret: 'yourSecretKey',
  resave: false,
  saveUninitialized: true
}));

// ✅ MongoDB connection
mongoose.connect('mongodb://127.0.0.1:27017/certificationDB')
  .then(() => console.log("✅ MongoDB Connected"))
  .catch(err => console.error("❌ MongoDB connection error:", err));

// Default route → show login page
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// Register route
app.post('/register', async (req, res) => {
  const { fullname, phone, email, password, specialization } = req.body;

  try {
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.send('⚠️ User already registered with this email.');
    }

    const user = new User({ fullname, phone, email, password, specialization });
    await user.save();

    res.send(`
      <html>
        <head>
          <meta http-equiv="refresh" content="3;url=/index.html" />
        </head>
        <body style="font-family:Arial; text-align:center; margin-top:50px;">
          <h2 style="color:green;">✅ Registration successful!</h2>
          <p>You will be redirected to the login page in 3 seconds...</p>
          <p>If not, <a href="/index.html">click here</a>.</p>
        </body>
      </html>
    `);
  } catch (err) {
    console.error(err);
    res.status(500).send('❌ Error registering user.');
  }
});

// Login route
app.post('/login', async (req, res) => {
  const { email, password } = req.body;

  try {
    const user = await User.findOne({ email, password });
    if (!user) {
      return res.send('⚠️ Invalid credentials.');
    }

    // Save user info in session
    req.session.user = {
      fullname: user.fullname,
      specialization: user.specialization,
      email: user.email,
      paid: false // ✅ track payment status
    };

    res.redirect('/dashboard.html');
  } catch (err) {
    console.error(err);
    res.status(500).send('❌ Error logging in.');
  }
});


// ✅ M-Pesa Daraja credentials
const consumerKey = "zhjGgdGCVPb34PjCE2T0xkAcZpILEDzNAqEAmd34ym2iVTXv";
const consumerSecret = "L4erYq0QnH4M3oBitGGA384Yp6VsFkbZH8GQ6WAyJHXfmwmh6w8dBlHcKAIxGC1B";
const shortcode = "N/A";
const passkey = "N/A"; 
const callbackURL = "https://yourdomain.com/callback"; // your public endpoint

// Generate Access Token
async function getAccessToken() {
  const auth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString("base64");
  const response = await axios.get(
    "https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials",
    { headers: { Authorization: `Basic ${auth}` } }
  );
  return response.data.access_token;
}

// Payment route
app.post("/pay", async (req, res) => {
  try {
    const { phone } = req.body;
    const token = await getAccessToken();

    const timestamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
    const password = Buffer.from(shortcode + passkey + timestamp).toString("base64");

    const stkRequest = {
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: "CustomerPayBillOnline",
      Amount: 150,
      PartyA: phone,
      PartyB: shortcode,
      PhoneNumber: phone,
      CallBackURL: callbackURL,
      AccountReference: "CertificatePayment",
      TransactionDesc: "Payment for Certificate"
    };

    const response = await axios.post(
      "https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest",
      stkRequest,
      { headers: { Authorization: `Bearer ${token}` } }
    );

    res.json({ message: "STK Push initiated", data: response.data });
  } catch (error) {
    console.error(error.response?.data || error.message);
    res.status(500).json({ error: "Payment initiation failed" });
  }
});

// Callback route
app.post("/callback", (req, res) => {
  console.log("Callback received:", req.body);

  const resultCode = req.body.Body.stkCallback.ResultCode;
  if (resultCode === 0) {
    console.log("✅ Payment successful!");
    if (req.session.user) req.session.user.paid = true;
  } else {
    console.log("❌ Payment failed!");
  }

  res.sendStatus(200);
});

// Certificate route (protected by payment)
app.get('/certificate', (req, res) => {
  if (!req.session.user) return res.status(401).send("⚠️ Not logged in.");
  if (!req.session.user.paid) return res.status(402).send("⚠️ Please pay Ksh 150 to unlock certificate.");

  const { fullname, specialization } = req.session.user;
  const date = new Date().toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric'
  });

  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename=certificate.pdf');
  doc.pipe(res);

  // ✅ Background image
  doc.image(path.join(__dirname, 'assets/certbackground.png'),
    0, 0, { width: doc.page.width, height: doc.page.height });

  // ✅ Overlay text
  doc.font('Times-Roman').fillColor('black');
  doc.fontSize(22).text(fullname, 0, 260, { align: 'center', underline: true });
  doc.fontSize(16).text("has successfully completed the training and assessment in", 0, 300, { align: 'center' });
  doc.fontSize(20).text(specialization.toUpperCase(), 0, 330, { align: 'center' });
  doc.fontSize(14).text("and attained a passing score of 50% or higher.", 0, 360, { align: 'center' });
  doc.fontSize(12).text(`Awarded this ${date}`, 0, 400, { align: 'center' });

  doc.end();
});

// Start server
app.listen(3000, () => {
  console.log('🚀 Server running on http://localhost:3000');
});
