import { INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { createValidationPipe } from '../src/common/validation/validation.pipe';
import { ActiveUserGuard } from '../src/users/status/active-user.guard';
import { UsersController } from '../src/users/users.controller';
import { UsersSearchService } from '../src/users/users-search.service';
import { UserService } from '../src/users/users.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('Users (e2e)', () => {
  let app: INestApplication;

  const search = { search: jest.fn() };
  const users = {
    getProfile: jest.fn(),
    updateProfile: jest.fn(),
    softDelete: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        { provide: UsersSearchService, useValue: search },
        { provide: UserService, useValue: users },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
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
            roles: (req.headers['x-test-roles'] ?? 'mentee').split(','),
          };
          return true;
        },
      })
      .overrideGuard(ActiveUserGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    app.useGlobalPipes(createValidationPipe());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());

  afterAll(() => app.close());

  it('GET /users/me returns the caller profile', async () => {
    users.getProfile.mockResolvedValue({
      id: USER_ID,
      displayName: 'Ada',
      roles: ['mentee'],
    });

    const response = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .expect(200);

    expect(users.getProfile).toHaveBeenCalledWith(USER_ID);
    expect(response.body).toMatchObject({ id: USER_ID, displayName: 'Ada' });
  });

  it('PATCH /users/me updates the caller profile', async () => {
    users.updateProfile.mockResolvedValue({
      id: USER_ID,
      displayName: 'Ada L.',
    });

    const response = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .send({ displayName: 'Ada L.' })
      .expect(200);

    expect(users.updateProfile).toHaveBeenCalledWith(USER_ID, {
      displayName: 'Ada L.',
    });
    expect(response.body).toMatchObject({ displayName: 'Ada L.' });
  });

  it('PATCH /users/me rejects unknown and invalid fields', async () => {
    const response = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .send({ displayName: 'Ada', hacker: true })
      .expect(400);

    expect(response.body).toMatchObject({ code: 'validation_failed' });
    expect(users.updateProfile).not.toHaveBeenCalled();
  });

  it('DELETE /users/me soft deletes the caller account', async () => {
    users.softDelete.mockResolvedValue({ id: USER_ID, status: 'deleted' });

    const response = await request(app.getHttpServer())
      .delete('/api/v1/users/me')
      .expect(200);

    expect(users.softDelete).toHaveBeenCalledWith(USER_ID);
    expect(response.body).toMatchObject({ status: 'deleted' });
  });

  it('GET /users stays public and delegates to the search service', async () => {
    search.search.mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 20, totalPages: 0 },
    });

    await request(app.getHttpServer()).get('/api/v1/users').expect(200);
    expect(search.search).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, limit: 20 }),
      false,
    );
  });
});
