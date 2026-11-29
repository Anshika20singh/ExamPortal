const rateLimit = require('express-rate-limit');

const positiveInteger = (value, fallback) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const createRateLimiter = ({ windowMs, max, event }) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({
        success: false,
        message: 'Too many requests. Please try again later.',
        code: event,
      }),
  });

const windowMs = positiveInteger(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000);

module.exports = {
  createRateLimiter,
  authRateLimit: createRateLimiter({
    windowMs,
    max: positiveInteger(process.env.AUTH_RATE_LIMIT_MAX, 20),
    event: 'AUTH_RATE_LIMITED',
  }),
  sensitiveRateLimit: createRateLimiter({
    windowMs,
    max: positiveInteger(process.env.SENSITIVE_RATE_LIMIT_MAX, 60),
    event: 'SENSITIVE_RATE_LIMITED',
  }),
};
