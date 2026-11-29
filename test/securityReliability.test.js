process.env.JWT_ACCESS_SECRET = 'security-reliability-access-secret-32-bytes';
process.env.JWT_REFRESH_SECRET = 'security-reliability-refresh-secret-32-bytes';
process.env.NODE_ENV = 'test';

const assert = require('node:assert/strict');
const express = require('express');
const { after, test } = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const app = require('../app');
const { validateStartupConfig } = require('../config/env');
const { protect } = require('../middlewares/authMiddleware');
const { createRateLimiter } = require('../middlewares/rateLimit');
const { generateAccessToken } = require('../utils/jwt');
const { validateCreateExam } = require('../middlewares/validateExam');
const { validateCreateQuestion } = require('../middlewares/validateQuestion');
const { validateRegister } = require('../middlewares/validateAuth');
const { assertValidObjectId } = require('../utils/examHelpers');
const { runInTransaction } = require('../utils/dbTransaction');

const originalFindById = User.findById;

after(() => {
  User.findById = originalFindById;
});

test('startup configuration accepts valid origins and rejects unsafe values', () => {
  const valid = {
    NODE_ENV: 'production',
    MONGO_URI: 'mongodb://127.0.0.1:27017/examportal',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '7d',
    CORS_ORIGINS: 'https://portal.example.test',
  };
  assert.deepEqual(validateStartupConfig(valid).corsOrigins, [
    'https://portal.example.test',
  ]);
  assert.throws(
    () => validateStartupConfig({ ...valid, CORS_ORIGINS: '*' }),
    /CORS_ORIGINS/
  );
  assert.throws(
    () => validateStartupConfig({ ...valid, JWT_ACCESS_SECRET: 'short' }),
    /JWT_ACCESS_SECRET/
  );
  assert.throws(
    () => validateStartupConfig({ ...valid, PORT: '70000' }),
    /PORT/
  );
  assert.throws(
    () => validateStartupConfig({ ...valid, TRUST_PROXY_HOPS: '11' }),
    /TRUST_PROXY_HOPS/
  );
});

test('validation rejects non-finite grading values and non-hex ObjectIds', () => {
  const examRequest = {
    body: {
      title: 'Infinity exam',
      duration: Infinity,
      totalMarks: Infinity,
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 60_000).toISOString(),
    },
  };
  let examError;
  validateCreateExam(examRequest, {}, (error) => {
    examError = error;
  });
  assert.equal(examError.statusCode, 400);
  assert.throws(() => assertValidObjectId('abcdefghijkl'), /Invalid resource ID/);

  const questionRequest = {
    params: { examId: new mongoose.Types.ObjectId().toString() },
    body: {
      questionText: 'Question?',
      options: ['A', 'B'],
      correctAnswer: 'A',
      marks: Infinity,
    },
  };
  let questionError;
  validateCreateQuestion(questionRequest, {}, (error) => {
    questionError = error;
  });
  assert.equal(questionError.statusCode, 400);

  let registrationError;
  validateRegister(
    {
      body: {
        name: 'Byte Limit',
        email: 'byte-limit@example.test',
        password: '😀'.repeat(19),
      },
    },
    {},
    (error) => {
      registrationError = error;
    }
  );
  assert.equal(registrationError.statusCode, 400);
});

test('transaction fallback handles standalone retryable-write capability errors', async () => {
  const originalStartSession = mongoose.startSession;
  const error = new Error(
    'This MongoDB deployment does not support retryable writes. Please add retryWrites=false to your connection string.'
  );
  const session = {
    withTransaction: async (operation) => operation(session),
    endSession: async () => {},
  };
  const sessions = [];
  mongoose.startSession = async () => session;

  try {
    const result = await runInTransaction(async (transactionSession) => {
      sessions.push(transactionSession);
      if (transactionSession) throw error;
      return 'fallback result';
    });

    assert.equal(result, 'fallback result');
    assert.deepEqual(sessions, [session, null]);
  } finally {
    mongoose.startSession = originalStartSession;
  }
});

test('rate limiter rejects requests after the configured threshold', async (t) => {
  const app = express();
  app.get(
    '/',
    createRateLimiter({ windowMs: 60_000, max: 2, event: 'TEST_LIMIT' }),
    (req, res) => res.status(200).send('ok')
  );
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(
    () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      )
  );

  const url = `http://127.0.0.1:${server.address().port}/`;
  const statuses = [];
  for (let index = 0; index < 3; index += 1) {
    statuses.push((await fetch(url)).status);
  }
  assert.deepEqual(statuses, [200, 200, 429]);
});

test('health, readiness, CORS, and request-body limits have safe responses', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(
    () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      )
  );
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const readyResponse = await fetch(`${baseUrl}/api/health/ready`);
  assert.equal(readyResponse.status, 503);

  const allowedOrigin = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'http://localhost:3000' },
  });
  assert.equal(
    allowedOrigin.headers.get('access-control-allow-origin'),
    'http://localhost:3000'
  );

  const disallowedOrigin = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'https://unlisted.example.test' },
  });
  assert.equal(disallowedOrigin.headers.get('access-control-allow-origin'), null);

  const oversizedPayload = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: 'x'.repeat(101 * 1024) }),
  });
  assert.equal(oversizedPayload.status, 413);
  assert.equal((await oversizedPayload.json()).message, 'Request body is too large');
});

test('access tokens are rejected after the user token version changes', async () => {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    role: 'student',
    teacherApprovalStatus: 'none',
    isActive: true,
    tokenVersion: 1,
  };
  User.findById = () => ({
    select() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(user).then(resolve, reject);
    },
  });

  const staleToken = generateAccessToken({ ...user, tokenVersion: 0 });
  let staleError;
  await protect(
    { headers: { authorization: `Bearer ${staleToken}` } },
    {},
    (error) => {
      staleError = error;
    }
  );
  assert.equal(staleError.statusCode, 401);

  const currentToken = generateAccessToken(user);
  let nextCalled = false;
  await protect(
    { headers: { authorization: `Bearer ${currentToken}` } },
    {},
    (error) => {
      assert.equal(error, undefined);
      nextCalled = true;
    }
  );
  assert.equal(nextCalled, true);
});
