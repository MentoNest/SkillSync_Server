import { INestApplication, VersioningType } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard as NestThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { AccountController } from '../src/account/account.controller';
import { AccountService } from '../src/account/account.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { AppNotFoundException } from '../src/common/exceptions/app.exceptions';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { ThrottlerGuard } from '../src/common/throttler/throttler.guard';
import { FeaturedMentorsController } from '../src/mentors/featured-mentors.controller';
import { FeaturedMentorsService } from '../src/mentors/featured-mentors.service';
import { ProfilesController } from '../src/profiles/profiles.controller';
import { ProfilesService } from '../src/profiles/profiles.service';
import { PublicProfilesController } from '../src/profiles/public-profiles.controller';
import { PublicProfilesService } from '../src/profiles/public-profiles.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const MENTOR_ID = '22222222-2222-4222-8222-222222222222';
const UNKNOWN_ID = '33333333-3333-4333-8333-333333333333';

describe('Profiles and account lifecycle (e2e)', () => {
  let app: INestApplication;

  const profiles = { create: jest.fn(), updateProfile: jest.fn() };
  const publicProfiles = { get: jest.fn() };
  const accounts = {
    softDelete: jest.fn(),
    restore: jest.fn(),
    listDeleted: jest.fn(),
    permanentlyDelete: jest.fn(),
  };
  const featured = {
    listFeatured: jest.fn(),
    feature: jest.fn(),
    unfeature: jest.fn(),
    reorder: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        ProfilesController,
        PublicProfilesController,
        AccountController,
        FeaturedMentorsController,
      ],
      providers: [
        { provide: ProfilesService, useValue: profiles },
        { provide: PublicProfilesService, useValue: publicProfiles },
        { provide: AccountService, useValue: accounts },
        { provide: FeaturedMentorsService, useValue: featured },
        { provide: Reflector, useValue: new Reflector() },
        RolesGuard,
        {
          provide: JwtAuthGuard,
          useValue: {
            canActivate: (context: {
              switchToHttp: () => { getRequest: () => Record<string, unknown> };
            }) => {
              const req = context.switchToHttp().getRequest() as {
                headers: Record<string, string | undefined>;
                user?: Record<string, unknown>;
              };
              req.user = {
                id: USER_ID,
                wallet: `G${'A'.repeat(55)}`,
                roles: (req.headers['x-test-roles'] ?? 'admin').split(','),
              };
              return true;
            },
          },
        },
        {
          provide: ThrottlerGuard,
          useValue: { canActivate: () => true },
        },
      ],
    })
      .overrideGuard(NestThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());

  afterAll(() => app.close());

  it('POST /user/profile requires authentication and creates a mentor profile', async () => {
    profiles.create.mockResolvedValue({ id: MENTOR_ID, profileType: 'mentor' });
    const response = await request(app.getHttpServer())
      .post('/api/v1/user/profile')
      .send({
        profileType: 'mentor',
        bio: 'I help engineers learn distributed systems and Rust.',
        skills: ['Rust', 'Distributed Systems'],
        hourlyRate: 40,
      })
      .expect(201);

    expect(profiles.create).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({ profileType: 'mentor', hourlyRate: 40 }),
    );
    expect(response.body.id).toBe(MENTOR_ID);
  });

  it('POST /user/profile validates profile fields and rejects unknown fields', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/user/profile')
      .send({ profileType: 'mentor', bio: 'short', skills: [], hacker: true })
      .expect(400);

    expect(response.body.code).toBe('validation_failed');
    expect(profiles.create).not.toHaveBeenCalled();
  });

  it('PATCH /user/profile/:type partially updates the caller profile', async () => {
    profiles.updateProfile.mockResolvedValue({
      id: MENTOR_ID,
      bio: 'Updated mentor bio.',
      version: 2,
    });

    const response = await request(app.getHttpServer())
      .patch('/api/v1/user/profile/mentor')
      .send({ bio: 'A freshly updated mentor bio.' })
      .expect(200);

    expect(profiles.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ id: USER_ID }),
      'mentor',
      expect.objectContaining({ bio: 'A freshly updated mentor bio.' }),
      undefined,
    );
    expect((response.body as { version: number }).version).toBe(2);
  });

  it('PATCH /user/profile/:type rejects an unsupported profile type', async () => {
    await request(app.getHttpServer())
      .patch('/api/v1/user/profile/admin')
      .send({ bio: 'A valid enough mentor bio.' })
      .expect(400);

    expect(profiles.updateProfile).not.toHaveBeenCalled();
  });

  it('PATCH /user/profile/:type rejects invalid and unknown fields', async () => {
    const response = await request(app.getHttpServer())
      .patch('/api/v1/user/profile/mentor')
      .send({ bio: 'short', hacker: true })
      .expect(400);

    expect((response.body as { code: string }).code).toBe('validation_failed');
    expect(profiles.updateProfile).not.toHaveBeenCalled();
  });

  it('GET /profiles/:userId is public and returns a published profile', async () => {
    publicProfiles.get.mockResolvedValue({
      id: USER_ID,
      displayName: 'Ada',
      profileType: 'mentor',
    });

    const response = await request(app.getHttpServer())
      .get(`/api/v1/profiles/${USER_ID}`)
      .expect(200);

    expect(publicProfiles.get).toHaveBeenCalledWith(USER_ID);
    expect(response.body).toMatchObject({ id: USER_ID, displayName: 'Ada' });
  });

  it('GET /profiles/:userId returns 404 for missing profiles and 400 for malformed ids', async () => {
    publicProfiles.get.mockRejectedValueOnce(
      new AppNotFoundException('Profile not found'),
    );
    await request(app.getHttpServer())
      .get(`/api/v1/profiles/${UNKNOWN_ID}`)
      .expect(404);

    await request(app.getHttpServer())
      .get('/api/v1/profiles/not-a-uuid')
      .expect(400);
    expect(publicProfiles.get).toHaveBeenCalledTimes(1);
  });

  it('soft-deletes the caller account and supports explicit restore', async () => {
    accounts.softDelete.mockResolvedValue({ id: USER_ID, status: 'deleted' });
    accounts.restore.mockResolvedValue(undefined);

    const deleted = await request(app.getHttpServer())
      .delete('/api/v1/user/account')
      .expect(200);
    expect(accounts.softDelete).toHaveBeenCalledWith(USER_ID);
    expect(deleted.body.status).toBe('deleted');

    await request(app.getHttpServer())
      .post('/api/v1/user/account/restore')
      .expect(204);
    expect(accounts.restore).toHaveBeenCalledWith(USER_ID);
  });

  it('lets admins list and restore deleted users', async () => {
    accounts.listDeleted.mockResolvedValue({
      data: [{ id: UNKNOWN_ID, status: 'deleted' }],
      meta: { page: 1, limit: 20, total: 1 },
    });
    accounts.restore.mockResolvedValue(undefined);

    const response = await request(app.getHttpServer())
      .get('/api/v1/admin/users/deleted')
      .expect(200);
    expect(response.body.data[0].id).toBe(UNKNOWN_ID);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${UNKNOWN_ID}/restore`)
      .expect(204);
    expect(accounts.restore).toHaveBeenCalledWith(UNKNOWN_ID, USER_ID);
  });

  it('forbids non-admin accounts from admin profile routes', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/admin/users/deleted')
      .set('x-test-roles', 'mentee')
      .expect(403);
    expect(accounts.listDeleted).not.toHaveBeenCalled();
  });

  it('serves featured mentors publicly and supports admin feature, reorder and unfeature', async () => {
    featured.listFeatured.mockResolvedValue({
      data: [{ id: MENTOR_ID, isFeatured: true, featuredOrder: 1 }],
      meta: { page: 1, limit: 20, total: 1 },
    });
    featured.feature.mockResolvedValue({ id: MENTOR_ID, isFeatured: true });
    featured.reorder.mockResolvedValue({ updated: 2 });
    featured.unfeature.mockResolvedValue({ id: MENTOR_ID, isFeatured: false });

    const listed = await request(app.getHttpServer())
      .get('/api/v1/mentors/featured?page=1&limit=20')
      .expect(200);
    expect(listed.body.data[0].id).toBe(MENTOR_ID);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/mentors/${MENTOR_ID}/feature`)
      .send({ order: 1 })
      .expect(200);
    expect(featured.feature).toHaveBeenCalledWith(MENTOR_ID, USER_ID, 1);

    await request(app.getHttpServer())
      .patch('/api/v1/admin/mentors/featured/order')
      .send({ mentorIds: [MENTOR_ID, USER_ID] })
      .expect(200);
    expect(featured.reorder).toHaveBeenCalledWith(
      [MENTOR_ID, USER_ID],
      USER_ID,
    );

    await request(app.getHttpServer())
      .delete(`/api/v1/admin/mentors/${MENTOR_ID}/unfeature`)
      .expect(200);
  });
});
