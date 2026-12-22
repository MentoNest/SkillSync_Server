import { plainToInstance } from 'class-transformer';
import { AuthUser } from '../auth/auth.types';
import {
  parseProfilePatch,
  ProfilePatchDto,
  UpdateMenteeProfileDto,
  UpdateMentorProfileDto,
} from './dto/update-profile.dto';
import { ProfilesService } from './profiles.service';

const actor = (id: string, roles: string[]): AuthUser => ({
  id,
  roles,
  wallet: `G${'A'.repeat(55)}`,
});

interface AuditRecordInput {
  action: string;
  actorId: string;
  targetId: string;
  metadata: Record<string, unknown>;
}

function setup(profile: Record<string, unknown> | null) {
  const manager = {
    findOne: jest.fn(() => Promise.resolve(profile)),
    save: jest.fn((entity: unknown) => Promise.resolve(entity)),
  };
  const dataSource = {
    transaction: (work: (m: unknown) => unknown) => work(manager),
  };
  const audit = {
    record: jest.fn<Promise<{ id: string }>, [AuditRecordInput]>(() =>
      Promise.resolve({ id: 'a1' }),
    ),
  };
  const service = new ProfilesService(dataSource as never, audit as never);
  return { service, manager, audit };
}

const mentorPatch = (input: object) =>
  plainToInstance(UpdateMentorProfileDto, input) as ProfilePatchDto;
const menteePatch = (input: object) =>
  plainToInstance(UpdateMenteeProfileDto, input) as ProfilePatchDto;

describe('parseProfilePatch', () => {
  it('accepts a partial mentor payload and returns the matching DTO', async () => {
    const result = await parseProfilePatch('mentor', {
      bio: 'A thorough mentor bio.',
    });
    expect(result.profileType).toBe('mentor');
    expect(result.dto).toBeInstanceOf(UpdateMentorProfileDto);
  });

  it('accepts a partial mentee payload', async () => {
    const result = await parseProfilePatch('mentee', {
      skillLevel: 'advanced',
    });
    expect(result.profileType).toBe('mentee');
    expect(result.dto).toBeInstanceOf(UpdateMenteeProfileDto);
  });

  it('rejects an unsupported profile type', async () => {
    await expect(parseProfilePatch('admin', {})).rejects.toMatchObject({
      status: 400,
    });
  });

  it('rejects unknown fields', async () => {
    await expect(
      parseProfilePatch('mentor', { isVerified: true }),
    ).rejects.toMatchObject({ response: { code: 'validation_failed' } });
  });

  it('reports each invalid field with a message', async () => {
    const error = (await parseProfilePatch('mentor', {
      bio: 'short',
      skills: [],
      hourlyRate: -1,
    }).catch((thrown: unknown) => thrown)) as {
      response: { code: string; errors: Array<{ field: string }> };
    };

    expect(error.response.code).toBe('validation_failed');
    expect(error.response.errors.map((entry) => entry.field)).toEqual(
      expect.arrayContaining(['bio', 'skills', 'hourlyRate']),
    );
  });

  it('sanitizes surrounding whitespace on strings and array entries', async () => {
    const { dto } = await parseProfilePatch('mentor', {
      bio: '  A padded mentor bio.  ',
      skills: [' rust ', 'nestjs '],
    });
    expect((dto as UpdateMentorProfileDto).bio).toBe('A padded mentor bio.');
    expect((dto as UpdateMentorProfileDto).skills).toEqual(['rust', 'nestjs']);
  });
});

describe('ProfilesService.updateProfile', () => {
  it('applies a partial mentor update, bumps the version and audits each change', async () => {
    const profile = {
      id: 'p1',
      userId: 'u1',
      bio: 'Original mentor bio.',
      skills: ['nestjs'],
      hourlyRate: '40.00',
      expertise: null,
      version: 1,
    };
    const { service, manager, audit } = setup(profile);

    const result = await service.updateProfile(
      actor('u1', ['mentor']),
      'mentor',
      mentorPatch({
        bio: '  Updated mentor bio.  ',
        hourlyRate: 55,
        expertise: ['redis', 'postgres'],
      }),
    );

    expect(result).toBe(profile);
    expect(profile.bio).toBe('Updated mentor bio.');
    expect(profile.hourlyRate).toBe('55.00');
    expect(profile.expertise).toEqual(['redis', 'postgres']);
    expect(profile.version).toBe(2);
    expect(manager.save).toHaveBeenCalledWith(profile);
    expect(audit.record).toHaveBeenCalledTimes(3);
    expect(audit.record).toHaveBeenCalledWith({
      action: 'profile.mentor.updated',
      actorId: 'u1',
      targetId: 'p1',
      metadata: {
        profileType: 'mentor',
        field: 'bio',
        oldValue: 'Original mentor bio.',
        newValue: 'Updated mentor bio.',
      },
    });
    expect(audit.record).toHaveBeenCalledWith({
      action: 'profile.mentor.updated',
      actorId: 'u1',
      targetId: 'p1',
      metadata: {
        profileType: 'mentor',
        field: 'hourlyRate',
        oldValue: '40.00',
        newValue: '55.00',
      },
    });
    expect(audit.record).toHaveBeenCalledWith({
      action: 'profile.mentor.updated',
      actorId: 'u1',
      targetId: 'p1',
      metadata: {
        profileType: 'mentor',
        field: 'expertise',
        oldValue: null,
        newValue: ['redis', 'postgres'],
      },
    });
  });

  it('updates a mentee profile and bumps its version', async () => {
    const profile = {
      id: 'p2',
      userId: 'u1',
      learningGoals: 'Original learning goals.',
      skillLevel: 'beginner',
      interests: ['rust'],
      timeCommitmentHoursPerWeek: 5,
      version: 3,
    };
    const { service, manager, audit } = setup(profile);

    await service.updateProfile(
      actor('u1', ['mentee']),
      'mentee',
      menteePatch({ skillLevel: 'advanced', timeCommitmentHoursPerWeek: 12 }),
    );

    expect(profile.skillLevel).toBe('advanced');
    expect(profile.timeCommitmentHoursPerWeek).toBe(12);
    expect(profile.version).toBe(4);
    expect(manager.save).toHaveBeenCalledWith(profile);
    expect(audit.record).toHaveBeenCalledTimes(2);
  });

  it('is a no-op when the provided fields are unchanged', async () => {
    const profile = {
      id: 'p1',
      userId: 'u1',
      bio: 'Unchanged mentor bio.',
      skills: ['nestjs'],
      version: 1,
    };
    const { service, manager, audit } = setup(profile);

    const result = await service.updateProfile(
      actor('u1', ['mentor']),
      'mentor',
      mentorPatch({ bio: 'Unchanged mentor bio.', skills: ['nestjs'] }),
    );

    expect(result).toBe(profile);
    expect(manager.save).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(profile.version).toBe(1);
  });

  it('forbids a non-owner, non-admin from editing another profile', async () => {
    const { service, manager } = setup({ id: 'p1', userId: 'u1', version: 1 });

    await expect(
      service.updateProfile(
        actor('u2', ['mentor']),
        'mentor',
        mentorPatch({ bio: 'A takeover bio.' }),
        'u1',
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(manager.findOne).not.toHaveBeenCalled();
  });

  it('requires the matching role to edit a mentor profile', async () => {
    const { service } = setup({ id: 'p1', userId: 'u1', version: 1 });

    await expect(
      service.updateProfile(
        actor('u1', ['mentee']),
        'mentor',
        mentorPatch({ bio: 'A mentee trying to edit.' }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('lets an admin edit any profile', async () => {
    const profile = { id: 'p1', userId: 'u1', bio: 'Old bio.', version: 1 };
    const { service } = setup(profile);

    await service.updateProfile(
      actor('admin1', ['admin']),
      'mentor',
      mentorPatch({ bio: 'Admin-updated bio.' }),
      'u1',
    );

    expect(profile.bio).toBe('Admin-updated bio.');
    expect(profile.version).toBe(2);
  });

  it('returns 404 when the profile does not exist', async () => {
    const { service } = setup(null);

    await expect(
      service.updateProfile(
        actor('u1', ['mentor']),
        'mentor',
        mentorPatch({ bio: 'A valid mentor bio.' }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('rejects an update that provides no fields', async () => {
    const { service, manager } = setup({ id: 'p1', userId: 'u1', version: 1 });

    await expect(
      service.updateProfile(actor('u1', ['mentor']), 'mentor', mentorPatch({})),
    ).rejects.toMatchObject({ status: 400 });
    expect(manager.findOne).not.toHaveBeenCalled();
  });
});
