const express = require('express');
const cors = require('cors');
const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const examRoutes = require('./routes/examRoutes');
const questionRoutes = require('./routes/questionRoutes');
const attemptRoutes = require('./routes/attemptRoutes');
const submissionRoutes = require('./routes/submissionRoutes');
const { notFound, errorHandler } = require('./middlewares/errorMiddleware');
const { sendSuccess } = require('./utils/apiResponse');
const { getCorsOrigins, getTrustProxyHops } = require('./config/env');
const logger = require('./utils/logger');
const mongoose = require('mongoose');

const app = express();
const allowedOrigins = getCorsOrigins();

// Core middlewares
app.disable('x-powered-by');
app.set('trust proxy', getTrustProxyHops());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(
  cors({
    origin(origin, callback) {
      callback(null, !origin || allowedOrigins.includes(origin));
    },
  })
);
app.use(express.json({ limit: '100kb' }));
app.use(
  express.urlencoded({
    extended: true,
    limit: '100kb',
    parameterLimit: 100,
  })
);
app.use((req, res, next) => {
  const startedAt = Date.now();
  res.on('finish', () => {
    logger.info('http_request', {
      method: req.method,
      route: req.route?.path || 'unmatched',
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAt,
    });
  });
  next();
});

// Health check route
app.get('/api/health', (req, res) => {
  return sendSuccess(res, {
    statusCode: 200,
    message: 'ExamPortal API is running',
    data: {
      environment: process.env.NODE_ENV || 'development',
    },
  });
});

app.get('/api/health/ready', (req, res) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      success: false,
      message: 'Service is not ready',
    });
  }
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Service is ready',
    data: { database: 'connected' },
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/questions', questionRoutes);
app.use('/api/attempts', attemptRoutes);
app.use('/api/submissions', submissionRoutes);

// Undefined route handler (must be placed after all route definitions)
app.use(notFound);

// Centralized error handler (must be the last middleware)
app.use(errorHandler);

module.exports = app;
