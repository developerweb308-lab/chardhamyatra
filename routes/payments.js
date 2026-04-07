// routes/payments.js — Razorpay payment integration
const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../database');
const email = require('../services/email');
const sms = require('../services/sms');
const sheets = require('../services/sheets');

function getRazorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return null;
  const Razorpay = require('razorpay');
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
}

// ── POST /api/payments/create-order ─────────────────────────────────────────
// Creates a Razorpay order for a booking
router.post('/create-order', async (req, res) => {
  const { booking_ref, amount_override } = req.body;

  if (!booking_ref) {
    return res.status(400).json({ success: false, message: 'booking_ref is required' });
  }

  const booking = db.prepare('SELECT * FROM bookings WHERE ref = ?')
    .get(booking_ref.toUpperCase());

  if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
  if (booking.payment_status === 'paid') {
    return res.status(400).json({ success: false, message: 'Booking already paid' });
  }

  // Amount in paise (INR × 100)
  // Allow partial advance payment (default 20% advance) or full amount
  const totalAmount = booking.package_price || 3299900; // fallback
  const advanceAmount = amount_override
    ? parseInt(amount_override) * 100
    : Math.round(totalAmount * 0.20); // 20% advance

  const razorpay = getRazorpay();
  if (!razorpay) {
    // Mock response for development without keys
    const mockOrderId = 'order_mock_' + Date.now();
    db.prepare('UPDATE bookings SET razorpay_order_id = ? WHERE ref = ?')
      .run(mockOrderId, booking.ref);
    db.prepare('INSERT INTO payments (booking_ref, razorpay_order_id, amount, status) VALUES (?,?,?,?)')
      .run(booking.ref, mockOrderId, advanceAmount, 'created');

    return res.json({
      success: true,
      mock: true,
      order: { id: mockOrderId, amount: advanceAmount, currency: 'INR' },
      key_id: 'rzp_test_mock',
      booking: { ref: booking.ref, name: booking.name, email: booking.email, phone: booking.phone },
    });
  }

  try {
    const order = await razorpay.orders.create({
      amount: advanceAmount,
      currency: 'INR',
      receipt: booking.ref,
      notes: { booking_ref: booking.ref, package: booking.package_name, pilgrim: booking.name },
    });

    // Store order ID
    db.prepare('UPDATE bookings SET razorpay_order_id = ? WHERE ref = ?')
      .run(order.id, booking.ref);
    db.prepare('INSERT INTO payments (booking_ref, razorpay_order_id, amount, status) VALUES (?,?,?,?)')
      .run(booking.ref, order.id, order.amount, 'created');

    res.json({
      success: true,
      order,
      key_id: process.env.RAZORPAY_KEY_ID,
      booking: {
        ref: booking.ref,
        name: booking.name,
        email: booking.email,
        phone: booking.phone,
        package_name: booking.package_name,
      },
    });
  } catch (err) {
    console.error('Razorpay order error:', err);
    res.status(500).json({ success: false, message: 'Payment gateway error' });
  }
});

// ── POST /api/payments/verify ────────────────────────────────────────────────
// Verifies Razorpay payment signature and confirms booking
router.post('/verify', async (req, res) => {
  const {
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    booking_ref,
  } = req.body;

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ success: false, message: 'Missing payment details' });
  }

  // Verify signature
  const secret = process.env.RAZORPAY_KEY_SECRET || 'mock_secret';
  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  // In mock mode, skip signature check
  const isMock = razorpay_order_id.startsWith('order_mock_');
  const isValid = isMock || expectedSignature === razorpay_signature;

  if (!isValid) {
    return res.status(400).json({ success: false, message: 'Payment verification failed' });
  }

  // Get payment amount from Razorpay or payment record
  let paymentAmount = 0;
  const paymentRecord = db.prepare('SELECT amount FROM payments WHERE razorpay_order_id = ?')
    .get(razorpay_order_id);
  if (paymentRecord) paymentAmount = paymentRecord.amount;

  // Try fetching actual payment details from Razorpay
  const razorpay = getRazorpay();
  let method = 'online';
  if (razorpay && !isMock) {
    try {
      const paymentDetails = await razorpay.payments.fetch(razorpay_payment_id);
      paymentAmount = paymentDetails.amount;
      method = paymentDetails.method;
    } catch { /* use stored amount */ }
  }

  // Update booking
  const ref = booking_ref || db.prepare('SELECT booking_ref FROM payments WHERE razorpay_order_id = ?')
    .get(razorpay_order_id)?.booking_ref;

  if (!ref) return res.status(400).json({ success: false, message: 'Booking not found' });

  db.prepare(`
    UPDATE bookings SET
      status = 'paid',
      payment_status = 'paid',
      razorpay_payment_id = ?,
      amount_paid = ?
    WHERE ref = ?
  `).run(razorpay_payment_id, paymentAmount, ref);

  db.prepare(`
    UPDATE payments SET
      razorpay_payment_id = ?,
      razorpay_signature = ?,
      status = 'captured',
      method = ?
    WHERE razorpay_order_id = ?
  `).run(razorpay_payment_id, razorpay_signature, method, razorpay_order_id);

  const booking = db.prepare('SELECT * FROM bookings WHERE ref = ?').get(ref);
  const payment = { razorpay_payment_id, amount: paymentAmount, method };

  // Send confirmations
  Promise.allSettled([
    email.sendPaymentConfirmation(booking, payment),
    sms.sendPaymentSuccessSMS(booking, paymentAmount),
    sheets.updateBookingInSheet(ref, { status: 'paid', payment_status: 'paid', amount_paid: paymentAmount }),
  ]).then(results => {
    results.forEach((r, i) => {
      if (r.status === 'rejected') console.error(`Post-payment notify [${i}]:`, r.reason?.message);
    });
  });

  res.json({
    success: true,
    message: 'Payment verified and booking confirmed!',
    data: { ref, payment_id: razorpay_payment_id, amount: paymentAmount / 100, status: 'paid' },
  });
});

// ── POST /api/payments/webhook ───────────────────────────────────────────────
// Razorpay webhook for async payment events
router.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (webhookSecret) {
    const signature = req.headers['x-razorpay-signature'];
    const expectedSig = crypto
      .createHmac('sha256', webhookSecret)
      .update(req.body)
      .digest('hex');
    if (signature !== expectedSig) {
      return res.status(400).json({ error: 'Invalid webhook signature' });
    }
  }

  const event = JSON.parse(req.body);
  console.log('🔔 Razorpay webhook:', event.event);

  if (event.event === 'payment.captured') {
    const p = event.payload.payment.entity;
    const ref = p.notes?.booking_ref;
    if (ref) {
      db.prepare("UPDATE bookings SET payment_status='paid', razorpay_payment_id=?, amount_paid=? WHERE ref=?")
        .run(p.id, p.amount, ref);
    }
  }

  if (event.event === 'refund.created') {
    const r = event.payload.refund.entity;
    db.prepare("UPDATE payments SET status='refunded' WHERE razorpay_payment_id=?").run(r.payment_id);
    db.prepare("UPDATE bookings SET payment_status='refunded' WHERE razorpay_payment_id=?").run(r.payment_id);
  }

  res.json({ received: true });
});

module.exports = router;
