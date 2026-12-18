import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateProfileDto } from './dto/create-profile.dto';
import { SkillLevel } from './entities/mentee-profile.entity';
import { MenteeProfile } from './entities/mentee-profile.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { ProfilesService } from './profiles.service';
import { Role } from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';

const check = (input: object) =>
  validate(plainToInstance(CreateProfileDto, input));
const fields = async (input: object) =>
  (await check(input)).map((error) => error.property);

describe('CreateProfileDto', () => {
  const mentor = {
    profileType: 'mentor',
    bio: 'Ten years of backend experience',
    skills: ['nestjs'],
    hourlyRate: 40,
  };
  const mentee = {
    profileType: 'mentee',
    learningGoals: 'Learn distributed systems',
    skillLevel: SkillLevel.Beginner,
    interests: ['rust'],
  };

  it('accepts valid mentor and mentee payloads', async () => {
    expect(await check(mentor)).toHaveLength(0);
    expect(await check(mentee)).toHaveLength(0);
  });

  it('rejects an unknown profile type', async () => {
    expect(await fields({ ...mentor, profileType: 'admin' })).toContain(
      'profileType',
    );
  });

  it('requires mentor fields only for mentors', async () => {
    expect(await fields({ profileType: 'mentor' })).toEqual(
      expect.arrayContaining(['bio', 'skills', 'hourlyRate']),
    );
    expect(await fields({ profileType: 'mentee' })).not.toContain('bio');
  });

  it('validates types and ranges', async () => {
    const bad = await fields({
      ...mentor,
      hourlyRate: -5,
      skills: [],
    });
    expect(bad).toEqual(expect.arrayContaining(['hourlyRate', 'skills']));
    expect(await fields({ ...mentee, skillLevel: 'wizard' })).toContain(
      'skillLevel',
    );
  });
});

describe('ProfilesService.create', () => {
  function setup(existing: { mentor?: boolean; mentee?: boolean } = {}, roles: Role[] = []) {
    const user = { id: 'u1', roles } as User;
    const manager = {
      findOne: jest.fn(async (entity: unknown) =>
        entity === User ? user : null,
      ),
      exists: jest.fn(async (entity: unknown) =>
        entity === MentorProfile ? !!existing.mentor : !!existing.mentee,
      ),
      create: jest.fn((_entity: unknown, value: object) => ({ ...value })),
      save: jest.fn(async (value: object) => ({ id: 'p1', ...value })),
    };
    const dataSource = { transaction: (work: (m: unknown) => unknown) => work(manager) };
    const audit = { record: jest.fn() };
    const service = new ProfilesService(dataSource as never, audit as never);
    return { service, manager, audit, user };
  }

  const mentorDto = plainToInstance(CreateProfileDto, {
    profileType: 'mentor',
    bio: 'Ten years of backend experience',
    skills: ['nestjs'],
    hourlyRate: 40,
  });

  it('creates the profile, grants the role and writes an audit entry', async () => {
    const { service, manager, audit, user } = setup();
    const profile = await service.create('u1', mentorDto);

    expect(profile).toMatchObject({ userId: 'u1', hourlyRate: '40.00' });
    expect(user.roles.map((role) => role.name)).toEqual(['mentor']);
    expect(manager.save).toHaveBeenCalledWith(user);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'profile.created', actorId: 'u1' }),
    );
  });

  it('returns 409 when a profile of that type already exists', async () => {
    const { service, audit } = setup({ mentor: true });
    await expect(service.create('u1', mentorDto)).rejects.toMatchObject({
      status: 409,
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('still lets a mentor create a mentee profile', async () => {
    const { service, user } = setup({ mentor: true }, [
      { id: 'r1', name: 'mentor', permissions: [] },
    ]);
    const menteeDto = plainToInstance(CreateProfileDto, {
      profileType: 'mentee',
      learningGoals: 'Learn distributed systems',
      skillLevel: SkillLevel.Beginner,
      interests: ['rust'],
    });
    const profile = await service.create('u1', menteeDto);
    expect(profile).toBeInstanceOf(Object);
    expect(user.roles.map((role) => role.name)).toEqual(['mentor', 'mentee']);
  });

  it('rejects an unknown user', async () => {
    const { service, manager } = setup();
    manager.findOne.mockResolvedValue(null as never);
    await expect(service.create('missing', mentorDto)).rejects.toMatchObject({
      status: 404,
    });
  });
});
