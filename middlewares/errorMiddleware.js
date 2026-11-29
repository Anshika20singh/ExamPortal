const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

/**
 * Normalizes Mongoose, JSON syntax, and generic errors into a consistent shape.
 *
 * @param {Error & { statusCode?: number, status?: number, code?: number, path?: string, keyValue?: object, errors?: object, isOperational?: boolean }} err
 * @returns {{ statusCode: number, message: string, errors: Array|null, isOperational: boolean }}
 */
const normalizeError = (err) => {
  // Invalid MongoDB ObjectId / type cast error
  if (err.name === 'CastError') {
    return {
      statusCode: 400,
      message: `Invalid ${err.path || 'identifier'} format`,
      errors: null,
      isOperational: true,
    };
  }

  // MongoDB duplicate key error
  if (err.code === 11000) {
    const duplicateFields = Object.keys(err.keyValue || {});
    const fieldLabel = duplicateFields.length > 0 ? duplicateFields.join(', ') : 'field';
    return {
      statusCode: 409,
      message: `Duplicate value provided for ${fieldLabel}. Please use a different value.`,
      errors: null,
      isOperational: true,
    };
  }

  // Mongoose schema validation error
  if (err.name === 'ValidationError') {
    const validationErrors = Object.values(err.errors || {}).map((item) => ({
      field: item.path,
      message: item.message,
    }));

    return {
      statusCode: 400,
      message: 'Validation failed',
      errors: validationErrors,
      isOperational: true,
    };
  }

  // Malformed JSON request body
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return {
      statusCode: 400,
      message: 'Invalid JSON payload',
      errors: null,
      isOperational: true,
    };
  }

  if (err.status === 413 || err.type === 'entity.too.large') {
    return {
      statusCode: 413,
      message: 'Request body is too large',
      errors: null,
      isOperational: true,
    };
  }

  if (err.status === 415 || err.type === 'encoding.unsupported') {
    return {
      statusCode: 415,
      message: 'Unsupported request encoding',
      errors: null,
      isOperational: true,
    };
  }

  return {
    statusCode: err.statusCode || 500,
    message: err.message || 'Internal Server Error',
    errors: err.errors || null,
    isOperational: Boolean(err.isOperational),
  };
};

/**
 * Middleware for handling undefined routes (404 Not Found).
 */
const notFound = (req, res, next) => {
  next(new AppError('Route not found', 404));
};

/**
 * Centralized Express error-handling middleware.
 */
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const isDevelopment = process.env.NODE_ENV === 'development';
  const normalized = normalizeError(err);

  let { statusCode, message, errors } = normalized;

  if (statusCode >= 500 || !normalized.isOperational) {
    logger.error('request_error', {
      errorName: err.name,
      code: err.code,
    });
  }

  // Hide internal/non-operational error details outside development mode
  if (!isDevelopment && !normalized.isOperational) {
    statusCode = 500;
    message = 'Something went wrong. Please try again later.';
    errors = null;
  }

  const responseBody = {
    success: false,
    message,
  };

  if (errors && errors.length > 0) {
    responseBody.errors = errors;
  }

  if (isDevelopment) {
    responseBody.stack = err.stack;
  }

  res.status(statusCode).json(responseBody);
};

module.exports = {
  notFound,
  errorHandler,
};
