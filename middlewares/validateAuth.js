const AppError = require('../utils/AppError');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Ensures the request body is a non-null plain object.
 */
const ensureObjectBody = (req, next) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    next(new AppError('Request body must be a JSON object', 400));
    return false;
  }
  return true;
};

/**
 * Validates user registration payload. Public registration cannot create admins.
 */
const validateRegister = (req, res, next) => {
  if (!ensureObjectBody(req, next)) return;

  const { name, email, password, role } = req.body;
  const errors = [];

  if (role !== undefined && !['student', 'teacher'].includes(role)) {
    errors.push({
      field: 'role',
      message: 'Role must be student or teacher',
    });
  }

  if (typeof name !== 'string' || name.trim().length < 2) {
    errors.push({ field: 'name', message: 'Name must be at least 2 characters long' });
  } else if (name.trim().length > 100) {
    errors.push({ field: 'name', message: 'Name cannot exceed 100 characters' });
  }

  if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
    errors.push({ field: 'email', message: 'Please provide a valid email address' });
  }

  if (typeof password !== 'string' || password.length < 8) {
    errors.push({
      field: 'password',
      message: 'Password must be at least 8 characters long',
    });
  } else if (password.length > 128) {
    errors.push({
      field: 'password',
      message: 'Password cannot exceed 128 characters',
    });
  } else if (Buffer.byteLength(password, 'utf8') > 72) {
    errors.push({
      field: 'password',
      message: 'Password cannot exceed 72 UTF-8 bytes',
    });
  }

  if (errors.length > 0) {
    return next(new AppError('Validation failed', 400, errors));
  }

  return next();
};

/**
 * Validates user login payload.
 */
const validateLogin = (req, res, next) => {
  if (!ensureObjectBody(req, next)) return;

  const { email, password } = req.body;
  const errors = [];

  if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
    errors.push({ field: 'email', message: 'Please provide a valid email address' });
  }

  if (typeof password !== 'string' || password.length === 0) {
    errors.push({ field: 'password', message: 'Password is required' });
  }

  if (errors.length > 0) {
    return next(new AppError('Validation failed', 400, errors));
  }

  return next();
};

/**
 * Validates refresh token request payload.
 */
const validateRefreshToken = (req, res, next) => {
  if (!ensureObjectBody(req, next)) return;

  const { refreshToken } = req.body;
  if (typeof refreshToken !== 'string' || refreshToken.trim().length === 0) {
    return next(
      new AppError('Validation failed', 400, [
        { field: 'refreshToken', message: 'Refresh token is required' },
      ])
    );
  }

  return next();
};

module.exports = {
  validateRegister,
  validateLogin,
  validateRefreshToken,
};
