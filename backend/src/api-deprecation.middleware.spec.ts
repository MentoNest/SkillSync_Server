import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { ApiDeprecationMiddleware } from './api-deprecation.middleware';

describe('ApiDeprecationMiddleware', () => {
  const originalDeprecatedVersions = process.env.DEPRECATED_API_VERSIONS;

  afterEach(() => {
    jest.restoreAllMocks();

    if (originalDeprecatedVersions === undefined) {
      delete process.env.DEPRECATED_API_VERSIONS;
    } else {
      process.env.DEPRECATED_API_VERSIONS = originalDeprecatedVersions;
    }
  });

  it('adds a deprecation header and logs use of a deprecated version', () => {
    process.env.DEPRECATED_API_VERSIONS = '1';
    const middleware = new ApiDeprecationMiddleware();
    const request = {
      path: '/api/v1/resource',
      method: 'GET',
    } as Request;
    const setHeader = jest.fn();
    const response = { setHeader } as unknown as Response;
    const next = jest.fn() as NextFunction;
    const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation();

    middleware.use(request, response, next);

    expect(setHeader).toHaveBeenCalledWith('Deprecation', 'true');
    expect(warning).toHaveBeenCalledWith(
      'Deprecated API version v1 used for GET /api/v1/resource',
    );
    expect(next).toHaveBeenCalled();
  });

  it('does not add a deprecation header for the current version by default', () => {
    delete process.env.DEPRECATED_API_VERSIONS;
    const middleware = new ApiDeprecationMiddleware();
    const request = { path: '/api/v1', method: 'GET' } as Request;
    const setHeader = jest.fn();
    const response = { setHeader } as unknown as Response;
    const next = jest.fn() as NextFunction;

    middleware.use(request, response, next);

    expect(setHeader).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });
});
