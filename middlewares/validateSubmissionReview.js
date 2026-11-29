const AppError = require('../utils/AppError');
const { RESULT_STATUSES } = require('../models/Submission');

const validateEvaluation = (req, res, next) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return next(new AppError('Request body must be a JSON object', 400));
  }

  const errors = [];
  for (const field of Object.keys(req.body)) {
    if (field !== 'answers') {
      errors.push({
        field,
        message: 'Only answer marks and feedback may be supplied',
      });
    }
  }

  if (!Array.isArray(req.body.answers) || req.body.answers.length === 0) {
    errors.push({
      field: 'answers',
      message: 'Answers must be a non-empty array of review entries',
    });
  } else {
    const seenQuestionIds = new Set();
    req.body.answers.forEach((answer, index) => {
      if (!answer || typeof answer !== 'object' || Array.isArray(answer)) {
        errors.push({
          field: `answers[${index}]`,
          message: 'Each review entry must be an object',
        });
        return;
      }

      for (const field of Object.keys(answer)) {
        if (!['questionId', 'marksAwarded', 'feedback'].includes(field)) {
          errors.push({
            field: `answers[${index}].${field}`,
            message: 'Only questionId, marksAwarded, and feedback are allowed',
          });
        }
      }

      if (
        typeof answer.questionId !== 'string' ||
        answer.questionId.trim().length === 0
      ) {
        errors.push({
          field: `answers[${index}].questionId`,
          message: 'Question ID is required',
        });
      } else if (seenQuestionIds.has(answer.questionId.trim())) {
        errors.push({
          field: `answers[${index}].questionId`,
          message: 'Duplicate question ID in the same review is not allowed',
        });
      } else {
        seenQuestionIds.add(answer.questionId.trim());
      }

      if (
        answer.marksAwarded !== undefined &&
        (typeof answer.marksAwarded !== 'number' ||
          !Number.isFinite(answer.marksAwarded))
      ) {
        errors.push({
          field: `answers[${index}].marksAwarded`,
          message: 'Marks awarded must be a finite number',
        });
      }

      if (
        answer.marksAwarded === undefined &&
        answer.feedback === undefined
      ) {
        errors.push({
          field: `answers[${index}]`,
          message: 'At least marksAwarded or feedback must be supplied',
        });
      }

      if (
        answer.feedback !== undefined &&
        (typeof answer.feedback !== 'string' || answer.feedback.length > 2000)
      ) {
        errors.push({
          field: `answers[${index}].feedback`,
          message: 'Feedback must be a string of at most 2000 characters',
        });
      }
    });
  }

  if (errors.length > 0) {
    return next(new AppError('Validation failed', 400, errors));
  }
  return next();
};

const validatePublish = (req, res, next) => {
  if (
    req.body !== undefined &&
    (!req.body ||
      typeof req.body !== 'object' ||
      Array.isArray(req.body) ||
      Object.keys(req.body).length > 0)
  ) {
    return next(
      new AppError('Publishing a result does not accept client-supplied fields', 400)
    );
  }
  return next();
};

const validateAdminOverride = (req, res, next) => {
  if (req.query.override !== 'true') {
    return next(
      new AppError("Administrative result overrides require '?override=true'", 400)
    );
  }
  return next();
};

const validateAdminSubmissionQuery = (req, res, next) => {
  const errors = [];
  for (const field of ['examId', 'studentId']) {
    if (req.query[field] !== undefined && !/^[a-f\d]{24}$/i.test(req.query[field])) {
      errors.push({ field, message: `${field} must be a valid ID` });
    }
  }

  if (
    req.query.resultStatus !== undefined &&
    !RESULT_STATUSES.includes(req.query.resultStatus)
  ) {
    errors.push({
      field: 'resultStatus',
      message: `Result status must be one of: ${RESULT_STATUSES.join(', ')}`,
    });
  }

  for (const field of ['limit', 'skip']) {
    if (req.query[field] !== undefined) {
      const value = Number(req.query[field]);
      if (!Number.isInteger(value) || value < 0 || (field === 'limit' && value === 0)) {
        errors.push({
          field,
          message: `${field} must be a positive integer`,
        });
      }
    }
  }

  if (errors.length > 0) {
    return next(new AppError('Validation failed', 400, errors));
  }
  return next();
};

module.exports = {
  validateEvaluation,
  validatePublish,
  validateAdminOverride,
  validateAdminSubmissionQuery,
};
