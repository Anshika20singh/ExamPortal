const crypto = require('crypto');
const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const Submission = require('../models/Submission');
const AppError = require('./AppError');
const logger = require('./logger');

const LOCK_LEASE_MS = 2 * 60 * 1000;

const assertHistoryHasSnapshots = async (examId) => {
  const legacyAttempt = await ExamAttempt.exists({
    exam: examId,
    $or: [
      { questionSnapshots: { $exists: false } },
      { questionSnapshots: { $size: 0 } },
      { examSnapshot: { $exists: false } },
    ],
  });
  const legacySubmission = await Submission.exists({
    exam: examId,
    $or: [
      { examSnapshot: { $exists: false } },
      { 'answers.questionSnapshot': { $exists: false } },
    ],
  });

  if (legacyAttempt || legacySubmission) {
    throw new AppError(
      'Admin override is blocked because this exam has historical attempts or submissions without snapshots',
      409
    );
  }
};

const withExamMutationLock = async ({
  examId,
  user,
  override = false,
  operationName = 'exam mutation',
  allowAdminOverride = true,
  operationType = 'mutation',
  operation,
}) => {
  if (override && user.role !== 'admin') {
    throw new AppError('Only admins may request an override', 403);
  }
  if (override && !allowAdminOverride) {
    throw new AppError('This operation cannot override exam history', 409);
  }

  const lockToken = crypto.randomUUID();
  const now = new Date();
  const lockedExam = await Exam.findOneAndUpdate(
    {
      _id: examId,
      $or: [
        { mutationLockExpiresAt: null },
        { mutationLockExpiresAt: { $lte: now } },
      ],
    },
    {
      $set: {
        mutationLockToken: lockToken,
        mutationLockExpiresAt: new Date(now.getTime() + LOCK_LEASE_MS),
      },
    },
    { returnDocument: 'after' }
  );

  if (!lockedExam) {
    if (!(await Exam.exists({ _id: examId }))) {
      throw new AppError('Exam not found', 404);
    }
    throw new AppError('Exam is being modified or an attempt is starting; retry shortly', 409);
  }

  let lockRenewalError = null;
  const renewalTimer = setInterval(async () => {
    try {
      const renewed = await Exam.updateOne(
        { _id: lockedExam._id, mutationLockToken: lockToken },
        {
          $set: {
            mutationLockExpiresAt: new Date(Date.now() + LOCK_LEASE_MS),
          },
        }
      );
      if (renewed.matchedCount !== 1) {
        lockRenewalError = new AppError('Exam mutation lock was lost', 409);
        clearInterval(renewalTimer);
      }
    } catch (error) {
      lockRenewalError = error;
      clearInterval(renewalTimer);
    }
  }, Math.floor(LOCK_LEASE_MS / 3));
  renewalTimer.unref();

  try {
    if (operationType === 'mutation') {
      const attemptsStarted =
        Boolean(lockedExam.attemptsStartedAt) ||
        Boolean(await ExamAttempt.exists({ exam: lockedExam._id })) ||
        Boolean(await Submission.exists({ exam: lockedExam._id }));

      if (attemptsStarted && !override) {
        throw new AppError(
          'Exam questions and grading settings are locked after the first attempt starts',
          409
        );
      }

      if (attemptsStarted) {
        await assertHistoryHasSnapshots(lockedExam._id);
        logger.warn('admin_exam_mutation_override', { operation: operationName });
      }
    }

    const result = await operation(lockedExam, lockToken);
    if (lockRenewalError) {
      throw lockRenewalError;
    }
    return result;
  } finally {
    clearInterval(renewalTimer);
    const released = await Exam.updateOne(
      { _id: lockedExam._id, mutationLockToken: lockToken },
      {
        $set: {
          mutationLockToken: null,
          mutationLockExpiresAt: null,
        },
      }
    );

    if (released.matchedCount === 0 && (await Exam.exists({ _id: lockedExam._id }))) {
      throw new AppError('Unable to release the exam mutation lock', 500);
    }
  }
};

const markExamAttemptStarted = async ({ examId, lockToken, startedAt, status }) => {
  const result = await Exam.updateOne(
    { _id: examId, mutationLockToken: lockToken },
    {
      $set: {
        attemptsStartedAt: startedAt,
        status,
      },
    }
  );

  if (result.matchedCount !== 1) {
    throw new AppError('Exam lock was lost while starting the attempt', 409);
  }
};

module.exports = {
  withExamMutationLock,
  markExamAttemptStarted,
};
