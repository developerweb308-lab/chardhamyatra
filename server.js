require('dotenv').config();
const express   = require('express');
const cors      = require('cors');
const helmet    = require('helmet');
const morgan    = require('morgan');
const rateLimit = require('express-rate-limit');
const path      = require('path');

const app  = express();
const PORT = process.env.PORT || 5000;

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: '*', methods: ['GET','POST','PATCH','DELETE','OPTIONS'], allowedHeaders: ['Content-Type','Authorization'] }));

const apiLimiter     = rateLimit({ windowMs: 15*60*1000, max: 200, message: { success:false, message:'Too many requests' } });
const bookingLimiter = rateLimit({ windowMs: 60*60*1000, max: 15,  message: { success:false, message:'Too many booking submissions' } });
const aiLimiter      = rateLimit({ windowMs: 60*1000,   max: 20,  message: { success:false, message:'Too many AI requests' } });

app.use(morgan('dev'));
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));

app.use(express.static(path.join(__dirname, 'public')));
app.use('/admin', express.static(path.join(__dirname, 'admin-dashboard')));

const db = require('./database');
console.log('✅ SQLite database ready');

// ── API ROUTES (must be before catch-all) ────────────────────────────────────
app.use('/api', apiLimiter);
app.use('/api/bookings', bookingLimiter, require('./routes/bookings'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/ai',       aiLimiter,      require('./routes/ai'));
app.use('/api/admin',    require('./routes/admin'));

app.get('/api/packages', (req, res) => {
  const packages = db.prepare('SELECT * FROM packages WHERE active = 1 ORDER BY price').all();
  res.json({ success: true, data: packages });
});

app.get('/api/health', (req, res) => {
  res.json({
    success: true, status: 'healthy', uptime: Math.round(process.uptime()) + 's',
    bookings: db.prepare('SELECT COUNT(*) as c FROM bookings').get().c,
    services: {
      email:    !!process.env.SMTP_USER          ? 'configured' : 'mock',
      sms:      !!process.env.TWILIO_ACCOUNT_SID ? 'configured' : 'mock',
      sheets:   !!process.env.GOOGLE_SHEET_ID    ? 'configured' : 'mock',
      razorpay: !!process.env.RAZORPAY_KEY_ID    ? 'configured' : 'mock',
      ai_chat:  !!process.env.ANTHROPIC_API_KEY  ? 'configured' : 'mock',
    },
  });
});

// ── DEBUG ROUTE (no auth — remove after fixing) ──────────────────────────────
app.get('/api/debug/bookings', (req, res) => {
  try {
    const bookings = db.prepare('SELECT * FROM bookings ORDER BY created_at DESC').all();
    const admins   = db.prepare('SELECT id, email, name FROM admins').all();
    res.json({ bookings_count: bookings.length, bookings, admins });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── FALLBACK (must be last) ───────────────────────────────────────────────────
app.get('/admin/{*splat}', (req, res) =>
  res.sendFile(path.join(__dirname, 'admin-dashboard', 'index.html'))
);

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ success: false, message: 'Not found' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ success: false, message: 'Server error' });
});

app.listen(PORT, () => {
  console.log(`
┌──────────────────────────────────────────────────┐
│  🕉️  CHAR DHAM YATRA  →  http://localhost:${PORT}  │
│  🔧 Admin   →  http://localhost:${PORT}/admin      │
│  🔍 Debug   →  http://localhost:${PORT}/api/debug/bookings │
└──────────────────────────────────────────────────┘`);
});

module.exports = app;