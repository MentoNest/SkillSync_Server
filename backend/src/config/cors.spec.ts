import { createCorsOptions, parseCorsOrigins } from './cors';

function originCallback(options: ReturnType<typeof createCorsOptions>) {
  return new Promise<{ error: Error | null; allowed?: boolean }>((resolve) => {
    (options.origin as (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => void)(
      'https://app.skillsync.io',
      (error, allowed) => resolve({ error, allowed }),
    );
  });
}

describe('CORS configuration', () => {
  it('parses comma-separated origins and strips whitespace', () => {
    expect(
      parseCorsOrigins({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.skillsync.io, https://admin.skillsync.io',
      }),
    ).toEqual({
      origins: ['https://app.skillsync.io', 'https://admin.skillsync.io'],
      allowAll: false,
      credentials: true,
    });
  });

  it('rejects wildcard CORS and empty lists in production', () => {
    expect(() =>
      parseCorsOrigins({ NODE_ENV: 'production', CORS_ORIGINS: '*' }),
    ).toThrow(/must not contain/);
    expect(() => parseCorsOrigins({ NODE_ENV: 'production' })).toThrow(/at least one/);
  });

  it('allows a wildcard in development without credentials', () => {
    const config = parseCorsOrigins({ NODE_ENV: 'development', CORS_ORIGINS: '*' });
    expect(config).toMatchObject({ allowAll: true, credentials: false });
  });

  it('falls back to local frontend origins in development', () => {
    expect(parseCorsOrigins({ NODE_ENV: 'development' }).origins).toContain(
      'http://localhost:5173',
    );
  });

  it('allows whitelisted and origin-less requests and rejects others', async () => {
    const options = createCorsOptions({
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.skillsync.io',
    });

    await expect(originCallback(options)).resolves.toEqual({
      error: null,
      allowed: true,
    });

    const rejected = await new Promise<Error | null>((resolve) => {
      (options.origin as (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => void)(
        'https://evil.example',
        (error) => resolve(error),
      );
    });
    expect(rejected?.message).toContain('not allowed by CORS');
    expect(options.credentials).toBe(true);
    expect(options.optionsSuccessStatus).toBe(204);
    expect(options.allowedHeaders).toContain('Authorization');
    expect(options.exposedHeaders).toContain('X-Request-Id');
  });

  it('accepts requests without an Origin header', async () => {
    const options = createCorsOptions({
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.skillsync.io',
    });
    const result = await new Promise<{ error: Error | null; allowed?: boolean }>((resolve) => {
      (options.origin as (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => void)(
        undefined,
        (error, allowed) => resolve({ error, allowed }),
      );
    });
    expect(result).toEqual({ error: null, allowed: true });
  });
});
