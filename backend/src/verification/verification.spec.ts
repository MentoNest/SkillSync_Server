import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RolesGuard } from '../common/auth/roles.guard';
import { VerifyMentorDto } from './dto/verification.dto';
import { VerificationService } from './verification.service';

describe('VerifyMentorDto', () => {
  const run = (input: object) =>
    validate(plainToInstance(VerifyMentorDto, input));

  it('requires at least one verification method', async () => {
    expect((await run({ methods: [] })).length).toBeGreaterThan(0);
    expect(await run({ methods: ['email'] })).toHaveLength(0);
  });

  it('rejects unknown methods', async () => {
    expect((await run({ methods: ['magic'] })).length).toBeGreaterThan(0);
  });
});

describe('RolesGuard', () => {
  const contextFor = (user?: { roles: string[] }) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
      getHandler: () => () => undefined,
      getClass: () => class {},
    }) as unknown as ExecutionContext;
  const guardFor = (required?: string[]) =>
    new RolesGuard({
      getAllAndOverride: () => required,
    } as unknown as Reflector);

  it('allows admins and rejects everyone else with 403', () => {
    expect(guardFor(['admin']).canActivate(contextFor({ roles: ['admin'] }))).toBe(true);
    expect(() =>
      guardFor(['admin']).canActivate(contextFor({ roles: ['mentor'] })),
    ).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => guardFor(['admin']).canActivate(contextFor())).toThrow(
      expect.objectContaining({ status: 403 }),
    );
  });
});

describe('VerificationService', () => {
  function setup(mentor: Record<string, unknown> | null) {
    const mentors = {
      findOne: jest.fn().mockResolvedValue(mentor),
      save: jest.fn(async (value) => value),
    };
    const requests = {
      update: jest.fn(),
      exists: jest.fn().mockResolvedValue(false),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
    };
    const audit = { record: jest.fn() };
    const publicProfiles = { invalidate: jest.fn() };
    const service = new VerificationService(
      mentors as never,
      requests as never,
      audit as never,
      publicProfiles as never,
    );
    return { service, mentors, requests, audit, publicProfiles };
  }

  it('verifies a mentor, audits it and busts the public cache', async () => {
    const { service, audit, publicProfiles } = setup({ id: 'm1', userId: 'u1' });
    const result = await service.verify('m1', 'admin-1', {
      methods: ['email' as never],
      notes: 'checked ID',
    });
    expect(result).toMatchObject({
      isVerified: true,
      verifiedBy: 'admin-1',
      verificationNotes: 'checked ID',
    });
    expect(result.verifiedAt).toBeInstanceOf(Date);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'mentor.verified', targetId: 'm1' }),
    );
    expect(publicProfiles.invalidate).toHaveBeenCalledWith('u1');
  });

  it('revokes verification and clears internal fields', async () => {
    const { service, audit } = setup({
      id: 'm1',
      userId: 'u1',
      isVerified: true,
      verifiedBy: 'a',
      verificationNotes: 'x',
    });
    const result = await service.revoke('m1', 'admin-1');
    expect(result).toMatchObject({
      isVerified: false,
      verifiedBy: null,
      verificationNotes: null,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'mentor.verification_revoked' }),
    );
  });

  it('404s for an unknown mentor', async () => {
    const { service } = setup(null);
    await expect(service.verify('x', 'a', { methods: [] })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('creates an admin task when a mentor requests verification', async () => {
    const { service, requests } = setup({ id: 'm1', isVerified: false });
    await service.requestVerification('u1', { message: 'please' });
    expect(requests.save).toHaveBeenCalledWith(
      expect.objectContaining({ mentorId: 'm1', requestedBy: 'u1' }),
    );
  });

  it('rejects duplicate requests and already verified mentors', async () => {
    const dup = setup({ id: 'm1', isVerified: false });
    dup.requests.exists.mockResolvedValue(true);
    await expect(dup.service.requestVerification('u1', {})).rejects.toMatchObject({
      status: 409,
    });
    const done = setup({ id: 'm1', isVerified: true });
    await expect(done.service.requestVerification('u1', {})).rejects.toMatchObject({
      status: 409,
    });
  });
});
