const crypto = require('crypto');
const jwt = require('jsonwebtoken');

/**
 * Reads required JWT configuration from environment variables.
 * Throws explicitly if secrets are missing.
 */
const getJwtConfig = () => {
  const accessSecret = process.env.JWT_ACCESS_SECRET;
  const refreshSecret = process.env.JWT_REFRESH_SECRET;

  if (!accessSecret) {
    throw new Error('JWT_ACCESS_SECRET is not defined in environment variables');
  }

  if (!refreshSecret) {
    throw new Error('JWT_REFRESH_SECRET is not defined in environment variables');
  }

  return {
    accessSecret,
    refreshSecret,
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  };
};

/**
 * Generates a short-lived JWT access token for an authenticated user.
 * @param {{ _id: object, role: string }} user
 * @returns {string}
 */
const generateAccessToken = (user) => {
  const { accessSecret, accessExpiresIn } = getJwtConfig();

  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      ver: user.tokenVersion || 0,
      type: 'access',
    },
    accessSecret,
    { algorithm: 'HS256', expiresIn: accessExpiresIn }
  );
};

/**
 * Generates a longer-lived JWT refresh token for an authenticated user.
 * @param {{ _id: object }} user
 * @returns {string}
 */
const generateRefreshToken = (user) => {
  const { refreshSecret, refreshExpiresIn } = getJwtConfig();

  return jwt.sign(
    {
      sub: user._id.toString(),
      ver: user.tokenVersion || 0,
      type: 'refresh',
      jti: crypto.randomUUID(),
    },
    refreshSecret,
    { algorithm: 'HS256', expiresIn: refreshExpiresIn }
  );
};

/**
 * Generates both access and refresh tokens.
 * @param {{ _id: object, role: string }} user
 * @returns {{ accessToken: string, refreshToken: string }}
 */
const generateAuthTokens = (user) => ({
  accessToken: generateAccessToken(user),
  refreshToken: generateRefreshToken(user),
});

/**
 * Verifies a JWT access token and validates its token type.
 * @param {string} token
 * @returns {object}
 */
const verifyAccessToken = (token) => {
  const { accessSecret } = getJwtConfig();
  const decoded = jwt.verify(token, accessSecret, { algorithms: ['HS256'] });

  if (decoded.type !== 'access') {
    const err = new Error('Invalid token type');
    err.name = 'JsonWebTokenError';
    throw err;
  }

  return decoded;
};

/**
 * Verifies a JWT refresh token and validates its token type.
 * @param {string} token
 * @returns {object}
 */
const verifyRefreshToken = (token) => {
  const { refreshSecret } = getJwtConfig();
  const decoded = jwt.verify(token, refreshSecret, { algorithms: ['HS256'] });

  if (decoded.type !== 'refresh') {
    const err = new Error('Invalid token type');
    err.name = 'JsonWebTokenError';
    throw err;
  }

  return decoded;
};

/**
 * Computes a SHA-256 hash for storing refresh tokens safely at rest.
 * @param {string} token
 * @returns {string}
 */
const hashToken = (token) =>
  crypto.createHash('sha256').update(token).digest('hex');

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  generateAuthTokens,
  verifyAccessToken,
  verifyRefreshToken,
  hashToken,
};
