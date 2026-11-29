const express = require('express');
const {
  register,
  login,
  refreshAccessToken,
  logout,
  getCurrentUser,
  requestTeacherAccess,
  getTeacherRequestStatus,
} = require('../controllers/authController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { authRateLimit } = require('../middlewares/rateLimit');
const {
  validateRegister,
  validateLogin,
  validateRefreshToken,
} = require('../middlewares/validateAuth');

const router = express.Router();

router.post('/register', authRateLimit, validateRegister, register);
router.post('/login', authRateLimit, validateLogin, login);
router.post('/refresh-token', authRateLimit, validateRefreshToken, refreshAccessToken);
router.post('/logout', authRateLimit, protect, logout);
router.get('/me', protect, getCurrentUser);
router
  .route('/teacher-request')
  .post(authRateLimit, protect, authorize('student'), requestTeacherAccess)
  .get(protect, getTeacherRequestStatus);

module.exports = router;
