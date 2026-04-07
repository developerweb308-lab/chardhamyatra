// routes/bookings.js — Booking CRUD + enquiry submission
const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { v4: uuidv4 } = require('uuid');
const db = require('../database');
const email = require('../services/email');
const sms = require('../services/sms');
const sheets = require('../services/sheets');

// Generate booking reference
function generateRef() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let ref = 'CD-';
  for (let i = 0; i < 8; i++) ref += chars[Math.floor(Math.random() * chars.length)];
  return ref;
}

// ── POST /api/bookings — Create new booking enquiry ──────────────────────────
router.post('/',
  [
    body('name').trim().notEmpty().withMessage('Name is required'),
    body('email').isEmail().withMessage('Valid email is required'),
    body('phone').trim().notEmpty().withMessage('Phone is required'),
    body('package_name').trim().notEmpty().withMessage('Package is required'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const {
      name, email: pilgrimEmail, phone, city, package_name,
      pilgrims = 1, travel_date, notes,
    } = req.body;

    // Look up package price
    const pkg = db.prepare('SELECT price FROM packages WHERE name LIKE ?')
      .get(`%${package_name.split('(')[0].trim()}%`);

    const ref = generateRef();

    try {
      // Insert booking
      const stmt = db.prepare(`
        INSERT INTO bookings
          (ref, name, email, phone, city, package_name, package_price,
           pilgrims, travel_date, notes, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'enquiry')
      `);
      stmt.run(
        ref, name, pilgrimEmail, phone, city || null,
        package_name, pkg ? pkg.price * 100 : null,
        parseInt(pilgrims) || 1, travel_date || null, notes || null,
      );

      const booking = db.prepare('SELECT * FROM bookings WHERE ref = ?').get(ref);

      // Fire-and-forget notifications
      const notifyAll = async () => {
        let emailOk = false, smsOk = false, sheetsOk = false;

        try {
          await email.sendBookingConfirmation(booking);
          await email.sendAdminNotification(booking);
          emailOk = true;
          db.prepare('UPDATE bookings SET email_sent = 1 WHERE ref = ?').run(ref);
        } catch (err) { console.error('Email error:', err.message); }

        try {
          await sms.sendBookingConfirmationSMS(booking);
          await sms.sendAdminAlertSMS(booking);
          smsOk = true;
          db.prepare('UPDATE bookings SET sms_sent = 1 WHERE ref = ?').run(ref);
        } catch (err) { console.error('SMS error:', err.message); }

        try {
          await sheets.appendBookingToSheet(booking);
          sheetsOk = true;
          db.prepare('UPDATE bookings SET sheets_synced = 1 WHERE ref = ?').run(ref);
        } catch (err) { console.error('Sheets error:', err.message); }

        console.log(`✅ Booking ${ref} | email:${emailOk} sms:${smsOk} sheets:${sheetsOk}`);
      };

      notifyAll(); // non-blocking

      res.status(201).json({
        success: true,
        message: 'Booking enquiry received successfully',
        data: {
          ref,
          name,
          package_name,
          status: 'enquiry',
          estimated_price: pkg ? pkg.price : null,
        },
      });
    } catch (err) {
      console.error('Booking create error:', err);
      if (err.message?.includes('UNIQUE constraint')) {
        // Retry with new ref (very unlikely collision)
        return res.status(500).json({ success: false, message: 'Please try again' });
      }
      res.status(500).json({ success: false, message: 'Server error creating booking' });
    }
  }
);

// ── GET /api/bookings/:ref — Get booking by reference ───────────────────────
router.get('/:ref', (req, res) => {
  const booking = db.prepare(`
    SELECT ref, name, email, phone, package_name, pilgrims, travel_date,
           status, payment_status, amount_paid, created_at
    FROM bookings WHERE ref = ?
  `).get(req.params.ref.toUpperCase());

  if (!booking) {
    return res.status(404).json({ success: false, message: 'Booking not found' });
  }
  res.json({ success: true, data: booking });
});

// ── POST /api/bookings/:ref/cancel — Cancel a booking ───────────────────────
router.post('/:ref/cancel', (req, res) => {
  const { reason } = req.body;
  const booking = db.prepare('SELECT * FROM bookings WHERE ref = ?')
    .get(req.params.ref.toUpperCase());

  if (!booking) return res.status(404).json({ success: false, message: 'Not found' });
  if (booking.status === 'cancelled') {
    return res.status(400).json({ success: false, message: 'Already cancelled' });
  }

  db.prepare("UPDATE bookings SET status = 'cancelled', notes = ? WHERE ref = ?")
    .run(`CANCELLED: ${reason || 'User request'} | ${booking.notes || ''}`, booking.ref);

  res.json({ success: true, message: 'Booking cancelled' });
});

module.exports = router;
