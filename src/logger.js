import pino from 'pino';

/**
 * Logger raíz Pino. En desarrollo, LOG_PRETTY=true usa pino-pretty (devDependency).
 */
export function createRootLogger(config) {
  const level = config.logLevel ?? 'info';
  const usePretty =
    process.env.LOG_PRETTY === 'true' && process.env.NODE_ENV !== 'production';

  if (usePretty) {
    return pino({
      level,
      redact: ['req.headers.authorization', 'req.headers["x-hub-signature-256"]'],
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      },
    });
  }

  return pino({
    level,
    redact: ['req.headers.authorization', 'req.headers["x-hub-signature-256"]'],
  });
}
