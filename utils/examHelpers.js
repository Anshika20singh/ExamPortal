const mongoose = require('mongoose');
const Exam = require('../models/Exam');
const AppError = require('./AppError');

/**
 * Validates that a string is a valid MongoDB ObjectId.
 * @param {string} id
 * @param {string} [label='resource']
 */
const assertValidObjectId = (id, label = 'resource') => {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(`Invalid ${label} ID format`, 400);
  }
};

/**
 * Ensures the requesting teacher owns the exam; admins have unrestricted access.
 * @param {object} exam
 * @param {object} user
 */
const assertCanManageExam = (exam, user) => {
  if (user.role === 'admin') {
    return;
  }

  const ownerId = exam.createdBy?._id
    ? exam.createdBy._id.toString()
    : exam.createdBy.toString();

  if (
    user.role === 'teacher' &&
    ownerId === user._id.toString()
  ) {
    return;
  }

  throw new AppError('You do not have permission to manage this exam', 403);
};

/**
 * Validates that scheduled start/end dates and duration form a coherent window.
 * @param {{ startTime: Date, endTime: Date, duration: number }} config
 */
const assertValidExamWindow = ({ startTime, endTime, duration }) => {
  if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime())) {
    throw new AppError('Valid startTime and endTime dates are required', 400);
  }

  if (endTime <= startTime) {
    throw new AppError('Scheduled endTime must be after startTime', 400);
  }

  const windowMinutes = (endTime.getTime() - startTime.getTime()) / (60 * 1000);
  if (windowMinutes < duration) {
    throw new AppError(
      'Exam duration cannot exceed the scheduled window between startTime and endTime',
      400
    );
  }
};

const synchronizeExamLifecycle = async (exam, now = new Date()) => {
  let nextStatus = exam.status;

  if (
    ['published', 'ongoing'].includes(exam.status) &&
    now.getTime() >= exam.endTime.getTime()
  ) {
    nextStatus = 'completed';
  } else if (
    exam.status === 'published' &&
    now.getTime() >= exam.startTime.getTime()
  ) {
    nextStatus = 'ongoing';
  }

  if (nextStatus === exam.status) {
    return exam;
  }

  const updatedExam = await Exam.findOneAndUpdate(
    {
      _id: exam._id,
      status: exam.status,
      startTime: exam.startTime,
      endTime: exam.endTime,
      $or: [
        { mutationLockExpiresAt: null },
        { mutationLockExpiresAt: { $lte: now } },
      ],
    },
    { $set: { status: nextStatus } },
    { returnDocument: 'after' }
  );

  if (updatedExam) {
    exam.status = nextStatus;
  }
  return exam;
};

/**
 * Computes the sum of marks for all questions belonging to an exam.
 * Optionally excludes a specific question ID (useful when updating a question).
 *
 * @param {mongoose.Model} QuestionModel
 * @param {string|object} examId
 * @param {string|null} [excludeQuestionId=null]
 * @returns {Promise<number>}
 */
const getExamQuestionsMarksTotal = async (
  QuestionModel,
  examId,
  excludeQuestionId = null
) => {
  const match = { exam: new mongoose.Types.ObjectId(examId) };
  if (excludeQuestionId) {
    match._id = { $ne: new mongoose.Types.ObjectId(excludeQuestionId) };
  }

  const result = await QuestionModel.aggregate([
    { $match: match },
    { $group: { _id: null, total: { $sum: '$marks' } } },
  ]);

  return result.length > 0 ? result[0].total : 0;
};

/**
 * Formats a Question document for API responses.
 * Explicitly strips `correctAnswer` unless `includeAnswer` is true.
 *
 * @param {object} question
 * @param {boolean} [includeAnswer=false]
 * @returns {object}
 */
const formatQuestionResponse = (question, includeAnswer = false) => {
  const payload = {
    id: question._id,
    exam: question.exam,
    questionText: question.questionText,
    questionType: question.questionType,
    options: question.options,
    marks: question.marks,
    negativeMarks: question.negativeMarks,
    createdBy: question.createdBy,
    createdAt: question.createdAt,
    updatedAt: question.updatedAt,
  };

  if (includeAnswer) {
    payload.correctAnswer = question.correctAnswer;
  }

  return payload;
};

module.exports = {
  assertValidObjectId,
  assertCanManageExam,
  assertValidExamWindow,
  synchronizeExamLifecycle,
  getExamQuestionsMarksTotal,
  formatQuestionResponse,
};
