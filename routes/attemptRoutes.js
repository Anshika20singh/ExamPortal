const express = require('express');
const {
  startAttempt,
  saveAnswers,
  getMyAttempts,
  getAttemptById,
} = require('../controllers/attemptController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const {
  validateStartAttempt,
  validateSaveAnswers,
} = require('../middlewares/validateAttempt');
const { sensitiveRateLimit } = require('../middlewares/rateLimit');

const router = express.Router();

router.post(
  '/start',
  sensitiveRateLimit,
  protect,
  authorize('student'),
  validateStartAttempt,
  startAttempt
);
router.get('/my', protect, authorize('student'), getMyAttempts);
router.get('/:id', protect, getAttemptById);
router
  .route('/:id/answers')
  .put(
    sensitiveRateLimit,
    protect,
    authorize('student'),
    validateSaveAnswers,
    saveAnswers
  )
  .patch(
    sensitiveRateLimit,
    protect,
    authorize('student'),
    validateSaveAnswers,
    saveAnswers
  );

module.exports = router;
