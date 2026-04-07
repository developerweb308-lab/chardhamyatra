// services/email.js — Nodemailer email service
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.SMTP_PORT) || 587,
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// ── HTML Email Templates ────────────────────────────────────────────────────

const baseTemplate = (content) => `
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>
  body { margin:0; padding:0; background:#f5efe6; font-family: Georgia, serif; }
  .wrapper { max-width:600px; margin:0 auto; background:#fff; }
  .header { background:#2C1810; padding:32px 40px; text-align:center; }
  .header h1 { color:#F0C040; font-size:24px; margin:0 0 6px; letter-spacing:2px; }
  .header p { color:rgba(253,246,227,0.7); font-size:13px; margin:0; }
  .body { padding:40px; }
  .ref-box { background:#FDF6E3; border:1px solid #D4A017; border-radius:4px;
             padding:16px 20px; margin:24px 0; text-align:center; }
  .ref-box .ref { font-size:22px; font-weight:bold; color:#C94E0D; letter-spacing:3px; }
  .ref-box .ref-label { font-size:11px; color:#8B5E3C; text-transform:uppercase;
                         letter-spacing:1px; margin-bottom:6px; }
  .details-table { width:100%; border-collapse:collapse; margin:20px 0; }
  .details-table td { padding:10px 14px; border-bottom:1px solid #f0e8d8; font-size:14px; }
  .details-table td:first-child { color:#8B5E3C; font-size:12px; text-transform:uppercase;
                                   letter-spacing:0.5px; width:35%; }
  .details-table td:last-child { color:#2C1810; font-weight:500; }
  .highlight { background:#fff8ee; }
  .cta { display:block; text-align:center; margin:28px 0; }
  .cta a { background:#E8621A; color:#fff; padding:14px 36px; border-radius:3px;
            text-decoration:none; font-size:14px; letter-spacing:1px;
            font-family:Arial,sans-serif; }
  .footer-strip { background:#2C1810; padding:24px 40px; text-align:center; }
  .footer-strip p { color:rgba(253,246,227,0.5); font-size:12px; margin:4px 0; }
  .mantra { color:#D4A017; font-size:16px; margin-bottom:8px !important; }
  h2 { color:#2C1810; font-size:20px; margin-bottom:6px; }
  p { color:#5A3A28; font-size:15px; line-height:1.7; }
  .info-box { background:#f0f7f0; border-left:3px solid #6B7C5C; padding:14px 18px;
              border-radius:0 3px 3px 0; margin:20px 0; font-size:13px; color:#3a5a3a; }
</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <h1>🕉️ CHAR DHAM YATRA</h1>
    <p>Sacred Himalayan Pilgrimage</p>
  </div>
  <div class="body">${content}</div>
  <div class="footer-strip">
    <p class="mantra">ॐ नमः शिवाय 🙏</p>
    <p>Char Dham Yatra | Dehradun, Uttarakhand | +91 98765 43210</p>
    <p>© ${new Date().getFullYear()} CharDhamYatra.in — All Rights Reserved</p>
  </div>
</div>
</body>
</html>`;

// ── TEMPLATES ───────────────────────────────────────────────────────────────

const bookingConfirmationTemplate = (booking) => baseTemplate(`
  <h2>Jai Badri Vishal! Your Enquiry is Confirmed 🙏</h2>
  <p>Dear <strong>${booking.name}</strong>,</p>
  <p>Thank you for choosing Char Dham Yatra. We have received your pilgrimage enquiry and our team will contact you within <strong>24 hours</strong> to complete your booking and discuss further details.</p>

  <div class="ref-box">
    <div class="ref-label">Your Booking Reference</div>
    <div class="ref">${booking.ref}</div>
    <div style="font-size:12px;color:#8B5E3C;margin-top:6px">Please save this for all future correspondence</div>
  </div>

  <h3 style="color:#2C1810;font-size:16px;margin-bottom:0">Booking Summary</h3>
  <table class="details-table">
    <tr class="highlight"><td>Package</td><td>${booking.package_name}</td></tr>
    <tr><td>Pilgrims</td><td>${booking.pilgrims} person(s)</td></tr>
    <tr class="highlight"><td>Travel Date</td><td>${booking.travel_date || 'To be confirmed'}</td></tr>
    <tr><td>Departure City</td><td>${booking.city || 'To be confirmed'}</td></tr>
    <tr class="highlight"><td>Base Price</td><td>₹${booking.package_price?.toLocaleString('en-IN') || 'As per package'}</td></tr>
    <tr><td>Status</td><td>✅ Enquiry Received</td></tr>
  </table>

  <div class="info-box">
    <strong>📋 Next Steps:</strong><br/>
    1. Our team will call you within 24 hours<br/>
    2. We'll confirm availability and finalize your itinerary<br/>
    3. Pay a 20% advance to secure your booking<br/>
    4. Receive your complete tour documents 7 days before departure
  </div>

  <p>If you have any urgent queries, please call us at <strong>+91 98765 43210</strong> or reply to this email.</p>

  <div class="cta">
    <a href="https://chardhamyatra.in/booking-status?ref=${booking.ref}">Track Your Booking</a>
  </div>

  <p style="font-size:13px;color:#8B5E3C;text-align:center;font-style:italic">
    "The journey of a thousand miles begins with a single step — and yours begins today."
  </p>
`);

const paymentSuccessTemplate = (booking, payment) => baseTemplate(`
  <h2>Payment Confirmed — Your Yatra is Secured! 🙏</h2>
  <p>Dear <strong>${booking.name}</strong>,</p>
  <p>We have received your payment successfully. Your sacred journey to the Char Dhams is now confirmed. May Lord Badri Vishal and Bholenath bless your yatra!</p>

  <div class="ref-box">
    <div class="ref-label">Booking Reference</div>
    <div class="ref">${booking.ref}</div>
    <div style="font-size:12px;color:#6B7C5C;margin-top:6px">✅ Payment Successful</div>
  </div>

  <table class="details-table">
    <tr class="highlight"><td>Package</td><td>${booking.package_name}</td></tr>
    <tr><td>Travel Date</td><td>${booking.travel_date}</td></tr>
    <tr class="highlight"><td>Amount Paid</td><td><strong>₹${(payment.amount/100).toLocaleString('en-IN')}</strong></td></tr>
    <tr><td>Payment ID</td><td style="font-size:12px">${payment.razorpay_payment_id}</td></tr>
    <tr class="highlight"><td>Payment Method</td><td>${payment.method || 'Online'}</td></tr>
    <tr><td>Status</td><td>🟢 Confirmed & Paid</td></tr>
  </table>

  <div class="info-box" style="background:#fff8ee;border-color:#E8621A">
    <strong>🎒 Prepare for Your Journey:</strong><br/>
    Your complete tour kit (packing list, route map, emergency contacts) will be emailed 7 days before departure.
  </div>

  <div class="cta"><a href="https://chardhamyatra.in/my-booking?ref=${booking.ref}">View Full Itinerary</a></div>
`);

const adminNotificationTemplate = (booking) => baseTemplate(`
  <h2>🔔 New Booking Enquiry Received</h2>
  <p>A new pilgrimage enquiry has been submitted on the website.</p>
  <table class="details-table">
    <tr class="highlight"><td>Reference</td><td><strong>${booking.ref}</strong></td></tr>
    <tr><td>Pilgrim Name</td><td>${booking.name}</td></tr>
    <tr class="highlight"><td>Phone</td><td>${booking.phone}</td></tr>
    <tr><td>Email</td><td>${booking.email}</td></tr>
    <tr class="highlight"><td>Package</td><td>${booking.package_name}</td></tr>
    <tr><td>Pilgrims</td><td>${booking.pilgrims}</td></tr>
    <tr class="highlight"><td>Travel Date</td><td>${booking.travel_date || 'Not specified'}</td></tr>
    <tr><td>City</td><td>${booking.city || 'Not specified'}</td></tr>
    <tr class="highlight"><td>Notes</td><td>${booking.notes || '—'}</td></tr>
    <tr><td>Submitted At</td><td>${new Date().toLocaleString('en-IN')}</td></tr>
  </table>
  <div class="cta"><a href="https://chardhamyatra.in/admin/bookings/${booking.ref}">View in Admin Dashboard</a></div>
`);

// ── EMAIL SEND FUNCTIONS ─────────────────────────────────────────────────────

async function sendBookingConfirmation(booking) {
  if (!process.env.SMTP_USER) {
    console.log('📧 [EMAIL MOCK] Booking confirmation would be sent to:', booking.email);
    return { mock: true };
  }
  return transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to: booking.email,
    subject: `🙏 Booking Confirmed — ${booking.ref} | Char Dham Yatra`,
    html: bookingConfirmationTemplate(booking),
  });
}

async function sendPaymentConfirmation(booking, payment) {
  if (!process.env.SMTP_USER) {
    console.log('📧 [EMAIL MOCK] Payment confirmation would be sent to:', booking.email);
    return { mock: true };
  }
  return transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to: booking.email,
    subject: `✅ Payment Received — ${booking.ref} | Your Yatra is Confirmed!`,
    html: paymentSuccessTemplate(booking, payment),
  });
}

async function sendAdminNotification(booking) {
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!process.env.SMTP_USER || !adminEmail) {
    console.log('📧 [EMAIL MOCK] Admin notification would be sent to:', adminEmail);
    return { mock: true };
  }
  return transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to: adminEmail,
    subject: `🔔 New Booking: ${booking.ref} — ${booking.name} (${booking.package_name})`,
    html: adminNotificationTemplate(booking),
  });
}

async function verifyConnection() {
  if (!process.env.SMTP_USER) return false;
  try {
    await transporter.verify();
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  sendBookingConfirmation,
  sendPaymentConfirmation,
  sendAdminNotification,
  verifyConnection,
};
