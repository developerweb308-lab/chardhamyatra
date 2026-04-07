// services/sheets.js — Google Sheets sync via googleapis
const { google } = require('googleapis');

const SHEET_NAME = 'Bookings';
const HEADERS = [
  'Booking Ref', 'Name', 'Email', 'Phone', 'City',
  'Package', 'Pilgrims', 'Travel Date', 'Price (₹)',
  'Status', 'Payment Status', 'Amount Paid (₹)',
  'Notes', 'Email Sent', 'SMS Sent', 'Created At',
];

function getAuth() {
  if (!process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !process.env.GOOGLE_PRIVATE_KEY) {
    return null;
  }
  return new google.auth.JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

async function getSheets() {
  const auth = getAuth();
  if (!auth) return null;
  return google.sheets({ version: 'v4', auth });
}

async function ensureHeaderRow(sheets) {
  const sheetId = process.env.GOOGLE_SHEET_ID;
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: sheetId,
      range: `${SHEET_NAME}!A1:P1`,
    });
    if (!res.data.values || res.data.values.length === 0) {
      await sheets.spreadsheets.values.update({
        spreadsheetId: sheetId,
        range: `${SHEET_NAME}!A1`,
        valueInputOption: 'RAW',
        requestBody: { values: [HEADERS] },
      });
      // Bold the header row
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: sheetId,
        requestBody: {
          requests: [{
            repeatCell: {
              range: { sheetId: 0, startRowIndex: 0, endRowIndex: 1 },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.17, green: 0.09, blue: 0.06 },
                  textFormat: { bold: true, foregroundColor: { red: 0.94, green: 0.75, blue: 0.09 } },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          }],
        },
      });
    }
  } catch (err) {
    console.error('Sheets header error:', err.message);
  }
}

async function appendBookingToSheet(booking) {
  const sheets = await getSheets();
  if (!sheets) {
    console.log('📊 [SHEETS MOCK] Would append booking:', booking.ref);
    return { mock: true };
  }

  const sheetId = process.env.GOOGLE_SHEET_ID;
  await ensureHeaderRow(sheets);

  const row = [
    booking.ref,
    booking.name,
    booking.email,
    booking.phone,
    booking.city || '',
    booking.package_name,
    booking.pilgrims,
    booking.travel_date || '',
    booking.package_price ? (booking.package_price / 100) : '',
    booking.status,
    booking.payment_status,
    booking.amount_paid ? (booking.amount_paid / 100) : 0,
    booking.notes || '',
    booking.email_sent ? 'Yes' : 'No',
    booking.sms_sent ? 'Yes' : 'No',
    booking.created_at || new Date().toISOString(),
  ];

  const result = await sheets.spreadsheets.values.append({
    spreadsheetId: sheetId,
    range: `${SHEET_NAME}!A:P`,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: [row] },
  });

  return result.data;
}

async function updateBookingInSheet(ref, updates) {
  const sheets = await getSheets();
  if (!sheets) {
    console.log('📊 [SHEETS MOCK] Would update booking:', ref, updates);
    return { mock: true };
  }

  const sheetId = process.env.GOOGLE_SHEET_ID;

  // Find the row with matching ref
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range: `${SHEET_NAME}!A:A`,
  });

  const rows = res.data.values || [];
  const rowIndex = rows.findIndex(r => r[0] === ref);
  if (rowIndex === -1) return null;

  const rowNum = rowIndex + 1;

  // Update status columns (J=status, K=payment_status, L=amount_paid)
  const updateCells = [];
  if (updates.status) updateCells.push({ range: `${SHEET_NAME}!J${rowNum}`, values: [[updates.status]] });
  if (updates.payment_status) updateCells.push({ range: `${SHEET_NAME}!K${rowNum}`, values: [[updates.payment_status]] });
  if (updates.amount_paid !== undefined) updateCells.push({
    range: `${SHEET_NAME}!L${rowNum}`,
    values: [[updates.amount_paid / 100]],
  });

  if (updateCells.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: sheetId,
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data: updateCells,
      },
    });
  }
  return { updated: true };
}

async function syncAllBookings(bookings) {
  const sheets = await getSheets();
  if (!sheets) {
    console.log('📊 [SHEETS MOCK] Would sync', bookings.length, 'bookings');
    return { mock: true };
  }

  const sheetId = process.env.GOOGLE_SHEET_ID;
  await ensureHeaderRow(sheets);

  // Clear existing data (keep header)
  await sheets.spreadsheets.values.clear({
    spreadsheetId: sheetId,
    range: `${SHEET_NAME}!A2:P`,
  });

  if (bookings.length === 0) return { synced: 0 };

  const rows = bookings.map(b => [
    b.ref, b.name, b.email, b.phone, b.city || '',
    b.package_name, b.pilgrims, b.travel_date || '',
    b.package_price ? b.package_price / 100 : '',
    b.status, b.payment_status,
    b.amount_paid ? b.amount_paid / 100 : 0,
    b.notes || '',
    b.email_sent ? 'Yes' : 'No',
    b.sms_sent ? 'Yes' : 'No',
    b.created_at,
  ]);

  await sheets.spreadsheets.values.append({
    spreadsheetId: sheetId,
    range: `${SHEET_NAME}!A2`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: rows },
  });

  return { synced: rows.length };
}

module.exports = {
  appendBookingToSheet,
  updateBookingInSheet,
  syncAllBookings,
};
