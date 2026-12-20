import { SessionInvalidationService } from './session-invalidation.service';

describe('SessionInvalidationService', () => {
  const redis = { set: jest.fn(), get: jest.fn() };
  const service = new SessionInvalidationService(redis as never);

  beforeEach(() => jest.clearAllMocks());

  it('writes a token-valid-after marker in seconds for eight days', async () => {
    await service.invalidateAll('user-1', 1_700_000_500_000);

    expect(redis.set).toHaveBeenCalledWith(
      'auth:tokens-valid-after:user-1',
      '1700000500',
      8 * 24 * 60 * 60,
    );
  });

  it('accepts tokens when no invalidation marker exists', async () => {
    redis.get.mockResolvedValue(null);

    await expect(service.isTokenValid('user-1', 10)).resolves.toBe(true);
  });

  it('accepts only tokens issued after the invalidation marker', async () => {
    redis.get.mockResolvedValue('100');

    await expect(service.isTokenValid('user-1', 101)).resolves.toBe(true);
    await expect(service.isTokenValid('user-1', 100)).resolves.toBe(false);
    await expect(service.isTokenValid('user-1', 50)).resolves.toBe(false);
  });

  it('rejects tokens without an issued-at timestamp once invalidated', async () => {
    redis.get.mockResolvedValue('100');

    await expect(service.isTokenValid('user-1')).resolves.toBe(false);
  });
});
