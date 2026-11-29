const express = require('express');
const {
  submitExam,
  getMySubmissions,
  getSubmissionsByExam,
  getSubmissionById,
  reviewSubmission,
  publishSubmission,
} = require('../controllers/submissionController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { validateSubmitExam } = require('../middlewares/validateSubmission');
const {
  validateEvaluation,
  validatePublish,
} = require('../middlewares/validateSubmissionReview');
const { sensitiveRateLimit } = require('../middlewares/rateLimit');

const router = express.Router();

router.post(
  '/',
  sensitiveRateLimit,
  protect,
  authorize('student'),
  validateSubmitExam,
  submitExam
);
router.post(
  '/submit',
  sensitiveRateLimit,
  protect,
  authorize('student'),
  validateSubmitExam,
  submitExam
);
router.get('/my', protect, authorize('student'), getMySubmissions);
router.get(
  '/exam/:examId',
  sensitiveRateLimit,
  protect,
  authorize('teacher', 'admin'),
  getSubmissionsByExam
);
router.get('/:id', protect, getSubmissionById);
router.patch(
  '/:id/evaluation',
  sensitiveRateLimit,
  protect,
  authorize('teacher', 'admin'),
  validateEvaluation,
  reviewSubmission
);
router.patch(
  '/:id/publish',
  sensitiveRateLimit,
  protect,
  authorize('teacher', 'admin'),
  validatePublish,
  publishSubmission
);

module.exports = router;
