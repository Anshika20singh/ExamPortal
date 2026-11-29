const User = require('../models/User');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/apiResponse');
const {
  generateAuthTokens,
  verifyRefreshToken,
  hashToken,
} = require('../utils/jwt');
const mongoose = require('mongoose');
const crypto = require('crypto');

const matchesRefreshToken = (storedHash, refreshToken) => {
  if (typeof storedHash !== 'string') return false;
  const stored = Buffer.from(storedHash, 'hex');
  const candidate = Buffer.from(hashToken(refreshToken), 'hex');
  return (
    stored.length === candidate.length &&
    crypto.timingSafeEqual(stored, candidate)
  );
};

/**
 * Extracts safe public user fields for API responses.
 * @param {object} user
 * @returns {object}
 */
const sanitizeUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  teacherApprovalStatus: user.teacherApprovalStatus,
  approvalRequestedAt: user.approvalRequestedAt,
  approvedAt: user.approvedAt,
  rejectionReason: user.rejectionReason,
  isActive: user.isActive,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

/**
 * Issues access and refresh tokens and persists the hashed refresh token.
 */
const issueAndSaveTokens = async (user) => {
  const { accessToken, refreshToken } = generateAuthTokens(user);
  user.refreshToken = hashToken(refreshToken);
  await user.save({ validateModifiedOnly: true });

  return { accessToken, refreshToken };
};

/**
 * @desc    Register a new student or teacher account
 * @route   POST /api/auth/register
 * @access  Public
 */
const register = async (req, res, next) => {
  try {
    const { name, email, password, role = 'student' } = req.body;

    const normalizedEmail = email.toLowerCase().trim();
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return next(new AppError('An account with this email already exists', 409));
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role,
      teacherApprovalStatus: 'none',
      isActive: true,
    });

    const { accessToken, refreshToken } = await issueAndSaveTokens(user);

    return sendSuccess(res, {
      statusCode: 201,
      message: 'User registered successfully',
      data: {
        user: sanitizeUser(user),
        accessToken,
        refreshToken,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Authenticate user and return access & refresh tokens
 * @route   POST /api/auth/login
 * @access  Public
 */
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = email.toLowerCase().trim();

    const user = await User.findOne({ email: normalizedEmail }).select(
      '+password +tokenVersion'
    );
    if (!user || !(await user.comparePassword(password))) {
      return next(new AppError('Invalid email or password', 401));
    }

    if (!user.isActive) {
      return next(
        new AppError('Your account is deactivated. Please contact an administrator.', 403)
      );
    }

    const { accessToken, refreshToken } = await issueAndSaveTokens(user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Login successful',
      data: {
        user: sanitizeUser(user),
        accessToken,
        refreshToken,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Rotate refresh token and issue a new access token
 * @route   POST /api/auth/refresh-token
 * @access  Public
 */
const refreshAccessToken = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;

    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch (err) {
      return next(new AppError('Invalid or expired refresh token', 401));
    }

    if (!mongoose.isObjectIdOrHexString(decoded.sub)) {
      return next(new AppError('Invalid or expired refresh token', 401));
    }

    const user = await User.findById(decoded.sub)
      .select('+refreshToken')
      .select('+tokenVersion');
    const tokenVersion = user && (user.tokenVersion || 0);
    if (
      !user ||
      !user.refreshToken ||
      !matchesRefreshToken(user.refreshToken, refreshToken) ||
      (decoded.ver ?? 0) !== tokenVersion
    ) {
      return next(new AppError('Invalid or expired refresh token', 401));
    }

    if (!user.isActive) {
      return next(
        new AppError('Your account is deactivated. Please contact an administrator.', 403)
      );
    }

    const tokens = generateAuthTokens(user);
    const nextRefreshTokenHash = hashToken(tokens.refreshToken);
    const versionFilter =
      tokenVersion === 0
        ? {
            $or: [
              { tokenVersion: 0 },
              { tokenVersion: { $exists: false } },
            ],
          }
        : { tokenVersion };
    const updatedUser = await User.findOneAndUpdate(
      {
        $and: [
          {
            _id: user._id,
            role: user.role,
            isActive: true,
            refreshToken: hashToken(refreshToken),
          },
          versionFilter,
        ],
      },
      { $set: { refreshToken: nextRefreshTokenHash } },
      { returnDocument: 'after', runValidators: true }
    );
    if (!updatedUser) {
      return next(new AppError('Invalid or expired refresh token', 401));
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Tokens refreshed successfully',
      data: {
        user: sanitizeUser(updatedUser),
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Log out the authenticated user and revoke stored refresh token
 * @route   POST /api/auth/logout
 * @access  Private
 */
const logout = async (req, res, next) => {
  try {
    await User.updateOne(
      { _id: req.user._id },
      {
        $set: { refreshToken: null },
        $inc: { tokenVersion: 1 },
      }
    );

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Logged out successfully',
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get the currently authenticated user's profile
 * @route   GET /api/auth/me
 * @access  Private
 */
const getCurrentUser = (req, res) =>
  sendSuccess(res, {
    statusCode: 200,
    message: 'Authenticated user retrieved successfully',
    data: {
      user: sanitizeUser(req.user),
    },
  });

/**
 * @desc    Request teacher access or reapply after a rejection
 * @route   POST /api/auth/teacher-request
 * @access  Private (Student)
 */
const requestTeacherAccess = async (req, res, next) => {
  try {
    const user = await User.findOneAndUpdate(
      {
        _id: req.user._id,
        role: 'student',
        $or: [
          { teacherApprovalStatus: { $in: ['none', 'rejected'] } },
          { teacherApprovalStatus: { $exists: false } },
        ],
      },
      {
        $set: {
          teacherApprovalStatus: 'pending',
          approvalRequestedAt: new Date(),
          approvedBy: null,
          approvedAt: null,
          rejectionReason: null,
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!user) {
      const currentUser = await User.findById(req.user._id);
      if (!currentUser) {
        return next(new AppError('User not found', 404));
      }
      if (currentUser.role !== 'student') {
        return next(new AppError('Only students can request teacher access', 403));
      }
      if (currentUser.teacherApprovalStatus === 'pending') {
        return next(new AppError('A teacher access request is already pending', 409));
      }
      if (currentUser.teacherApprovalStatus === 'approved') {
        return next(new AppError('Teacher access has already been approved', 409));
      }
      return next(new AppError('Teacher access request could not be created', 409));
    }

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Teacher access request submitted successfully',
      data: { user: sanitizeUser(user) },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get the authenticated user's teacher request status
 * @route   GET /api/auth/teacher-request
 * @access  Private
 */
const getTeacherRequestStatus = (req, res) =>
  sendSuccess(res, {
    statusCode: 200,
    message: 'Teacher access request status retrieved successfully',
    data: {
      teacherApprovalStatus: req.user.teacherApprovalStatus,
      approvalRequestedAt: req.user.approvalRequestedAt,
      approvedAt: req.user.approvedAt,
      rejectionReason: req.user.rejectionReason,
    },
  });

module.exports = {
  register,
  login,
  refreshAccessToken,
  logout,
  getCurrentUser,
  requestTeacherAccess,
  getTeacherRequestStatus,
};
