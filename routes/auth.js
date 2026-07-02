const express = require('express');
const router = express.Router();
const User = require('../models/User');

// Register
router.post('/register', async (req, res) => {
  const { fullname, phone, email, password, specialization } = req.body;

  // Prevent duplicate registration
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    return res.send('User already registered with this email.');
  }

  const user = new User({ fullname, phone, email, password, specialization });
  await user.save();
  res.redirect('/index.html');
});

// Login
router.post('/login', async (req, res) => {
  const { fullname, password } = req.body;
  const user = await User.findOne({ fullname, password });

  if (!user) {
    return res.send('Invalid credentials.');
  }

  // Redirect to dashboard
  res.redirect('/dashboard.html');
});

module.exports = router;
