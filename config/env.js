const DEFAULT_CORS_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const isValidOrigin = (value, production) => {
  try {
    const url = new URL(value);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      url.origin === value &&
      !url.username &&
      !url.password &&
      (!production || url.protocol === 'https:')
    );
  } catch {
    return false;
  }
};

const getCorsOrigins = (env = process.env) => {
  if (!env.CORS_ORIGINS) {
    return env.NODE_ENV === 'production' ? [] : DEFAULT_CORS_ORIGINS;
  }
  return env.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
};

const getTrustProxyHops = (env = process.env) => {
  const hops = env.TRUST_PROXY_HOPS === undefined ? 0 : Number(env.TRUST_PROXY_HOPS);
  return Number.isInteger(hops) && hops >= 0 && hops <= 10 ? hops : 0;
};

const validateStartupConfig = (env = process.env) => {
  const errors = [];
  const nodeEnv = env.NODE_ENV || 'development';

  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    errors.push('NODE_ENV must be development, test, or production');
  }
  if (!env.MONGO_URI || !/^mongodb(?:\+srv)?:\/\//i.test(env.MONGO_URI)) {
    errors.push('MONGO_URI must be a valid mongodb:// or mongodb+srv:// URI');
  }
  for (const secretName of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    if (
      typeof env[secretName] !== 'string' ||
      Buffer.byteLength(env[secretName], 'utf8') < 32
    ) {
      errors.push(`${secretName} must contain at least 32 bytes`);
    }
  }
  if (
    env.JWT_ACCESS_SECRET &&
    env.JWT_REFRESH_SECRET &&
    env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET
  ) {
    errors.push('JWT access and refresh secrets must be different');
  }

  const port = env.PORT === undefined ? 5000 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push('PORT must be an integer between 1 and 65535');
  }

  const trustProxyHops =
    env.TRUST_PROXY_HOPS === undefined ? 0 : Number(env.TRUST_PROXY_HOPS);
  if (
    !Number.isInteger(trustProxyHops) ||
    trustProxyHops < 0 ||
    trustProxyHops > 10
  ) {
    errors.push('TRUST_PROXY_HOPS must be an integer between 0 and 10');
  }

  for (const secretName of [
    'JWT_ACCESS_EXPIRES_IN',
    'JWT_REFRESH_EXPIRES_IN',
  ]) {
    const value = env[secretName];
    const durationMatch =
      typeof value === 'string' && value.match(/^(\d+)(?:ms|s|m|h|d|w|y)?$/);
    if (value !== undefined && (!durationMatch || Number(durationMatch[1]) <= 0)) {
      errors.push(`${secretName} must be a positive numeric duration`);
    }
  }

  const origins = getCorsOrigins(env);
  if (nodeEnv === 'production' && origins.length === 0) {
    errors.push('CORS_ORIGINS must be configured in production');
  }
  if (
    origins.some(
      (origin) =>
        origin === '*' ||
        !isValidOrigin(origin, nodeEnv === 'production')
    )
  ) {
    errors.push(
      'CORS_ORIGINS must contain comma-separated exact origins (HTTPS in production)'
    );
  }

  for (const limitName of [
    'AUTH_RATE_LIMIT_MAX',
    'SENSITIVE_RATE_LIMIT_MAX',
    'RATE_LIMIT_WINDOW_MS',
  ]) {
    if (env[limitName] !== undefined) {
      const value = Number(env[limitName]);
      if (!Number.isSafeInteger(value) || value <= 0) {
        errors.push(`${limitName} must be a positive integer`);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid startup configuration: ${errors.join('; ')}`);
  }

  return {
    nodeEnv,
    port,
    trustProxyHops,
    corsOrigins: origins,
  };
};

module.exports = {
  DEFAULT_CORS_ORIGINS,
  getCorsOrigins,
  getTrustProxyHops,
  validateStartupConfig,
};
