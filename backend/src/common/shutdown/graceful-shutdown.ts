import { INestApplication, Logger } from '@nestjs/common';

export interface ShutdownSignalSource {
  once(signal: NodeJS.Signals, listener: () => void): unknown;
}

export interface GracefulShutdownOptions {
  timeoutMs?: number;
  signals?: NodeJS.Signals[];
  signalSource?: ShutdownSignalSource;
  exit?: (code: number) => void;
  logger?: Pick<Logger, 'log' | 'error'>;
}

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 15_000;

function resolveTimeout(timeoutMs?: number): number {
  const configured = timeoutMs ?? Number(process.env.SHUTDOWN_TIMEOUT_MS ?? DEFAULT_SHUTDOWN_TIMEOUT_MS);
  if (!Number.isFinite(configured) || configured <= 0) {
    throw new RangeError('SHUTDOWN_TIMEOUT_MS must be a positive number of milliseconds');
  }
  return configured;
}

/**
 * Enables Nest lifecycle shutdown hooks and adds a bounded fallback so a stuck
 * connection or dependency cannot keep the process alive indefinitely.
 */
export function setupGracefulShutdown(
  app: INestApplication,
  options: GracefulShutdownOptions = {},
): void {
  const timeoutMs = resolveTimeout(options.timeoutMs);
  const signalSource = options.signalSource ?? process;
  const exit = options.exit ?? ((code: number) => process.exit(code));
  const logger = options.logger ?? new Logger('GracefulShutdown');
  const signals = options.signals ?? ['SIGINT', 'SIGTERM'];

  app.enableShutdownHooks();

  for (const signal of signals) {
    signalSource.once(signal, () => {
      logger.log(`Received ${signal}; draining connections and closing resources`);
      const timer = setTimeout(() => {
        logger.error(`Graceful shutdown timed out after ${timeoutMs}ms; forcing exit`);
        exit(1);
      }, timeoutMs);
      timer.unref?.();
    });
  }
}
