const express = require('express');
const {
  createExam,
  getAllExams,
  getExamById,
  updateExam,
  deleteExam,
} = require('../controllers/examController');
const questionRoutes = require('./questionRoutes');
const { protect, authorize } = require('../middlewares/authMiddleware');
const {
  validateCreateExam,
  validateUpdateExam,
} = require('../middlewares/validateExam');
const validateAdminOverride = require('../middlewares/validateAdminOverride');
const { sensitiveRateLimit } = require('../middlewares/rateLimit');

const router = express.Router();

// Nested exam-scoped question routes (e.g. /api/exams/:examId/questions)
router.use('/:examId/questions', questionRoutes);

router
  .route('/')
  .get(protect, authorize('student', 'teacher', 'admin'), getAllExams)
  .post(
    sensitiveRateLimit,
    protect,
    authorize('teacher', 'admin'),
    validateCreateExam,
    createExam
  );

router
  .route('/:id')
  .get(protect, getExamById)
  .put(
    sensitiveRateLimit,
    protect,
    authorize('teacher', 'admin'),
    validateAdminOverride,
    validateUpdateExam,
    updateExam
  )
  .patch(
    sensitiveRateLimit,
    protect,
    authorize('teacher', 'admin'),
    validateAdminOverride,
    validateUpdateExam,
    updateExam
  )
  .delete(
    sensitiveRateLimit,
    protect,
    authorize('teacher', 'admin'),
    validateAdminOverride,
    deleteExam
  );

module.exports = router;
