import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SlidingWindowService } from './sliding-window.service';
import { ThrottlerGuard } from './throttler.guard';

describe('SlidingWindowService', () => {
  it('reports allowed hits with the running count', async () => {
    const redis = { client: { eval: jest.fn().mockResolvedValue([1, 3, 0]) } };
    const service = new SlidingWindowService(redis as never);
    await expect(service.hit('k', 10, 60, 1000)).resolves.toEqual({
      allowed: true,
      count: 3,
      retryAfter: 0,
    });
    const args = redis.client.eval.mock.calls[0];
    expect(args.slice(1, 6)).toEqual([1, 'k', 1000, 60000, 10]);
  });

  it('computes Retry-After from the oldest entry in the window', async () => {
    const redis = {
      client: { eval: jest.fn().mockResolvedValue([0, 10, 1000]) },
    };
    const service = new SlidingWindowService(redis as never);
    // oldest at 1000ms, window 60s, now 31000ms -> frees up at 61000ms
    const result = await service.hit('k', 10, 60, 31000);
    expect(result).toEqual({ allowed: false, count: 10, retryAfter: 30 });
  });
});

describe('ThrottlerGuard', () => {
  const originalEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...originalEnv };
  });

  function setup(request: object, options?: { limit: number; ttl: number }) {
    const response = { setHeader: jest.fn() };
    const window = {
      hit: jest.fn().mockResolvedValue({ allowed: true, count: 1, retryAfter: 0 }),
    };
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(options) };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
      getHandler: () => function login() {},
      getClass: () => class AuthController {},
    } as unknown as ExecutionContext;
    const guard = new ThrottlerGuard(
      reflector as unknown as Reflector,
      window as unknown as SlidingWindowService,
    );
    return { guard, context, response, window };
  }

  it('uses the route limit and tracks anonymous callers by IP', async () => {
    const { guard, context, window } = setup({ ip: '1.2.3.4' }, { limit: 10, ttl: 60 });
    await guard.canActivate(context);
    expect(window.hit).toHaveBeenCalledWith(
      'throttle:AuthController.login:ip:1.2.3.4',
      10,
      60,
    );
  });

  it('tracks authenticated callers by user id with the 100/min default', async () => {
    const { guard, context, window } = setup({ ip: '1.2.3.4', user: { id: 'u1' } });
    await guard.canActivate(context);
    expect(window.hit).toHaveBeenCalledWith(
      'throttle:AuthController.login:user:u1',
      100,
      60,
    );
  });

  it('uses the 20/min default for anonymous callers', async () => {
    const { guard, context, window } = setup({ ip: '1.2.3.4' });
    await guard.canActivate(context);
    expect(window.hit).toHaveBeenCalledWith(expect.any(String), 20, 60);
  });

  it('skips trusted IPs entirely', async () => {
    process.env.THROTTLE_TRUSTED_IPS = '10.0.0.1, 10.0.0.2';
    const { guard, context, window } = setup({ ip: '10.0.0.2' });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(window.hit).not.toHaveBeenCalled();
  });

  it('throws 429 with a Retry-After header when over the limit', async () => {
    const { guard, context, response, window } = setup({ ip: '1.2.3.4' });
    window.hit.mockResolvedValue({ allowed: false, count: 20, retryAfter: 42 });
    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 429 });
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '42');
  });
});
