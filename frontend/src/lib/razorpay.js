import { apiFetch } from './api';

function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

// Full client-side payment flow: create order -> open Razorpay Checkout ->
// verify signature on success. Resolves when the job is marked PAID.
// Throws Error('Payments are not configured on the server') when the backend
// runs in mock mode — callers should fall back to generating without payment.
export async function payForJob(job) {
  const order = await apiFetch('/api/payments/razorpay/order', {
    method: 'POST',
    body: JSON.stringify({ job_id: job.id }),
  });

  const loaded = await loadRazorpayScript();
  if (!loaded) throw new Error('Could not load Razorpay checkout (check your network)');

  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay({
      key: order.key_id,
      order_id: order.order_id,
      amount: Math.round(Number(order.amount) * 100), // paise
      currency: order.currency,
      name: 'PDF Generator Platform',
      theme: { color: '#2563eb' },
      handler: async (response) => {
        try {
          await apiFetch('/api/payments/razorpay/verify', {
            method: 'POST',
            body: JSON.stringify({
              job_id: job.id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            }),
          });
          resolve();
        } catch (err) {
          reject(err);
        }
      },
      modal: { ondismiss: () => reject(new Error('Payment cancelled')) },
    });
    rzp.on('payment.failed', (resp) => {
      reject(new Error(resp?.error?.description || 'Payment failed'));
    });
    rzp.open();
  });
}
