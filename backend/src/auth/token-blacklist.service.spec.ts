import { TokenBlacklistService } from './token-blacklist.service';

describe('TokenBlacklistService', () => {
  let redis: { set: jest.Mock; get: jest.Mock };
  let service: TokenBlacklistService;

  beforeEach(() => {
    redis = { set: jest.fn().mockResolvedValue('OK'), get: jest.fn() };
    service = new TokenBlacklistService(redis as never);
  });

  afterEach(() => jest.useRealTimers());

  it('stores a revocation marker until the token expiry', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const exp = Math.floor(Date.now() / 1000) + 120;

    await service.revoke('jti-1', exp);

    expect(redis.set).toHaveBeenCalledWith('auth:blacklist:jti-1', '1', 120);
  });

  it('uses a one-second minimum TTL for already-expired tokens', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T00:00:00Z'));

    await service.revoke('old-jti', Math.floor(Date.now() / 1000) - 60);

    expect(redis.set).toHaveBeenCalledWith('auth:blacklist:old-jti', '1', 1);
  });

  it('reports revoked only when a marker exists', async () => {
    redis.get.mockResolvedValueOnce('1').mockResolvedValueOnce(null);

    await expect(service.isRevoked('jti-1')).resolves.toBe(true);
    await expect(service.isRevoked('jti-2')).resolves.toBe(false);
    expect(redis.get).toHaveBeenNthCalledWith(1, 'auth:blacklist:jti-1');
    expect(redis.get).toHaveBeenNthCalledWith(2, 'auth:blacklist:jti-2');
  });

  it('reports user revocation only for tokens issued at or before it', async () => {
    redis.get.mockResolvedValue('100');

    await expect(service.isUserRevoked('u1', 99)).resolves.toBe(true);
    await expect(service.isUserRevoked('u1', 101)).resolves.toBe(false);
    expect(redis.get).toHaveBeenCalledWith('auth:user-revoked:u1');
  });
});
