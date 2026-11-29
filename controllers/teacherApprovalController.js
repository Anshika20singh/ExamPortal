const User = require('../models/User');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/apiResponse');
const { assertValidObjectId } = require('../utils/examHelpers');

const formatTeacherRequest = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  teacherApprovalStatus: user.teacherApprovalStatus,
  approvalRequestedAt: user.approvalRequestedAt,
  approvedAt: user.approvedAt,
  rejectionReason: user.rejectionReason,
});

const getPendingTeacherRequests = async (req, res, next) => {
  try {
    const users = await User.find({
      role: 'student',
      teacherApprovalStatus: 'pending',
    }).sort({ approvalRequestedAt: 1 });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Pending teacher access requests retrieved successfully',
      data: {
        count: users.length,
        requests: users.map(formatTeacherRequest),
      },
    });
  } catch (error) {
    return next(error);
  }
};

const approveTeacherRequest = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.userId, 'user');
    if (req.params.userId === req.user._id.toString()) {
      return next(new AppError('You cannot approve your own teacher request', 403));
    }

    const user = await User.findOneAndUpdate(
      {
        _id: req.params.userId,
        role: 'student',
        teacherApprovalStatus: 'pending',
      },
      {
        $set: {
          role: 'teacher',
          teacherApprovalStatus: 'approved',
          approvedBy: req.user._id,
          approvedAt: new Date(),
          rejectionReason: null,
          refreshToken: null,
        },
        $inc: { tokenVersion: 1 },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!user) {
      const existingUser = await User.findById(req.params.userId);
      if (!existingUser) {
        return next(new AppError('User not found', 404));
      }
      return next(
        new AppError('Only pending student teacher requests can be approved', 409)
      );
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Teacher access request approved successfully',
      data: { request: formatTeacherRequest(user) },
    });
  } catch (error) {
    return next(error);
  }
};

const rejectTeacherRequest = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.userId, 'user');
    if (req.params.userId === req.user._id.toString()) {
      return next(new AppError('You cannot reject your own teacher request', 403));
    }

    const body = req.body || {};
    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim()
        : null;

    const user = await User.findOneAndUpdate(
      {
        _id: req.params.userId,
        role: 'student',
        teacherApprovalStatus: 'pending',
      },
      {
        $set: {
          role: 'student',
          teacherApprovalStatus: 'rejected',
          approvedBy: null,
          approvedAt: null,
          rejectionReason: reason,
          refreshToken: null,
        },
        $inc: { tokenVersion: 1 },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!user) {
      const existingUser = await User.findById(req.params.userId);
      if (!existingUser) {
        return next(new AppError('User not found', 404));
      }
      return next(
        new AppError('Only pending student teacher requests can be rejected', 409)
      );
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Teacher access request rejected',
      data: { request: formatTeacherRequest(user) },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getPendingTeacherRequests,
  approveTeacherRequest,
  rejectTeacherRequest,
};
