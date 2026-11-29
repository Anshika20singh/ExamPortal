const AppError = require('../utils/AppError');

const validateRejectTeacherRequest = (req, res, next) => {
  const body = req.body === undefined ? {} : req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return next(new AppError('Request body must be a JSON object', 400));
  }

  const errors = [];
  for (const field of Object.keys(body)) {
    if (field !== 'reason') {
      errors.push({
        field,
        message: 'Only the rejection reason may be supplied',
      });
    }
  }

  if (body.reason !== undefined) {
    if (typeof body.reason !== 'string') {
      errors.push({ field: 'reason', message: 'Rejection reason must be a string' });
    } else if (body.reason.trim().length > 500) {
      errors.push({
        field: 'reason',
        message: 'Rejection reason cannot exceed 500 characters',
      });
    }
  }

  if (errors.length > 0) {
    return next(new AppError('Validation failed', 400, errors));
  }

  return next();
};

module.exports = {
  validateRejectTeacherRequest,
};
