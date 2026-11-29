const express = require('express');
const {
  createQuestion,
  getQuestions,
  getQuestionById,
  updateQuestion,
  deleteQuestion,
} = require('../controllers/questionController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const {
  validateCreateQuestion,
  validateUpdateQuestion,
} = require('../middlewares/validateQuestion');
const validateAdminOverride = require('../middlewares/validateAdminOverride');
const { sensitiveRateLimit } = require('../middlewares/rateLimit');

const router = express.Router({ mergeParams: true });

router
  .route('/')
  .get(protect, authorize('student', 'teacher', 'admin'), getQuestions)
  .post(
    sensitiveRateLimit,
    protect,
    authorize('teacher', 'admin'),
    validateAdminOverride,
    validateCreateQuestion,
    createQuestion
  );

router
  .route('/:id')
  .get(protect, authorize('student', 'teacher', 'admin'), getQuestionById)
  .put(
    sensitiveRateLimit,
    protect,
    authorize('teacher', 'admin'),
    validateAdminOverride,
    validateUpdateQuestion,
    updateQuestion
  )
  .patch(
    sensitiveRateLimit,
    protect,
    authorize('teacher', 'admin'),
    validateAdminOverride,
    validateUpdateQuestion,
    updateQuestion
  )
  .delete(
    sensitiveRateLimit,
    protect,
    authorize('teacher', 'admin'),
    validateAdminOverride,
    deleteQuestion
  );

module.exports = router;
