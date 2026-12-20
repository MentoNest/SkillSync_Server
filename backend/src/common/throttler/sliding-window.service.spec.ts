import { SlidingWindowService } from './sliding-window.service';

describe('SlidingWindowService', () => {
  const evalMock = jest.fn();
  const redis = { client: { eval: evalMock } };
  const service = new SlidingWindowService(redis as never);

  beforeEach(() => evalMock.mockReset());

  it('records an allowed request inside the window', async () => {
    evalMock.mockResolvedValue([1, 3, 0]);

    const result = await service.hit('throttle:login:wallet', 5, 60, 10_000);

    expect(result).toEqual({ allowed: true, count: 3, retryAfter: 0 });
    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'throttle:login:wallet',
      10_000,
      60_000,
      5,
      expect.stringMatching(/^10000:/),
    );
  });

  it('rejects a request at the limit and computes retry seconds', async () => {
    evalMock.mockResolvedValue([0, 5, 70_001]);

    const result = await service.hit('throttle:login:wallet', 5, 60, 100_000);

    expect(result).toEqual({ allowed: false, count: 5, retryAfter: 31 });
  });

  it('clamps retryAfter to at least one second', async () => {
    evalMock.mockResolvedValue([0, 5, 40_000]);

    const result = await service.hit('throttle:login:wallet', 5, 60, 100_000);

    expect(result).toEqual({ allowed: false, count: 5, retryAfter: 1 });
  });

  it('propagates Redis evaluation errors', async () => {
    evalMock.mockRejectedValue(new Error('redis down'));

    await expect(service.hit('throttle:login:wallet', 5, 60)).rejects.toThrow(
      'redis down',
    );
  });
});
