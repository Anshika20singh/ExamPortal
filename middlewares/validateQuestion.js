const AppError = require('../utils/AppError');
const { QUESTION_TYPES } = require('../models/Question');

const UPDATABLE_QUESTION_FIELDS = [
  'questionText',
  'questionType',
  'options',
  'correctAnswer',
  'marks',
  'negativeMarks',
];

/**
 * Shared validator for question creation (partial=false) and updates (partial=true).
 */
const validateQuestionPayload = (partial = false) => (req, res, next) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return next(new AppError('Request body must be a JSON object', 400));
  }

  const body = req.body;
  const errors = [];

  if (!partial) {
    const examId = req.params.examId || body.exam || body.examId;
    if (typeof examId !== 'string' || examId.trim().length === 0) {
      errors.push({ field: 'exam', message: 'Exam ID is required' });
    }
  } else {
    const hasAtLeastOneField = UPDATABLE_QUESTION_FIELDS.some(
      (field) => body[field] !== undefined
    );
    if (!hasAtLeastOneField) {
      return next(
        new AppError('Please provide at least one valid field to update', 400)
      );
    }
  }

  if (!partial || body.questionText !== undefined) {
    if (typeof body.questionText !== 'string' || body.questionText.trim().length < 3) {
      errors.push({
        field: 'questionText',
        message: 'Question text must be at least 3 characters long',
      });
    } else if (body.questionText.trim().length > 2000) {
      errors.push({
        field: 'questionText',
        message: 'Question text cannot exceed 2000 characters',
      });
    }
  }

  if (body.questionType !== undefined && !QUESTION_TYPES.includes(body.questionType)) {
    errors.push({
      field: 'questionType',
      message: `Question type must be one of: ${QUESTION_TYPES.join(', ')}`,
    });
  }

  let normalizedOptions = null;
  if (!partial || body.options !== undefined) {
    if (!Array.isArray(body.options) || body.options.length < 2 || body.options.length > 6) {
      errors.push({
        field: 'options',
        message: 'Options must be an array of 2 to 6 choices',
      });
    } else {
      const trimmed = body.options.map((opt) =>
        typeof opt === 'string' ? opt.trim() : ''
      );
      if (trimmed.some((opt) => opt.length === 0)) {
        errors.push({
          field: 'options',
          message: 'All options must be non-empty strings',
        });
      } else if (new Set(trimmed).size !== trimmed.length) {
        errors.push({
          field: 'options',
          message: 'Options must not contain duplicate values',
        });
      } else {
        normalizedOptions = trimmed;
      }
    }
  }

  if (!partial || body.correctAnswer !== undefined) {
    if (typeof body.correctAnswer !== 'string' || body.correctAnswer.trim().length === 0) {
      errors.push({
        field: 'correctAnswer',
        message: 'Correct answer must be a non-empty string',
      });
    } else if (
      normalizedOptions &&
      !normalizedOptions.includes(body.correctAnswer.trim())
    ) {
      errors.push({
        field: 'correctAnswer',
        message: 'Correct answer must match one of the provided options',
      });
    }
  }

  if (!partial || body.marks !== undefined) {
    if (
      typeof body.marks !== 'number' ||
      !Number.isFinite(body.marks) ||
      body.marks < 0.5
    ) {
      errors.push({
        field: 'marks',
        message: 'Marks must be a number of at least 0.5',
      });
    }
  }

  if (body.negativeMarks !== undefined) {
    if (
      typeof body.negativeMarks !== 'number' ||
      !Number.isFinite(body.negativeMarks) ||
      body.negativeMarks < 0
    ) {
      errors.push({
        field: 'negativeMarks',
        message: 'Negative marks must be a number greater than or equal to 0',
      });
    } else if (
      typeof body.marks === 'number' &&
      Number.isFinite(body.marks) &&
      body.negativeMarks > body.marks
    ) {
      errors.push({
        field: 'negativeMarks',
        message: 'Negative marks cannot exceed question marks',
      });
    }
  }

  if (errors.length > 0) {
    return next(new AppError('Validation failed', 400, errors));
  }

  return next();
};

module.exports = {
  validateCreateQuestion: validateQuestionPayload(false),
  validateUpdateQuestion: validateQuestionPayload(true),
  UPDATABLE_QUESTION_FIELDS,
};
