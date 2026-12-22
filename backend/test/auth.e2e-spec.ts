import { HttpException, HttpStatus, INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { AppUnauthorizedException } from '../src/common/exceptions/app.exceptions';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';

describe('Auth (e2e)', () => {
  let app: INestApplication;
  const auth = {
    createNonce: jest.fn().mockResolvedValue({ nonce: 'n', expiresIn: 300 }),
    login: jest.fn(),
    refresh: jest.fn(),
    logout: jest.fn().mockResolvedValue(undefined),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: auth },
        {
          provide: JwtAuthGuard,
          useValue: {
            canActivate: (context: { switchToHttp: () => { getRequest: () => Record<string, unknown> } }) => {
              context.switchToHttp().getRequest().user = {
                id: 'user-1',
                wallet: `G${'A'.repeat(55)}`,
                roles: ['mentee'],
                jti: 'access-jti',
                iat: 1_700_000_000,
              };
              return true;
            },
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    auth.createNonce.mockResolvedValue({ nonce: 'n', expiresIn: 300 });
    auth.logout.mockResolvedValue(undefined);
  });

  afterAll(() => app.close());

  it('POST /auth/nonce returns a nonce for a valid wallet', async () => {
    const walletAddress = `G${'A'.repeat(55)}`;
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/nonce')
      .send({ walletAddress })
      .expect(200);
    expect(response.body.nonce).toBe('n');
  });

  it('POST /auth/login rejects a malformed body with field errors', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ walletAddress: 'nope' })
      .expect(400);
    expect(response.body.code).toBe('validation_failed');
    expect(response.body.errors.map((e: { field: string }) => e.field)).toEqual(
      expect.arrayContaining(['walletAddress', 'nonce', 'signature']),
    );
  });

  it('POST /auth/login returns an access and refresh token for a valid signature', async () => {
    auth.login.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      tokenType: 'Bearer',
      expiresIn: 900,
    });

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        walletAddress: `G${'A'.repeat(55)}`,
        nonce: 'n',
        signature: 'valid-signature',
      })
      .expect(200);

    expect(response.body).toMatchObject({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
  });

  it('POST /auth/login rejects an invalid signature with 401', async () => {
    auth.login.mockRejectedValue(new AppUnauthorizedException('Signature verification failed'));
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        walletAddress: `G${'A'.repeat(55)}`,
        nonce: 'n',
        signature: 'bad-signature',
      })
      .expect(401);
  });

  it('POST /auth/login rejects an expired nonce with 401', async () => {
    auth.login.mockRejectedValue(new AppUnauthorizedException('Nonce has expired'));
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        walletAddress: `G${'A'.repeat(55)}`,
        nonce: 'expired',
        signature: 'signature',
      })
      .expect(401);
  });

  it('POST /auth/login returns 429 when the login attempt limit is exceeded', async () => {
    auth.login.mockRejectedValue(
      new HttpException(
        { message: 'Too many login attempts', code: 'too_many_attempts' },
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        walletAddress: `G${'A'.repeat(55)}`,
        nonce: 'n',
        signature: 'signature',
      })
      .expect(429);
    expect(response.body.code).toBe('too_many_attempts');
  });

  it('POST /auth/refresh rotates a valid refresh token', async () => {
    auth.refresh.mockResolvedValue({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: 'refresh-token' })
      .expect(200);
    expect(response.body.accessToken).toBe('new-access');
    expect(auth.refresh).toHaveBeenCalledWith('refresh-token');
  });

  it('POST /auth/refresh rejects a revoked refresh token', async () => {
    auth.refresh.mockRejectedValue(new AppUnauthorizedException('Token has been revoked'));
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: 'revoked' })
      .expect(401);
  });

  it('POST /auth/logout revokes the authenticated access token', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .expect(204);
    expect(auth.logout).toHaveBeenCalledWith('user-1', 'access-jti', 1_700_000_000);
  });
});
