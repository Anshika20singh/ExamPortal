const mongoose = require('mongoose');
const logger = require('../utils/logger');

/**
 * Establishes a connection to MongoDB using the MONGO_URI environment variable.
 * @returns {Promise<typeof mongoose>} Resolves with the Mongoose connection instance.
 */
const connectDB = async () => {
  const mongoUri = process.env.MONGO_URI;

  if (!mongoUri) {
    throw new Error('MONGO_URI is not defined in environment variables');
  }

  try {
    const conn = await mongoose.connect(mongoUri);
    logger.info('database_connected');
    return conn;
  } catch (error) {
    logger.error('database_connection_failed', {
      errorName: error.name,
      code: error.code,
    });
    throw error;
  }
};

module.exports = connectDB;
