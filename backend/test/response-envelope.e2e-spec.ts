import {
  Body,
  Controller,
  Get,
  INestApplication,
  Post,
  VersioningType,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';
import { RequestIdMiddleware } from '../src/common/middleware/request-id.middleware';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { ResponseMessage } from '../src/common/response/response.decorators';
import { ResponseInterceptor } from '../src/common/response/response.interceptor';
import { createValidationPipe } from '../src/common/validation/validation.pipe';

class NameDto {
  @IsString()
  name: string;
}

@Controller({ path: 'demo', version: '1' })
class DemoController {
  @Get()
  @ResponseMessage('Fetched')
  one() {
    return { id: 1 };
  }

  @Get('list')
  list() {
    return {
      data: [{ id: 1 }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false, hasPrev: false },
    };
  }

  @Post()
  create(@Body() dto: NameDto) {
    return dto;
  }
}

describe('Response envelope (e2e, controller level)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [DemoController],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    app.use(new RequestIdMiddleware().use.bind(new RequestIdMiddleware()));
    app.useGlobalPipes(createValidationPipe());
    app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(() => app.close());

  it('wraps successful responses and echoes the request id', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/demo')
      .set('x-request-id', 'abc-123')
      .expect(200);
    expect(response.body).toMatchObject({
      success: true,
      statusCode: 200,
      message: 'Fetched',
      data: { id: 1 },
      path: '/api/v1/demo',
      requestId: 'abc-123',
    });
    expect(new Date(response.body.timestamp).toISOString()).toBe(response.body.timestamp);
    expect(response.headers['x-request-id']).toBe('abc-123');
  });

  it('puts pagination metadata in data for list responses', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/demo/list').expect(200);
    expect(response.body.data.items).toEqual([{ id: 1 }]);
    expect(response.body.data.meta.total).toBe(1);
    expect(response.body.requestId).toEqual(expect.any(String));
  });

  it('returns the error envelope for validation failures', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/demo')
      .send({ name: 5, extra: true })
      .expect(400);
    expect(response.body).toMatchObject({
      success: false,
      statusCode: 400,
      error: 'Bad Request',
      code: 'validation_failed',
      path: '/api/v1/demo',
    });
    expect(response.body.requestId).toEqual(expect.any(String));
    expect(response.body.errors.map((e: { field: string }) => e.field).sort()).toEqual([
      'extra',
      'name',
    ]);
  });

  it('returns the error envelope for unknown routes', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/missing').expect(404);
    expect(response.body).toMatchObject({ success: false, statusCode: 404 });
  });
});
