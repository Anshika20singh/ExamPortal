const AppError = require('../utils/AppError');

const validateAdminOverride = (req, res, next) => {
  const { override } = req.query;
  if (override !== undefined && override !== 'true' && override !== 'false') {
    return next(
      new AppError("The 'override' query parameter must be true or false", 400)
    );
  }

  if (override === 'true' && req.user.role !== 'admin') {
    return next(new AppError('Only admins may request an override', 403));
  }

  return next();
};

module.exports = validateAdminOverride;
