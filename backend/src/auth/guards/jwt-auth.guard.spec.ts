import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { JwtStrategy } from '../strategies/jwt.strategy';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const jwt = new JwtService({ secret: 'secret' });
  const claims = {
    sub: 'u1',
    wallet: 'GABC',
    roles: ['mentor'],
    jti: 'jti-1',
    type: 'access',
  };

  function setup(authorization?: string, optional = false, revoked = false) {
    const request: Record<string, unknown> = {
      headers: authorization ? { authorization } : {},
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => () => undefined,
      getClass: () => class {},
    } as unknown as ExecutionContext;
    const blacklist = {
      isRevoked: jest.fn().mockResolvedValue(revoked),
      isUserRevoked: jest.fn().mockResolvedValue(false),
    };
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(optional),
    };
    const guard = new JwtAuthGuard(
      new JwtStrategy(jwt),
      blacklist as never,
      reflector as unknown as Reflector,
    );
    return { guard, context, request, blacklist };
  }

  const codeOf = async (promise: Promise<unknown>) =>
    promise.catch((error) => ({
      status: error.getStatus(),
      code: error.getResponse().code,
    }));

  it('attaches req.user for a valid token', async () => {
    const token = await jwt.signAsync(claims, { expiresIn: 60 });
    const { guard, context, request } = setup(`Bearer ${token}`);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(
      expect.objectContaining({
        id: 'u1',
        wallet: 'GABC',
        roles: ['mentor'],
        jti: 'jti-1',
        iat: expect.any(Number),
      }),
    );
  });

  it('rejects a missing token', async () => {
    const { guard, context } = setup();
    expect(await codeOf(guard.canActivate(context))).toEqual({
      status: 401,
      code: 'missing_token',
    });
  });

  it('rejects a malformed token', async () => {
    const { guard, context } = setup('Bearer not-a-jwt');
    expect(await codeOf(guard.canActivate(context))).toEqual({
      status: 401,
      code: 'invalid_token',
    });
  });

  it('rejects a token signed with another secret', async () => {
    const forged = await new JwtService({ secret: 'other' }).signAsync(claims);
    const { guard, context } = setup(`Bearer ${forged}`);
    expect(await codeOf(guard.canActivate(context))).toMatchObject({
      code: 'invalid_token',
    });
  });

  it('rejects an expired token with token_expired', async () => {
    const token = await jwt.signAsync(claims, { expiresIn: -10 });
    const { guard, context } = setup(`Bearer ${token}`);
    expect(await codeOf(guard.canActivate(context))).toEqual({
      status: 401,
      code: 'token_expired',
    });
  });

  it('rejects a blacklisted token with token_revoked', async () => {
    const token = await jwt.signAsync(claims, { expiresIn: 60 });
    const { guard, context, blacklist } = setup(`Bearer ${token}`, false, true);
    expect(await codeOf(guard.canActivate(context))).toEqual({
      status: 401,
      code: 'token_revoked',
    });
    expect(blacklist.isRevoked).toHaveBeenCalledWith('jti-1');
  });

  it('rejects a token revoked for all user sessions', async () => {
    const token = await jwt.signAsync(claims, { expiresIn: 60 });
    const { guard, context, blacklist } = setup(`Bearer ${token}`);
    blacklist.isUserRevoked.mockResolvedValue(true);

    expect(await codeOf(guard.canActivate(context))).toEqual({
      status: 401,
      code: 'token_revoked',
    });
    expect(blacklist.isUserRevoked).toHaveBeenCalledWith(
      'u1',
      expect.any(Number),
    );
  });

  it('lets anonymous callers through in optional mode', async () => {
    const { guard, context, request } = setup(undefined, true);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('treats a bad token as anonymous in optional mode', async () => {
    const { guard, context, request } = setup('Bearer junk', true);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });
});
