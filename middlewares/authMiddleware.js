const User = require('../models/User');
const mongoose = require('mongoose');
const AppError = require('../utils/AppError');
const { verifyAccessToken } = require('../utils/jwt');

/**
 * Protects routes by verifying the Bearer JWT access token and loading the active user.
 */
const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next(
        new AppError('Authentication required. Please provide a Bearer token.', 401)
      );
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
      return next(
        new AppError('Authentication required. Please provide a Bearer token.', 401)
      );
    }

    let decoded;
    try {
      decoded = verifyAccessToken(token);
    } catch (err) {
      const message =
        err.name === 'TokenExpiredError'
          ? 'Access token has expired. Please refresh your token or log in again.'
          : 'Invalid access token.';
      return next(new AppError(message, 401));
    }

    if (!mongoose.isObjectIdOrHexString(decoded.sub)) {
      return next(new AppError('Invalid access token.', 401));
    }

    const user = await User.findById(decoded.sub).select('+tokenVersion');
    if (!user) {
      return next(new AppError('User associated with this token no longer exists.', 401));
    }

    if (!user.isActive) {
      return next(
        new AppError('Your account is deactivated. Please contact an administrator.', 403)
      );
    }

    if (decoded.role !== user.role) {
      return next(
        new AppError('Your permissions have changed. Please log in again.', 401)
      );
    }

    if (
      (decoded.ver ?? 0) !== (user.tokenVersion || 0)
    ) {
      return next(
        new AppError('Your session is no longer valid. Please log in again.', 401)
      );
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
};

/**
 * Restricts route access to users whose role is included in allowedRoles.
 * Must be used after `protect`.
 *
 * @param {...string} allowedRoles
 */
const authorize = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required.', 401));
  }

  if (!allowedRoles.includes(req.user.role)) {
    return next(
      new AppError('You do not have permission to perform this action.', 403)
    );
  }

  return next();
};

module.exports = {
  protect,
  authorize,
};
