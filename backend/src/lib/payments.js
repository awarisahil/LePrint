import crypto from 'node:crypto';

// Razorpay is OPTIONAL: with no keys configured the platform stays in mock mode
// (jobs default to payment_status = 'PAID' and generation works without payment).
export function paymentsEnabled() {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

function authHeader() {
  return (
    'Basic ' +
    Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')
  );
}

// Creates a Razorpay order for a job. Amounts are in paise (INR * 100).
export async function createRazorpayOrder({ amountRupees, receipt }) {
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authHeader() },
    body: JSON.stringify({
      amount: Math.round(Number(amountRupees) * 100),
      currency: 'INR',
      receipt,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.error?.description || `Razorpay order failed (HTTP ${res.status})`);
  }
  return body; // { id, amount, currency, ... }
}

// Verifies the checkout signature: HMAC-SHA256 of "{order_id}|{payment_id}"
// with the key secret, base64-encoded.
export function verifyRazorpaySignature({ orderId, paymentId, signature }) {
  const expected = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
