import {
  Body,
  Controller,
  Get,
  INestApplication,
  Post,
  VersioningType,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { RequestIdMiddleware } from '../src/common/middleware/request-id.middleware';
import { ResponseMessage } from '../src/common/response/response.decorators';
import { ResponseInterceptor } from '../src/common/response/response.interceptor';
import { createValidationPipe } from '../src/common/validation/validation.pipe';
import { API_CONTRACT, ApiContractCase } from './contracts/api-contract';

class ContractInputDto {
  @IsString()
  name: string;
}

@Controller({ path: 'contracts', version: '1' })
class ContractSampleController {
  @Get('sample')
  @ResponseMessage('Contract sample')
  sample() {
    return { id: 'sample-1' };
  }

  @Get('items')
  items() {
    return {
      data: [{ id: 'item-1' }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false, hasPrev: false },
    };
  }

  @Post('echo')
  echo(@Body() dto: ContractInputDto) {
    return dto;
  }
}

describe('API contract (OpenAPI + response envelope)', () => {
  let app: INestApplication;
  let openApiDocument: OpenAPIObject;

  beforeAll(async () => {
    const auth = {
      createNonce: jest.fn().mockResolvedValue({ nonce: 'n', expiresIn: 300 }),
      login: jest.fn(),
      refresh: jest.fn(),
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController, ContractSampleController],
      providers: [{ provide: AuthService, useValue: auth }],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    app.use(new RequestIdMiddleware().use.bind(new RequestIdMiddleware()));
    app.useGlobalPipes(createValidationPipe());
    app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    openApiDocument = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle(API_CONTRACT.title).setVersion(API_CONTRACT.version).build(),
    );
  });

  afterAll(() => app.close());

  function expectSuccessEnvelope(body: Record<string, unknown>, contract: ApiContractCase) {
    for (const field of API_CONTRACT.successEnvelope.required) {
      expect(body).toHaveProperty(field);
    }
    expect(body.success).toBe(true);
    expect(body.statusCode).toBe(contract.status);
    expect(typeof body.message).toBe('string');
    expect(body.path).toBe(contract.path);
    expect(typeof body.path).toBe('string');
    expect(body).toHaveProperty('requestId');
    expect(new Date(body.timestamp as string).toISOString()).toBe(body.timestamp);
    if (contract.dataRequired) {
      for (const field of contract.dataRequired) {
        expect(body.data as Record<string, unknown>).toHaveProperty(field);
      }
    }
    if (contract.paginated) {
      const data = body.data as Record<string, unknown>;
      expect(Array.isArray(data.items)).toBe(true);
      expect(data.meta).toEqual(expect.any(Object));
    }
  }

  function expectErrorEnvelope(body: Record<string, unknown>, contract: ApiContractCase) {
    for (const field of API_CONTRACT.errorEnvelope.required) {
      expect(body).toHaveProperty(field);
    }
    expect(body.success).toBe(false);
    expect(body.statusCode).toBe(contract.status);
    expect(typeof body.message).toBe('string');
    expect(typeof body.error).toBe('string');
    expect(typeof body.code).toBe('string');
    expect(body.path).toBe(contract.path);
    expect(new Date(body.timestamp as string).toISOString()).toBe(body.timestamp);
    if (contract.errorCode) {
      expect(body.code).toBe(contract.errorCode);
    }
  }

  it('publishes every documented contract endpoint in the OpenAPI document', () => {
    expect(openApiDocument.openapi.startsWith(API_CONTRACT.openApi)).toBe(true);
    expect(openApiDocument.info.title).toBe(API_CONTRACT.title);

    const documentedCases = API_CONTRACT.cases.filter((contract) => contract.documented);
    expect(documentedCases.length).toBeGreaterThan(0);
    for (const contract of documentedCases) {
      const pathItem = openApiDocument.paths[contract.path] as unknown as
        | Record<string, unknown>
        | undefined;
      expect(pathItem, `missing OpenAPI path ${contract.path}`).toBeDefined();
      expect(
        pathItem?.[contract.method],
        `missing ${contract.method} on ${contract.path}`,
      ).toBeDefined();
    }
  });

  for (const contract of API_CONTRACT.cases) {
    it(contract.name, async () => {
      const agent = request(app.getHttpServer());
      const requestId = `contract-${contract.method}-${contract.path.replace(/\W+/g, '-')}`;
      let call = contract.method === 'post' ? agent.post(contract.path) : agent.get(contract.path);
      call = call.set('x-request-id', requestId);
      if (contract.payload) {
        call = call.send(contract.payload);
      }

      const response = await call.expect(contract.status);
      expect(response.headers['content-type']).toContain('application/json');
      const body = response.body as Record<string, unknown>;
      if (contract.kind === 'success') {
        expectSuccessEnvelope(body, contract);
      } else {
        expectErrorEnvelope(body, contract);
      }
      expect(response.headers['x-request-id']).toBe(requestId);
      if (contract.kind === 'error' && contract.errorFields) {
        const errors = body.errors as Array<{ field: string }>;
        expect(errors).toEqual(expect.any(Array));
        expect(errors.map((error) => error.field)).toEqual(
          expect.arrayContaining(contract.errorFields),
        );
      }
    });
  }
});
