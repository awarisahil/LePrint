import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { requireAuth, requireRole } from './middleware/auth.js';
import jobRoutes from './routes/jobs.js';
import vendorRoutes from './routes/vendor.js';
import adminRoutes from './routes/admin.js';
import paymentsRoutes from './routes/payments.js';

const app = express();

// Security headers
app.use(helmet());

// CORS: set CORS_ORIGIN (comma-separated) in production to your real frontend origin(s).
const corsOrigins = (process.env.CORS_ORIGIN ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
app.use(cors(corsOrigins.length ? { origin: corsOrigins } : {}));

app.use(express.json());

// Rate limits: generous global allowance, tight limits on expensive/mutating routes
app.use(
  '/api',
  rateLimit({ windowMs: 60_000, max: 180, standardHeaders: true, legacyHeaders: false })
);
const writeLimiter = (max) =>
  rateLimit({
    windowMs: 60_000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests — slow down and try again in a minute' },
  });

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'pdf-platform-backend' });
});

// Identity check: proves the backend can verify callers and read their role.
// Later slices (job generation, downloads) build on requireAuth/requireRole.
app.get('/api/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.get('/api/admin-only-ping', requireAuth, requireRole('ADMIN'), (_req, res) => {
  res.json({ pong: true });
});

app.use('/api/jobs', writeLimiter(30), jobRoutes);
app.use('/api/vendor', vendorRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/payments', writeLimiter(20), paymentsRoutes);

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
});
