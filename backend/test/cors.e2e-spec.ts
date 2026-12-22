import { Controller, Get, INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createCorsOptions } from '../src/config/cors';

@Controller({ path: 'demo', version: '1' })
class CorsDemoController {
  @Get()
  get() {
    return { ok: true };
  }
}

describe('CORS (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CorsDemoController],
    }).compile();
    app = moduleRef.createNestApplication();
    app.enableCors(
      createCorsOptions({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.skillsync.io',
      }),
    );
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    await app.init();
  });

  afterAll(() => app.close());

  it('allows whitelisted cross-origin requests with credentials', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/demo')
      .set('origin', 'https://app.skillsync.io')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBe(
      'https://app.skillsync.io',
    );
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers.vary).toContain('Origin');
  });

  it('answers preflight requests with allowed methods and headers', async () => {
    const response = await request(app.getHttpServer())
      .options('/api/v1/demo')
      .set('origin', 'https://app.skillsync.io')
      .set('access-control-request-method', 'POST')
      .set('access-control-request-headers', 'authorization,content-type')
      .expect(204);

    expect(response.headers['access-control-allow-origin']).toBe(
      'https://app.skillsync.io',
    );
    expect(response.headers['access-control-allow-methods']).toContain('PATCH');
    expect(response.headers['access-control-allow-headers']).toContain('Authorization');
    expect(response.headers['access-control-max-age']).toBe('86400');
  });
});
