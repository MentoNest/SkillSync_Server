import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AppUnauthorizedException,
  ErrorCode,
} from '../exceptions/app.exceptions';
import { AllExceptionsFilter } from './all-exceptions.filter';
import {
  formatValidationErrors,
  validationExceptionFactory,
} from './validation-errors';

const request = {
  url: '/api/v1/things',
  headers: { 'x-request-id': 'req-1' },
} as unknown as Request;

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  const originalEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it('maps known HTTP exceptions with the standard envelope', () => {
    const body = filter.buildBody(new NotFoundException('nope'), request);
    expect(body).toMatchObject({
      statusCode: 404,
      message: 'nope',
      error: 'Not Found',
      code: 'not_found',
      path: '/api/v1/things',
      requestId: 'req-1',
    });
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
  });

  it('keeps custom error codes from app exceptions', () => {
    const body = filter.buildBody(
      new AppUnauthorizedException('bad sig', ErrorCode.InvalidSignature),
      request,
    );
    expect(body.statusCode).toBe(401);
    expect(body.code).toBe('invalid_signature');
  });

  it('hides internals of unknown errors', () => {
    process.env.NODE_ENV = 'production';
    const body = filter.buildBody(new Error('db password leaked'), request);
    expect(body.statusCode).toBe(500);
    expect(body.message).toBe('Internal server error');
    expect(body.stack).toBeUndefined();
  });

  it('exposes stack traces outside production only', () => {
    process.env.NODE_ENV = 'development';
    expect(
      filter.buildBody(new Error('boom'), request).stack,
    ).toBeDefined();
    process.env.NODE_ENV = 'production';
    expect(
      filter.buildBody(new ForbiddenException(), request).stack,
    ).toBeUndefined();
  });

  it('returns null requestId when none was assigned', () => {
    const body = filter.buildBody(new BadRequestException('x'), {
      url: '/x',
      headers: {},
    } as unknown as Request);
    expect(body.requestId).toBeNull();
  });
});

describe('validation error formatting', () => {
  it('flattens nested errors into field/errors pairs', () => {
    const result = formatValidationErrors([
      { property: 'name', constraints: { isString: 'name must be a string' } },
      {
        property: 'address',
        children: [
          { property: 'city', constraints: { isNotEmpty: 'city required' } },
        ],
      },
    ] as never);
    expect(result).toEqual([
      { field: 'name', errors: ['name must be a string'] },
      { field: 'address.city', errors: ['city required'] },
    ]);
  });

  it('builds a 400 with the validation_failed code', () => {
    const exception = validationExceptionFactory([
      { property: 'a', constraints: { isString: 'a must be a string' } },
    ] as never);
    const body = new AllExceptionsFilter().buildBody(exception, request);
    expect(body.statusCode).toBe(400);
    expect(body.code).toBe('validation_failed');
    expect(body.errors).toEqual([
      { field: 'a', errors: ['a must be a string'] },
    ]);
  });
});
