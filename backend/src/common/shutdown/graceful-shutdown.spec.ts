import { EventEmitter } from 'events';
import { INestApplication, Logger } from '@nestjs/common';
import { setupGracefulShutdown } from './graceful-shutdown';

describe('setupGracefulShutdown', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('enables Nest shutdown hooks and attaches handlers for SIGINT and SIGTERM', () => {
    const app = { enableShutdownHooks: jest.fn() } as unknown as INestApplication;
    const signals = new EventEmitter();

    setupGracefulShutdown(app, { signalSource: signals, timeoutMs: 1000 });

    expect(app.enableShutdownHooks).toHaveBeenCalledTimes(1);
    expect(signals.listenerCount('SIGINT')).toBe(1);
    expect(signals.listenerCount('SIGTERM')).toBe(1);
  });

  it('logs when a termination signal is received without forcing an immediate exit', () => {
    jest.useFakeTimers();
    const app = { enableShutdownHooks: jest.fn() } as unknown as INestApplication;
    const signals = new EventEmitter();
    const log = jest.fn();
    const error = jest.fn();
    const exit = jest.fn();

    setupGracefulShutdown(app, {
      signalSource: signals,
      timeoutMs: 5000,
      logger: { log, error } as unknown as Pick<Logger, 'log' | 'error'>,
      exit,
    });
    signals.emit('SIGTERM');
    jest.advanceTimersByTime(4999);

    expect(log).toHaveBeenCalledWith(expect.stringContaining('SIGTERM'));
    expect(exit).not.toHaveBeenCalled();
  });

  it('forces a non-zero exit when graceful shutdown exceeds the timeout', () => {
    jest.useFakeTimers();
    const app = { enableShutdownHooks: jest.fn() } as unknown as INestApplication;
    const signals = new EventEmitter();
    const log = jest.fn();
    const error = jest.fn();
    const exit = jest.fn();

    setupGracefulShutdown(app, {
      signalSource: signals,
      timeoutMs: 250,
      logger: { log, error } as unknown as Pick<Logger, 'log' | 'error'>,
      exit,
    });
    signals.emit('SIGINT');
    jest.advanceTimersByTime(250);

    expect(log).toHaveBeenCalledWith(expect.stringContaining('SIGINT'));
    expect(error).toHaveBeenCalledWith(expect.stringContaining('timed out after 250ms'));
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('rejects an invalid shutdown timeout', () => {
    const app = { enableShutdownHooks: jest.fn() } as unknown as INestApplication;

    expect(() =>
      setupGracefulShutdown(app, { signalSource: new EventEmitter(), timeoutMs: 0 }),
    ).toThrow(RangeError);
  });
});
