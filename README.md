# 🕉️ Char Dham Yatra — Full Stack Backend

A production-ready Node.js/Express backend for the Char Dham Yatra travel website, featuring Razorpay payments, email & SMS notifications, Google Sheets sync, and a complete admin dashboard.

---

## 📁 Project Structure

```
chardham-backend/
├── server.js               ← Express app entry point
├── database.js             ← SQLite schema, seeds, connection
├── package.json
├── .env.example            ← Copy to .env and fill in values
│
├── routes/
│   ├── bookings.js         ← POST/GET booking enquiries
│   ├── admin.js            ← JWT-protected admin CRUD
│   └── payments.js         ← Razorpay order + verify + webhook
│
├── services/
│   ├── email.js            ← Nodemailer confirmation emails
│   ├── sms.js              ← Twilio SMS notifications
│   └── sheets.js           ← Google Sheets API sync
│
└── admin-dashboard/
    └── index.html          ← Full admin SPA (served at /admin)
```

---

## 🚀 Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
# Edit .env with your API keys
```

### 3. Start Server
```bash
npm start          # production
npm run dev        # development (with nodemon auto-reload)
```

The server starts at **http://localhost:5000**
Admin dashboard at **http://localhost:5000/admin**

---

## 🔌 API Endpoints

### Public Routes

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Server & service health check |
| GET | `/api/packages` | List all active packages |
| POST | `/api/bookings` | Submit booking enquiry |
| GET | `/api/bookings/:ref` | Get booking status by reference |
| POST | `/api/bookings/:ref/cancel` | Cancel a booking |
| POST | `/api/payments/create-order` | Create Razorpay payment order |
| POST | `/api/payments/verify` | Verify payment & confirm booking |
| POST | `/api/payments/webhook` | Razorpay webhook handler |

### Admin Routes (JWT Protected)

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/admin/login` | Get JWT token |
| GET | `/api/admin/dashboard` | Stats + recent bookings |
| GET | `/api/admin/bookings` | All bookings with filters |
| GET | `/api/admin/bookings/:ref` | Single booking detail |
| PATCH | `/api/admin/bookings/:ref` | Update booking |
| POST | `/api/admin/bookings/:ref/confirm` | Confirm + SMS pilgrim |
| DELETE | `/api/admin/bookings/:ref` | Cancel booking |
| GET | `/api/admin/packages` | All packages |
| PATCH | `/api/admin/packages/:id` | Update package |
| POST | `/api/admin/sheets/sync` | Full Google Sheets sync |
| POST | `/api/admin/sms/broadcast` | Bulk SMS to pilgrims |
| GET | `/api/admin/export/csv` | Download bookings CSV |

---

## 🔧 Connecting to Frontend

In your `index.html`, replace the `submitBooking` function to call the real API:

```javascript
async function submitBooking(e) {
  e.preventDefault();
  const body = {
    name:         document.getElementById('f-name').value,
    email:        document.getElementById('f-email').value,
    phone:        document.getElementById('f-phone').value,
    package_name: document.getElementById('f-package').value,
    pilgrims:     document.getElementById('f-pilgrims').value,
    travel_date:  document.getElementById('f-date').value,
    city:         document.getElementById('f-city').value,
    notes:        document.getElementById('f-notes').value,
  };

  const res = await fetch('http://localhost:5000/api/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();

  if (data.success) {
    document.getElementById('formSuccess').style.display = 'block';
    document.getElementById('bookingRef').textContent = 'Ref: ' + data.data.ref;
    document.getElementById('bookingForm').reset();
  }
}
```

### Razorpay Payment Button
```javascript
async function initPayment(bookingRef) {
  // 1. Create order
  const { order, key_id, booking } = await fetch('/api/payments/create-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ booking_ref: bookingRef }),
  }).then(r => r.json());

  // 2. Open Razorpay checkout
  const rzp = new Razorpay({
    key: key_id,
    order_id: order.id,
    amount: order.amount,
    currency: 'INR',
    name: 'Char Dham Yatra',
    description: booking.package_name,
    prefill: { name: booking.name, email: booking.email, contact: booking.phone },
    handler: async function(response) {
      // 3. Verify payment
      const verify = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...response, booking_ref: bookingRef }),
      }).then(r => r.json());
      if (verify.success) alert('🙏 Payment confirmed! Ref: ' + verify.data.ref);
    },
  });
  rzp.open();
}
```
Add Razorpay checkout script to your HTML:
```html
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
```

---

## 📧 Email Setup (Gmail)

1. Enable 2-Factor Authentication on your Google account
2. Go to **Google Account → Security → App passwords**
3. Create an app password for "Mail"
4. Use that 16-character password as `SMTP_PASS` in `.env`

---

## 📱 Twilio SMS Setup

1. Sign up at [twilio.com](https://twilio.com)
2. Get a free phone number
3. Copy **Account SID**, **Auth Token**, and **Phone Number** to `.env`
4. Add `ADMIN_PHONE` in `.env` to receive admin alerts

---

## 📊 Google Sheets Setup

1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Create a project → Enable **Google Sheets API**
3. Create a **Service Account** → Download JSON key
4. Copy `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL`
5. Copy `private_key` → `GOOGLE_PRIVATE_KEY`
6. Create a Google Spreadsheet, add a sheet named **Bookings**
7. **Share** the spreadsheet with the service account email (Editor access)
8. Copy the Spreadsheet ID from the URL → `GOOGLE_SHEET_ID`

---

## 💳 Razorpay Setup

1. Sign up at [razorpay.com](https://razorpay.com)
2. Go to **Settings → API Keys** → Generate test keys
3. Copy **Key ID** and **Key Secret** to `.env`
4. For webhooks: add `http://yourdomain.com/api/payments/webhook` in Razorpay dashboard

---

## 🔐 Admin Dashboard

Access at: `http://localhost:5000/admin`

Default credentials (change in `.env`):
- Email: `admin@chardham.in`
- Password: `Admin@CharDham2025`

### Features:
- 📊 **Dashboard** — Live stats, charts, recent bookings
- 📋 **Bookings** — Search, filter, confirm, cancel, view details
- 🏔️ **Packages** — Activate/deactivate packages
- 📱 **SMS Broadcast** — Send bulk SMS to filtered pilgrim groups
- 📊 **Google Sheets** — One-click full sync
- ⬇️ **CSV Export** — Download all bookings as CSV

---

## 🛡️ Security Features

- Helmet.js security headers
- CORS configured for frontend URL only
- Rate limiting: 100 req/15min (API), 10 req/hr (booking submission)
- JWT authentication for all admin endpoints
- Bcrypt password hashing
- Razorpay signature verification
- SQL injection prevention via parameterised queries

---

## 📦 Database Schema

- **bookings** — Core booking records with status tracking
- **packages** — Travel packages with pricing
- **payments** — Razorpay payment records
- **enquiries** — AI chat enquiry logs
- **admins** — Admin user accounts

Database file: `chardham.db` (auto-created on first run)

---

## 🚢 Production Deployment

```bash
# Set NODE_ENV
NODE_ENV=production

# Use a process manager
npm install -g pm2
pm2 start server.js --name chardham-backend
pm2 save
pm2 startup

# Nginx reverse proxy
# proxy_pass http://localhost:5000;

# SSL with Certbot
certbot --nginx -d api.chardhamyatra.in
```

---

*ॐ नमः शिवाय 🙏 — May every pilgrim's journey be blessed*
