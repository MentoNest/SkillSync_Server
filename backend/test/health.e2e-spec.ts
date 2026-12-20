import { INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { HealthController } from '../src/health/health.controller';
import { HealthService } from '../src/health/health.service';

describe('Health endpoints (e2e)', () => {
  let app: INestApplication;
  const health = {
    liveness: jest.fn(),
    readiness: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: HealthService, useValue: health }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());
  afterAll(() => app.close());

  it('GET /health/live returns a raw liveness payload', async () => {
    health.liveness.mockReturnValue({
      status: 'ok',
      service: 'skillsync-api',
      version: '1.0.0',
      uptimeSeconds: 12,
      timestamp: '2026-01-01T00:00:00.000Z',
    });
    const response = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .expect(200);
    expect(response.body).toMatchObject({ status: 'ok', service: 'skillsync-api' });
    expect(response.body.success).toBeUndefined();
  });

  it('GET /health/ready returns 200 when dependencies are up', async () => {
    health.readiness.mockResolvedValue({
      status: 'ok',
      version: '1.0.0',
      uptimeSeconds: 12,
      timestamp: '2026-01-01T00:00:00.000Z',
      services: {
        database: { status: 'up', latencyMs: 2 },
        redis: { status: 'up', latencyMs: 1 },
      },
    });
    const response = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200);
    expect(response.body.services.database.status).toBe('up');
    expect(response.body.services.redis.status).toBe('up');
  });

  it('GET /health and /health/ready return 503 when a dependency is down', async () => {
    health.readiness.mockResolvedValue({
      status: 'error',
      version: '1.0.0',
      uptimeSeconds: 12,
      timestamp: '2026-01-01T00:00:00.000Z',
      services: {
        database: { status: 'up', latencyMs: 2 },
        redis: { status: 'down', latencyMs: 2000 },
      },
    });
    await request(app.getHttpServer()).get('/api/v1/health').expect(503);
    const ready = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(503);
    expect(ready.body.status).toBe('error');
  });
});
