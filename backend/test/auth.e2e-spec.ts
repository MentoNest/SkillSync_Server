import { INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';

describe('Auth (e2e)', () => {
  let app: INestApplication;
  const auth = {
    createNonce: jest.fn().mockResolvedValue({ nonce: 'n', expiresIn: 300 }),
    login: jest.fn(),
    refresh: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: auth }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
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
});
