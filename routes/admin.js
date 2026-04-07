// routes/admin.js — Protected admin API
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('../database');
const sheets = require('../services/sheets');
const sms = require('../services/sms');
const email = require('../services/email');

// ── AUTH MIDDLEWARE ──────────────────────────────────────────────────────────
function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ success: false, message: 'No token provided' });
  try {
    req.admin = jwt.verify(token, process.env.JWT_SECRET || 'dev_secret');
    next();
  } catch {
    res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
}

// ── POST /api/admin/login ────────────────────────────────────────────────────
router.post('/login', (req, res) => {
  const { email: loginEmail, password } = req.body;
  if (!loginEmail || !password) {
    return res.status(400).json({ success: false, message: 'Email and password required' });
  }

  const admin = db.prepare('SELECT * FROM admins WHERE email = ?').get(loginEmail);
  if (!admin || !bcrypt.compareSync(password, admin.password)) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  const token = jwt.sign(
    { id: admin.id, email: admin.email, name: admin.name },
    process.env.JWT_SECRET || 'dev_secret',
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

  res.json({ success: true, token, admin: { email: admin.email, name: admin.name } });
});

// ── GET /api/admin/dashboard — Stats overview ────────────────────────────────
router.get('/dashboard', authMiddleware, (req, res) => {
  const stats = {
    total_bookings:    db.prepare("SELECT COUNT(*) as c FROM bookings").get().c,
    confirmed:         db.prepare("SELECT COUNT(*) as c FROM bookings WHERE status='confirmed'").get().c,
    paid:              db.prepare("SELECT COUNT(*) as c FROM bookings WHERE status='paid'").get().c,
    enquiries:         db.prepare("SELECT COUNT(*) as c FROM bookings WHERE status='enquiry'").get().c,
    cancelled:         db.prepare("SELECT COUNT(*) as c FROM bookings WHERE status='cancelled'").get().c,
    total_revenue:     db.prepare("SELECT SUM(amount_paid) as s FROM bookings WHERE payment_status='paid'").get().s || 0,
    this_month:        db.prepare("SELECT COUNT(*) as c FROM bookings WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')").get().c,
    total_pilgrims:    db.prepare("SELECT SUM(pilgrims) as s FROM bookings WHERE status != 'cancelled'").get().s || 0,
  };

  // Package breakdown
  const pkgBreakdown = db.prepare(`
    SELECT package_name, COUNT(*) as count, SUM(amount_paid) as revenue
    FROM bookings GROUP BY package_name ORDER BY count DESC
  `).all();

  // Recent 10 bookings
  const recent = db.prepare(`
    SELECT ref, name, phone, package_name, pilgrims, travel_date,
           status, payment_status, amount_paid, created_at
    FROM bookings ORDER BY created_at DESC LIMIT 10
  `).all();

  // Monthly trend (last 6 months)
  const trend = db.prepare(`
    SELECT strftime('%Y-%m', created_at) as month, COUNT(*) as count,
           SUM(amount_paid) as revenue
    FROM bookings
    WHERE created_at >= date('now', '-6 months')
    GROUP BY month ORDER BY month
  `).all();

  res.json({ success: true, data: { stats, pkgBreakdown, recent, trend } });
});

// ── GET /api/admin/bookings — All bookings with filters ──────────────────────
router.get('/bookings', authMiddleware, (req, res) => {
  const {
    status, payment_status, package_name,
    search, page = 1, limit = 20,
    sort = 'created_at', order = 'DESC'
  } = req.query;

  let where = [];
  let params = [];

  if (status) { where.push('status = ?'); params.push(status); }
  if (payment_status) { where.push('payment_status = ?'); params.push(payment_status); }
  if (package_name) { where.push('package_name LIKE ?'); params.push(`%${package_name}%`); }
  if (search) {
    where.push('(name LIKE ? OR phone LIKE ? OR email LIKE ? OR ref LIKE ?)');
    params.push(...Array(4).fill(`%${search}%`));
  }

  const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const allowedSort = ['created_at','name','travel_date','amount_paid','status'];
  const safeSort = allowedSort.includes(sort) ? sort : 'created_at';
  const safeOrder = order === 'ASC' ? 'ASC' : 'DESC';

  const total = db.prepare(`SELECT COUNT(*) as c FROM bookings ${whereClause}`).get(...(params.length ? params : [])).c;
  const offset = (parseInt(page) - 1) * parseInt(limit);

  const bookings = db.prepare(`
    SELECT * FROM bookings ${whereClause}
    ORDER BY ${safeSort} ${safeOrder}
    LIMIT ? OFFSET ?
  `).all(...params, parseInt(limit), offset);

  res.json({
    success: true,
    data: bookings,
    pagination: { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / limit) },
  });
});

// ── GET /api/admin/bookings/:ref — Single booking detail ────────────────────
router.get('/bookings/:ref', authMiddleware, (req, res) => {
  const booking = db.prepare('SELECT * FROM bookings WHERE ref = ?').get(req.params.ref.toUpperCase());
  if (!booking) return res.status(404).json({ success: false, message: 'Not found' });

  const payments = db.prepare('SELECT * FROM payments WHERE booking_ref = ? ORDER BY created_at DESC').all(booking.ref);
  res.json({ success: true, data: { ...booking, payments } });
});

// ── PATCH /api/admin/bookings/:ref — Update booking ──────────────────────────
router.patch('/bookings/:ref', authMiddleware, (req, res) => {
  const ref = req.params.ref.toUpperCase();
  const { status, travel_date, notes, pilgrims } = req.body;

  const booking = db.prepare('SELECT * FROM bookings WHERE ref = ?').get(ref);
  if (!booking) return res.status(404).json({ success: false, message: 'Not found' });

  const updates = [];
  const params = [];

  if (status) { updates.push('status = ?'); params.push(status); }
  if (travel_date) { updates.push('travel_date = ?'); params.push(travel_date); }
  if (notes !== undefined) { updates.push('notes = ?'); params.push(notes); }
  if (pilgrims) { updates.push('pilgrims = ?'); params.push(parseInt(pilgrims)); }

  if (updates.length === 0) return res.status(400).json({ success: false, message: 'No updates provided' });

  params.push(ref);
  db.prepare(`UPDATE bookings SET ${updates.join(', ')} WHERE ref = ?`).run(...params);

  const updated = db.prepare('SELECT * FROM bookings WHERE ref = ?').get(ref);
  res.json({ success: true, message: 'Booking updated', data: updated });
});

// ── POST /api/admin/bookings/:ref/confirm ────────────────────────────────────
router.post('/bookings/:ref/confirm', authMiddleware, async (req, res) => {
  const ref = req.params.ref.toUpperCase();
  db.prepare("UPDATE bookings SET status = 'confirmed' WHERE ref = ?").run(ref);
  const booking = db.prepare('SELECT * FROM bookings WHERE ref = ?').get(ref);

  // Notify pilgrim
  try { await sms.sendSMS(booking.phone, `✅ Great news, ${booking.name}! Your Char Dham Yatra booking (${ref}) has been confirmed by our team. We will call you shortly to collect advance payment. Jai Badri Vishal! 🙏`); } catch {}

  res.json({ success: true, message: 'Booking confirmed', data: booking });
});

// ── DELETE /api/admin/bookings/:ref ──────────────────────────────────────────
router.delete('/bookings/:ref', authMiddleware, (req, res) => {
  const ref = req.params.ref.toUpperCase();
  const booking = db.prepare('SELECT id FROM bookings WHERE ref = ?').get(ref);
  if (!booking) return res.status(404).json({ success: false, message: 'Not found' });
  db.prepare("UPDATE bookings SET status = 'cancelled' WHERE ref = ?").run(ref);
  res.json({ success: true, message: 'Booking cancelled' });
});


// ── POST /api/admin/bookings/:ref/mark-paid — Manual payment recording ───────
router.post('/bookings/:ref/mark-paid', authMiddleware, async (req, res) => {
  const ref    = req.params.ref.toUpperCase();
  const { amount, method = 'cash' } = req.body;

  if (!amount || isNaN(amount) || amount <= 0) {
    return res.status(400).json({ success: false, message: 'Valid amount is required' });
  }

  const booking = db.prepare('SELECT * FROM bookings WHERE ref = ?').get(ref);
  if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
  if (booking.payment_status === 'paid') {
    return res.status(400).json({ success: false, message: 'Booking is already marked as paid' });
  }

  const amountPaise = Math.round(parseFloat(amount) * 100); // store in paise like Razorpay
  const paymentId   = 'MANUAL-' + Date.now();

  // Update booking record
  db.prepare(`
    UPDATE bookings SET
      status            = 'paid',
      payment_status    = 'paid',
      razorpay_payment_id = ?,
      amount_paid       = ?
    WHERE ref = ?
  `).run(paymentId, amountPaise, ref);

  // Insert a payment record for audit trail
  db.prepare(`
    INSERT INTO payments (booking_ref, razorpay_order_id, razorpay_payment_id, amount, method, status)
    VALUES (?, ?, ?, ?, ?, 'captured')
  `).run(ref, 'MANUAL', paymentId, amountPaise, method);

  const updatedBooking = db.prepare('SELECT * FROM bookings WHERE ref = ?').get(ref);

  // Send payment confirmation notifications (non-blocking)
  const emailSvc  = require('../services/email');
  const smsSvc    = require('../services/sms');
  const sheetsSvc = require('../services/sheets');

  Promise.allSettled([
    emailSvc.sendPaymentConfirmation(updatedBooking, { razorpay_payment_id: paymentId, amount: amountPaise, method }),
    smsSvc.sendPaymentSuccessSMS(updatedBooking, amountPaise),
    sheetsSvc.updateBookingInSheet(ref, { status: 'paid', payment_status: 'paid', amount_paid: amountPaise }),
  ]).then(results => {
    results.forEach((r, i) => {
      if (r.status === 'rejected') console.error(`mark-paid notify[${i}]:`, r.reason?.message);
    });
  });

  res.json({
    success: true,
    message: `Payment of ₹${amount} recorded for ${ref}`,
    data: { ref, amount_paid: amount, method, payment_id: paymentId, status: 'paid' },
  });
});

// ── GET /api/admin/packages ─────────────────────────────────────────────────
router.get('/packages', authMiddleware, (req, res) => {
  const packages = db.prepare('SELECT * FROM packages ORDER BY price').all();
  res.json({ success: true, data: packages });
});

// ── PATCH /api/admin/packages/:id ───────────────────────────────────────────
router.patch('/packages/:id', authMiddleware, (req, res) => {
  const { name, price, duration, description, active } = req.body;
  const updates = []; const params = [];
  if (name) { updates.push('name = ?'); params.push(name); }
  if (price) { updates.push('price = ?'); params.push(parseInt(price)); }
  if (duration) { updates.push('duration = ?'); params.push(duration); }
  if (description) { updates.push('description = ?'); params.push(description); }
  if (active !== undefined) { updates.push('active = ?'); params.push(active ? 1 : 0); }
  if (!updates.length) return res.status(400).json({ success: false, message: 'No updates' });
  params.push(req.params.id);
  db.prepare(`UPDATE packages SET ${updates.join(',')} WHERE id = ?`).run(...params);
  res.json({ success: true, message: 'Package updated' });
});

// ── POST /api/admin/sheets/sync — Full Google Sheets sync ───────────────────
router.post('/sheets/sync', authMiddleware, async (req, res) => {
  const bookings = db.prepare('SELECT * FROM bookings ORDER BY created_at DESC').all();
  try {
    const result = await sheets.syncAllBookings(bookings);
    res.json({ success: true, message: `Synced ${result.synced || bookings.length} bookings to Google Sheets`, data: result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── POST /api/admin/sms/broadcast ───────────────────────────────────────────
router.post('/sms/broadcast', authMiddleware, async (req, res) => {
  const { message, status_filter } = req.body;
  if (!message) return res.status(400).json({ success: false, message: 'Message required' });

  let query = 'SELECT phone, name FROM bookings WHERE status != \'cancelled\'';
  if (status_filter) query += ` AND status = '${status_filter}'`;

  const recipients = db.prepare(query).all();
  let sent = 0, failed = 0;

  for (const r of recipients) {
    try {
      const personalised = message.replace('{name}', r.name);
      await sms.sendSMS(r.phone, personalised);
      sent++;
      await new Promise(res => setTimeout(res, 200)); // Rate limit
    } catch { failed++; }
  }

  res.json({ success: true, data: { sent, failed, total: recipients.length } });
});

// ── GET /api/admin/export/csv — Export bookings as CSV ──────────────────────
router.get('/export/csv', authMiddleware, (req, res) => {
  const bookings = db.prepare('SELECT * FROM bookings ORDER BY created_at DESC').all();

  const headers = ['Ref','Name','Email','Phone','City','Package','Pilgrims','Travel Date',
    'Price','Status','Payment Status','Amount Paid','Notes','Created At'];

  const rows = bookings.map(b => [
    b.ref, b.name, b.email, b.phone, b.city || '',
    b.package_name, b.pilgrims, b.travel_date || '',
    b.package_price ? b.package_price/100 : '',
    b.status, b.payment_status,
    b.amount_paid ? b.amount_paid/100 : 0,
    (b.notes || '').replace(/,/g,'|'),
    b.created_at,
  ]);

  const csv = [headers, ...rows].map(r => r.join(',')).join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="bookings_${Date.now()}.csv"`);
  res.send(csv);
});

module.exports = router;
