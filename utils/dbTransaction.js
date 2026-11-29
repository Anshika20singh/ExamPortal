const mongoose = require('mongoose');

const isUnsupportedTransactionError = (error) => {
  if (!error) return false;
  return (
    error.code === 20 ||
    error.codeName === 'IllegalOperation' ||
    /Transaction numbers are only allowed on a replica set/i.test(
      error.message || ''
    ) ||
    /deployment does not support retryable writes/i.test(error.message || '')
  );
};

/**
 * Executes an async operation inside a MongoDB transaction when supported (replica set / mongos),
 * falling back gracefully to non-transactional execution on standalone MongoDB instances.
 *
 * @param {(session: import('mongoose').ClientSession | null) => Promise<*>} operation
 * @returns {Promise<*>}
 */
const runInTransaction = async (operation) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } catch (error) {
    if (isUnsupportedTransactionError(error)) {
      return operation(null);
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

module.exports = {
  runInTransaction,
};
