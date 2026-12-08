import { Router } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import {
  createRazorpayOrder,
  paymentsEnabled,
  verifyRazorpaySignature,
} from '../lib/payments.js';

const router = Router();

router.use(requireAuth);

function canPay(user, job) {
  return user.role === 'ADMIN' || job.customer_id === user.id || job.vendor_id === user.id;
}

// Create (or reuse) a Razorpay order for a job. The client then opens Razorpay
// Checkout with { key_id, order_id, amount } and calls /verify on success.
router.post('/razorpay/order', async (req, res) => {
  if (!paymentsEnabled()) {
    return res.status(400).json({ error: 'Payments are not configured on the server' });
  }
  const { job_id } = req.body ?? {};
  if (!job_id) return res.status(400).json({ error: 'job_id is required' });

  const admin = getSupabaseAdmin();
  const { data: job, error } = await admin
    .from('document_jobs')
    .select('*')
    .eq('id', job_id)
    .single();
  if (error || !job) return res.status(404).json({ error: 'Job not found' });
  if (!canPay(req.user, job)) return res.status(403).json({ error: 'Not your document' });
  if (job.payment_status === 'PAID') return res.status(409).json({ error: 'Already paid' });

  // Idempotent: reuse the still-open order instead of creating duplicates
  if (job.payment_order_id) {
    return res.json({
      order_id: job.payment_order_id,
      amount: job.total_charged,
      currency: 'INR',
      key_id: process.env.RAZORPAY_KEY_ID,
    });
  }

  try {
    const order = await createRazorpayOrder({
      amountRupees: job.total_charged,
      receipt: job.id,
    });
    await admin
      .from('document_jobs')
      .update({ payment_order_id: order.id, payment_status: 'PENDING' })
      .eq('id', job.id);
    res.json({
      order_id: order.id,
      amount: job.total_charged,
      currency: 'INR',
      key_id: process.env.RAZORPAY_KEY_ID,
    });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// Verify the checkout signature and mark the job PAID. Generation stays
// blocked (402) until this succeeds.
router.post('/razorpay/verify', async (req, res) => {
  if (!paymentsEnabled()) {
    return res.status(400).json({ error: 'Payments are not configured on the server' });
  }
  const { job_id, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body ?? {};
  if (!job_id || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({
      error: 'job_id, razorpay_order_id, razorpay_payment_id and razorpay_signature are required',
    });
  }

  const admin = getSupabaseAdmin();
  const { data: job, error } = await admin
    .from('document_jobs')
    .select('*')
    .eq('id', job_id)
    .single();
  if (error || !job) return res.status(404).json({ error: 'Job not found' });
  if (!canPay(req.user, job)) return res.status(403).json({ error: 'Not your document' });
  if (job.payment_order_id !== razorpay_order_id) {
    return res.status(400).json({ error: 'Order id does not match this job' });
  }
  if (job.payment_status === 'PAID') return res.json({ ok: true, alreadyPaid: true });

  if (
    !verifyRazorpaySignature({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
    })
  ) {
    return res.status(400).json({ error: 'Signature verification failed' });
  }

  const { error: updateError } = await admin
    .from('document_jobs')
    .update({ payment_status: 'PAID', payment_id: razorpay_payment_id })
    .eq('id', job.id);
  if (updateError) return res.status(500).json({ error: updateError.message });
  res.json({ ok: true });
});

export default router;
