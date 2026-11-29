const express = require('express');
const {
  getPendingTeacherRequests,
  approveTeacherRequest,
  rejectTeacherRequest,
} = require('../controllers/teacherApprovalController');
const {
  getAllSubmissions,
  getResultStatistics,
  overridePublishedSubmission,
} = require('../controllers/submissionController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { sensitiveRateLimit } = require('../middlewares/rateLimit');
const {
  validateRejectTeacherRequest,
} = require('../middlewares/validateTeacherApproval');
const {
  validateEvaluation,
  validateAdminOverride,
  validateAdminSubmissionQuery,
} = require('../middlewares/validateSubmissionReview');

const router = express.Router();

router.use(sensitiveRateLimit, protect, authorize('admin'));

router.get('/teacher-requests', getPendingTeacherRequests);
router.patch('/teacher-requests/:userId/approve', approveTeacherRequest);
router.patch(
  '/teacher-requests/:userId/reject',
  validateRejectTeacherRequest,
  rejectTeacherRequest
);
router.get('/submissions', validateAdminSubmissionQuery, getAllSubmissions);
router.get('/results/stats', getResultStatistics);
router.patch(
  '/submissions/:id/override',
  validateAdminOverride,
  validateEvaluation,
  overridePublishedSubmission
);

module.exports = router;
