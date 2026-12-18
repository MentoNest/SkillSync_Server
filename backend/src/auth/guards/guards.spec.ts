import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { JwtStrategy } from '../strategies/jwt.strategy';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';

const contextFor = (request: object, handler = () => undefined) =>
  ({
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => handler,
    getClass: () => class {},
  }) as unknown as ExecutionContext;

describe('JwtAuthGuard', () => {
  const jwt = new JwtService({ secret: 's' });
  const blacklist = { isRevoked: jest.fn().mockResolvedValue(false) };
  const guard = new JwtAuthGuard(
    new JwtStrategy(jwt),
    blacklist as never,
    { getAllAndOverride: () => undefined } as never,
  );
  const payload = { sub: 'u1', wallet: 'G', roles: ['admin'] };

  it('attaches the user for a valid access token', async () => {
    const token = await jwt.signAsync({ ...payload, type: 'access' });
    const request: Record<string, unknown> = {
      headers: { authorization: `Bearer ${token}` },
    };
    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.user).toEqual({
      id: 'u1',
      wallet: 'G',
      roles: ['admin'],
      jti: undefined,
    });
  });

  it('rejects a missing token', async () => {
    await expect(
      guard.canActivate(contextFor({ headers: {} })),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('rejects a refresh token used as an access token', async () => {
    const token = await jwt.signAsync({ ...payload, type: 'refresh' });
    await expect(
      guard.canActivate(
        contextFor({ headers: { authorization: `Bearer ${token}` } }),
      ),
    ).rejects.toMatchObject({ status: 401 });
  });
});

describe('RolesGuard', () => {
  const reflector = { getAllAndOverride: jest.fn() };
  const guard = new RolesGuard(reflector as unknown as Reflector);

  it('allows routes without role metadata', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    expect(guard.canActivate(contextFor({}))).toBe(true);
  });

  it('allows a user holding a required role', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin']);
    expect(
      guard.canActivate(contextFor({ user: { roles: ['admin'] } })),
    ).toBe(true);
  });

  it('forbids a user without the role', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin']);
    expect(() =>
      guard.canActivate(contextFor({ user: { roles: ['mentee'] } })),
    ).toThrow(expect.objectContaining({ status: 403 }));
  });
});
