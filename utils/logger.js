const SAFE_FIELDS = new Set([
  'method',
  'route',
  'statusCode',
  'durationMs',
  'errorName',
  'code',
  'signal',
  'port',
  'environment',
  'operation',
]);

const writeLog = (level, event, details = {}) => {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    event,
  };

  for (const [key, value] of Object.entries(details)) {
    if (
      SAFE_FIELDS.has(key) &&
      (typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean')
    ) {
      entry[key] = value;
    }
  }

  const output = JSON.stringify(entry);
  if (level === 'error') {
    console.error(output);
  } else {
    console.log(output);
  }
};

module.exports = {
  info: (event, details) => writeLog('info', event, details),
  warn: (event, details) => writeLog('warn', event, details),
  error: (event, details) => writeLog('error', event, details),
};
