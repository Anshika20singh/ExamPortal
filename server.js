const dotenv = require('dotenv');

dotenv.config();

const app = require('./app');
const connectDB = require('./config/db');
const mongoose = require('mongoose');
const logger = require('./utils/logger');
const { validateStartupConfig } = require('./config/env');

const startServer = async () => {
  let server;
  try {
    const config = validateStartupConfig();
    await connectDB();

    server = app.listen(config.port, () => {
      logger.info('server_started', {
        environment: config.nodeEnv,
        port: config.port,
      });
    });

    let shuttingDown = false;
    const shutdown = (signal, exitCode = 0) => {
      if (shuttingDown) return;
      shuttingDown = true;
      logger.info('server_shutdown_started', { signal });

      const timeout = setTimeout(() => {
        logger.error('server_shutdown_timeout');
        process.exit(1);
      }, 10000);
      timeout.unref();

      server.close(async () => {
        try {
          await mongoose.disconnect();
          clearTimeout(timeout);
          logger.info('server_shutdown_completed', { signal });
          process.exit(exitCode);
        } catch (error) {
          logger.error('database_shutdown_failed', {
            errorName: error.name,
            code: error.code,
          });
          process.exit(1);
        }
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('unhandledRejection', (reason) => {
      logger.error('unhandled_rejection', {
        errorName: reason && reason.name ? reason.name : typeof reason,
        code: reason && reason.code,
      });
      shutdown('unhandledRejection', 1);
    });
    process.on('uncaughtException', (error) => {
      logger.error('uncaught_exception', {
        errorName: error.name,
        code: error.code,
      });
      shutdown('uncaughtException', 1);
    });
    server.on('error', (error) => {
      logger.error('server_listen_failed', {
        errorName: error.name,
        code: error.code,
      });
      shutdown('serverError', 1);
    });
  } catch (error) {
    logger.error('server_start_failed', {
      errorName: error.name,
      code: error.code,
    });
    process.exitCode = 1;
  }
};

void startServer();
