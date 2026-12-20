import { INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { MetricsController } from '../src/metrics/metrics.controller';
import { MetricsService } from '../src/metrics/metrics.service';

describe('Metrics endpoint (e2e)', () => {
  let app: INestApplication;
  const originalToken = process.env.METRICS_TOKEN;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [MetricsController],
      providers: [MetricsService],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    await app.init();
  });

  beforeEach(() => {
    delete process.env.METRICS_TOKEN;
  });

  afterAll(async () => {
    if (originalToken === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = originalToken;
    await app.close();
  });

  it('GET /metrics returns Prometheus text exposition', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/metrics')
      .expect(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.text).toContain('process_cpu_user_seconds_total');
    expect(response.text).toContain('skillsync_info');
  });

  it('protects metrics with METRICS_TOKEN when configured', async () => {
    process.env.METRICS_TOKEN = 'scrape-token';
    await request(app.getHttpServer()).get('/api/v1/metrics').expect(401);
    const response = await request(app.getHttpServer())
      .get('/api/v1/metrics')
      .set('authorization', 'Bearer scrape-token')
      .expect(200);
    expect(response.headers['cache-control']).toContain('no-store');
  });
});
