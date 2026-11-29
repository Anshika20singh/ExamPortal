/**
 * Sends a standardized JSON success response.
 *
 * @param {import('express').Response} res - Express response object.
 * @param {object} [options] - Response payload options.
 * @param {number} [options.statusCode=200] - HTTP status code.
 * @param {string} [options.message='Success'] - Response message.
 * @param {*} [options.data] - Optional response payload.
 * @returns {import('express').Response}
 */
const sendSuccess = (res, { statusCode = 200, message = 'Success', data } = {}) => {
  const payload = {
    success: true,
    message,
  };

  if (data !== undefined) {
    payload.data = data;
  }

  return res.status(statusCode).json(payload);
};

module.exports = {
  sendSuccess,
};
