const AppError = require('../utils/AppError');
const { EXAM_STATUSES } = require('../models/Exam');

const UPDATABLE_EXAM_FIELDS = [
  'title',
  'description',
  'duration',
  'totalMarks',
  'startTime',
  'endTime',
  'status',
];

/**
 * Shared validator for exam creation (partial=false) and updates (partial=true).
 */
const validateExamPayload = (partial = false) => (req, res, next) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return next(new AppError('Request body must be a JSON object', 400));
  }

  const body = req.body;
  const errors = [];

  if (partial) {
    const hasAtLeastOneField = UPDATABLE_EXAM_FIELDS.some(
      (field) => body[field] !== undefined
    );
    if (!hasAtLeastOneField) {
      return next(
        new AppError('Please provide at least one valid field to update', 400)
      );
    }
  }

  if (!partial || body.title !== undefined) {
    if (typeof body.title !== 'string' || body.title.trim().length < 3) {
      errors.push({
        field: 'title',
        message: 'Exam title must be at least 3 characters long',
      });
    } else if (body.title.trim().length > 150) {
      errors.push({
        field: 'title',
        message: 'Exam title cannot exceed 150 characters',
      });
    }
  }

  if (body.description !== undefined) {
    if (typeof body.description !== 'string') {
      errors.push({
        field: 'description',
        message: 'Exam description must be a string',
      });
    } else if (body.description.trim().length > 2000) {
      errors.push({
        field: 'description',
        message: 'Exam description cannot exceed 2000 characters',
      });
    }
  }

  if (!partial || body.duration !== undefined) {
    if (
      typeof body.duration !== 'number' ||
      !Number.isFinite(body.duration) ||
      body.duration < 1 ||
      body.duration > 1440
    ) {
      errors.push({
        field: 'duration',
        message: 'Duration must be a number between 1 and 1440 minutes',
      });
    }
  }

  if (!partial || body.totalMarks !== undefined) {
    if (
      typeof body.totalMarks !== 'number' ||
      !Number.isFinite(body.totalMarks) ||
      body.totalMarks < 1
    ) {
      errors.push({
        field: 'totalMarks',
        message: 'Total marks must be a number of at least 1',
      });
    }
  }

  if (!partial || body.startTime !== undefined) {
    const start = new Date(body.startTime);
    if (!body.startTime || Number.isNaN(start.getTime())) {
      errors.push({
        field: 'startTime',
        message: 'Please provide a valid scheduled startTime date',
      });
    }
  }

  if (!partial || body.endTime !== undefined) {
    const end = new Date(body.endTime);
    if (!body.endTime || Number.isNaN(end.getTime())) {
      errors.push({
        field: 'endTime',
        message: 'Please provide a valid scheduled endTime date',
      });
    }
  }

  if (body.status !== undefined && !EXAM_STATUSES.includes(body.status)) {
    errors.push({
      field: 'status',
      message: `Status must be one of: ${EXAM_STATUSES.join(', ')}`,
    });
  }

  if (errors.length > 0) {
    return next(new AppError('Validation failed', 400, errors));
  }

  return next();
};

module.exports = {
  validateCreateExam: validateExamPayload(false),
  validateUpdateExam: validateExamPayload(true),
  UPDATABLE_EXAM_FIELDS,
};
