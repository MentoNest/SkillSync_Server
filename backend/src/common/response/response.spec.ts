import {
  BadRequestException,
  ExecutionContext,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { AllExceptionsFilter } from '../filters/all-exceptions.filter';
import { ResponseInterceptor } from './response.interceptor';
import {
  RESPONSE_MESSAGE_KEY,
  SKIP_ENVELOPE_KEY,
} from './response.decorators';

function run(payload: unknown, metadata: Record<string, unknown> = {}) {
  const reflector = {
    getAllAndOverride: (key: string) => metadata[key],
  } as unknown as Reflector;
  const request = {
    originalUrl: '/api/v1/things?x=1',
    headers: { 'x-request-id': 'req-9' },
  };
  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => ({ statusCode: 201 }),
    }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  } as unknown as ExecutionContext;
  return lastValueFrom(
    new ResponseInterceptor(reflector).intercept(context, { handle: () => of(payload) }),
  );
}

describe('ResponseInterceptor', () => {
  it('wraps plain results in the success envelope', async () => {
    const result = (await run({ id: 1 })) as Record<string, unknown>;
    expect(result).toMatchObject({
      success: true,
      statusCode: 201,
      message: 'OK',
      data: { id: 1 },
      path: '/api/v1/things?x=1',
      requestId: 'req-9',
    });
    const timestamp = result.timestamp as string;
    expect(new Date(timestamp).toISOString()).toBe(timestamp);
  });

  it('uses @ResponseMessage and maps empty results to null', async () => {
    const result = (await run(undefined, { [RESPONSE_MESSAGE_KEY]: 'Created' })) as Record<string, unknown>;
    expect(result).toMatchObject({ message: 'Created', data: null });
  });

  it('moves paginated results into data.items with meta and links', async () => {
    const meta = { page: 1, limit: 10, total: 1, totalPages: 1, hasNext: false, hasPrev: false };
    const result = (await run({ data: [{ id: 1 }], meta, links: { first: '/x' } })) as {
      data: unknown;
    };
    expect(result.data).toEqual({ items: [{ id: 1 }], meta, links: { first: '/x' } });
  });

  it('can be skipped and never wraps streams', async () => {
    expect(await run({ raw: true }, { [SKIP_ENVELOPE_KEY]: true })).toEqual({ raw: true });
    const stream = new StreamableFile(Buffer.from('x'));
    expect(await run(stream)).toBe(stream);
  });

  it('sets requestId to null when no id was assigned', async () => {
    const reflector = { getAllAndOverride: () => undefined } as unknown as Reflector;
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ url: '/x', headers: {} }),
        getResponse: () => ({ statusCode: 200 }),
      }),
      getHandler: () => () => undefined,
      getClass: () => class {},
    } as unknown as ExecutionContext;
    const result = (await lastValueFrom(
      new ResponseInterceptor(reflector).intercept(context, { handle: () => of('hi') }),
    )) as Record<string, unknown>;
    expect(result).toMatchObject({ requestId: null, data: 'hi', path: '/x' });
  });
});

const buildErrorEnvelope = (exception: unknown, request: never) =>
  new AllExceptionsFilter().buildBody(exception, request);

describe('error envelope (AllExceptionsFilter)', () => {
  const request = {
    url: '/api/v1/x',
    headers: { 'x-request-id': 'req-1' },
  } as never;

  it('uses the error envelope for HTTP exceptions', () => {
    expect(buildErrorEnvelope(new NotFoundException('gone'), request)).toMatchObject({
      success: false,
      statusCode: 404,
      error: 'Not Found',
      code: 'not_found',
      message: 'gone',
      path: '/api/v1/x',
      requestId: 'req-1',
    });
  });

  it('passes validation field errors through', () => {
    const exception = new BadRequestException({
      message: 'Validation failed',
      errors: [{ field: 'a', errors: ['bad'] }],
    });
    expect(buildErrorEnvelope(exception, request).errors).toEqual([
      { field: 'a', errors: ['bad'] },
    ]);
  });

  it('hides details of unknown errors', () => {
    const envelope = buildErrorEnvelope(new Error('secret'), request);
    expect(envelope).toMatchObject({ statusCode: 500, message: 'Internal server error' });
    expect(JSON.stringify(envelope)).not.toContain('secret');
  });
});
