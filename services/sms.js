// services/sms.js — Twilio SMS notifications
let twilioClient = null;

function getClient() {
  if (!twilioClient && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
    const twilio = require('twilio');
    twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
  }
  return twilioClient;
}

function formatPhone(phone) {
  // Normalize Indian mobile numbers to E.164
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) return '+' + digits;
  if (digits.length === 10) return '+91' + digits;
  return '+' + digits;
}

// ── SMS Templates ────────────────────────────────────────────────────────────

const smsTemplates = {
  bookingConfirmed: (booking) =>
    `🙏 Jai Badri Vishal! Dear ${booking.name}, your Char Dham Yatra enquiry is confirmed.\n\nRef: ${booking.ref}\nPackage: ${booking.package_name}\nDate: ${booking.travel_date || 'TBD'}\n\nOur team will call you within 24 hrs.\nQueries: +91-98765-43210\n\nॐ नमः शिवाय 🙏`,

  paymentSuccess: (booking, amount) =>
    `✅ Payment confirmed! Dear ${booking.name}, ₹${amount.toLocaleString('en-IN')} received for ${booking.ref}.\n\nYour ${booking.package_name} is CONFIRMED!\nTravel Date: ${booking.travel_date}\n\nHappy Yatra! 🙏\nChar Dham Yatra Team`,

  reminderBeforeTrip: (booking, daysLeft) =>
    `🏔️ Yatra Reminder! Dear ${booking.name}, your Char Dham Yatra starts in ${daysLeft} days!\n\nRef: ${booking.ref} | ${booking.package_name}\n\nPlease ensure you have all documents ready. Call us: +91-98765-43210\n\nJai Shri Badri Vishal! 🙏`,

  adminAlert: (booking) =>
    `🔔 NEW BOOKING: ${booking.ref}\nName: ${booking.name}\nPhone: ${booking.phone}\nPackage: ${booking.package_name}\nDate: ${booking.travel_date || 'TBD'}\nPilgrims: ${booking.pilgrims}`,
};

// ── SEND FUNCTIONS ───────────────────────────────────────────────────────────

async function sendSMS(to, message) {
  const client = getClient();
  if (!client) {
    console.log(`📱 [SMS MOCK] To: ${to}\nMessage: ${message}\n`);
    return { mock: true, to, message };
  }
  return client.messages.create({
    body: message,
    from: process.env.TWILIO_PHONE_NUMBER,
    to: formatPhone(to),
  });
}

async function sendBookingConfirmationSMS(booking) {
  return sendSMS(booking.phone, smsTemplates.bookingConfirmed(booking));
}

async function sendPaymentSuccessSMS(booking, amountInPaise) {
  const amountINR = amountInPaise / 100;
  return sendSMS(booking.phone, smsTemplates.paymentSuccess(booking, amountINR));
}

async function sendAdminAlertSMS(booking) {
  const adminPhone = process.env.ADMIN_PHONE;
  if (!adminPhone) {
    console.log('📱 [SMS MOCK] No ADMIN_PHONE configured');
    return { mock: true };
  }
  return sendSMS(adminPhone, smsTemplates.adminAlert(booking));
}

async function sendReminderSMS(booking, daysLeft) {
  return sendSMS(booking.phone, smsTemplates.reminderBeforeTrip(booking, daysLeft));
}

module.exports = {
  sendBookingConfirmationSMS,
  sendPaymentSuccessSMS,
  sendAdminAlertSMS,
  sendReminderSMS,
  sendSMS,
};
