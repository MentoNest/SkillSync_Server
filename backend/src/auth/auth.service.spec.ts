import { HttpException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Keypair } from '@stellar/stellar-sdk';
import { AuthService, LOGIN_ATTEMPT_LIMIT } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { WalletStrategy } from './strategies/wallet.strategy';

class FakeRedis {
  store = new Map<string, string>();
  counters = new Map<string, number>();
  async set(key: string, value: string) {
    this.store.set(key, value);
  }
  async getdel(key: string) {
    const value = this.store.get(key) ?? null;
    this.store.delete(key);
    return value;
  }
  async incr(key: string) {
    const next = (this.counters.get(key) ?? 0) + 1;
    this.counters.set(key, next);
    return next;
  }
  async expire() {}
}

function setup() {
  const redis = new FakeRedis();
  const saved: Record<string, unknown>[] = [];
  const users = {
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn((value) => ({ id: 'user-1', ...value })),
    save: jest.fn(async (value) => {
      saved.push(value);
      return value;
    }),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const jwt = new JwtService({ secret: 'test-secret' });
  const service = new AuthService(
    users as never,
    redis as never,
    jwt,
    new WalletStrategy(),
    new JwtStrategy(jwt),
    audit as never,
  );
  return { service, redis, users, audit, jwt };
}

describe('AuthService', () => {
  const keypair = Keypair.random();
  const walletAddress = keypair.publicKey();
  const sign = (message: string) =>
    keypair.sign(Buffer.from(message)).toString('base64');

  it('logs in with a valid signature and returns both tokens', async () => {
    const { service, audit, users, jwt } = setup();
    const { nonce } = await service.createNonce({ walletAddress });

    const tokens = await service.login({
      walletAddress,
      nonce,
      signature: sign(nonce),
    });

    expect(tokens.tokenType).toBe('Bearer');
    const access = await jwt.verifyAsync(tokens.accessToken);
    expect(access).toMatchObject({ wallet: walletAddress, type: 'access' });
    const refresh = await jwt.verifyAsync(tokens.refreshToken);
    expect(refresh.type).toBe('refresh');
    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({ walletAddress }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.login.success' }),
    );
  });

  it('rejects an invalid signature and still burns the nonce', async () => {
    const { service, redis, audit } = setup();
    const { nonce } = await service.createNonce({ walletAddress });
    const other = Keypair.random();

    await expect(
      service.login({
        walletAddress,
        nonce,
        signature: other.sign(Buffer.from(nonce)).toString('base64'),
      }),
    ).rejects.toMatchObject({ status: 401 });

    expect(redis.store.size).toBe(0);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.login.failure' }),
    );
  });

  it('rejects a replayed nonce', async () => {
    const { service } = setup();
    const { nonce } = await service.createNonce({ walletAddress });
    const dto = { walletAddress, nonce, signature: sign(nonce) };

    await service.login(dto);
    await expect(service.login(dto)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects an expired nonce before verifying the signature', async () => {
    const { service, redis } = setup();
    const { nonce } = await service.createNonce({ walletAddress });
    const key = [...redis.store.keys()][0];
    const stored = JSON.parse(redis.store.get(key)!);
    redis.store.set(
      key,
      JSON.stringify({ ...stored, expiresAt: Date.now() - 1 }),
    );

    await expect(
      service.login({ walletAddress, nonce, signature: sign(nonce) }),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('blocks more than 10 attempts per wallet in the window', async () => {
    const { service } = setup();
    for (let i = 0; i < LOGIN_ATTEMPT_LIMIT; i++) {
      await service
        .login({ walletAddress, nonce: 'x', signature: 'AAAA' })
        .catch(() => undefined);
    }
    const error = await service
      .login({ walletAddress, nonce: 'x', signature: 'AAAA' })
      .catch((e: HttpException) => e);
    expect((error as HttpException).getStatus()).toBe(429);
  });

  it('refreshes tokens from a valid refresh token only', async () => {
    const { service, users, jwt } = setup();
    users.findOne.mockResolvedValue({
      id: 'user-1',
      walletAddress,
      roles: [{ name: 'admin' }],
    });
    const refreshToken = await jwt.signAsync({
      sub: 'user-1',
      wallet: walletAddress,
      roles: [],
      type: 'refresh',
    });
    const accessToken = await jwt.signAsync({
      sub: 'user-1',
      wallet: walletAddress,
      roles: [],
      type: 'access',
    });

    const tokens = await service.refresh(refreshToken);
    expect((await jwt.verifyAsync(tokens.accessToken)).roles).toEqual([
      'admin',
    ]);
    await expect(service.refresh(accessToken)).rejects.toMatchObject({
      status: 401,
    });
  });

  it('records a global session revocation for the user', async () => {
    const { service, redis, audit } = setup();

    await service.revokeAll('user-1');

    expect(redis.store.get('auth:user-revoked:user-1')).toBeDefined();
    expect(audit.record).toHaveBeenCalledWith({
      action: 'auth.revoke_all',
      actorId: 'user-1',
    });
  });
});
