import { configureSecurityHeaders } from './security';
import { validateEnvironment } from './environment';

describe('environment validation', () => {
  const productionEnv = {
    NODE_ENV: 'production',
    PORT: '8080',
    DATABASE_URL: 'postgresql://skillsync:strong-pass@db:5432/skillsync',
    REDIS_URL: 'redis://cache:6379',
    JWT_SECRET: 'k9H2vQ7mX4pL8wR3zT6nB1cF5jD0sA9e',
    CORS_ORIGINS: 'https://app.skillsync.io,https://admin.skillsync.io',
    STELLAR_NETWORK: 'mainnet',
    DB_SYNCHRONIZE: 'false',
    TRUST_PROXY: '1',
  };

  it('accepts a complete production environment', () => {
    const config = validateEnvironment(productionEnv);

    expect(config).toMatchObject({
      nodeEnv: 'production',
      isProduction: true,
      port: 8080,
      redisUrl: 'redis://cache:6379',
      corsOrigins: ['https://app.skillsync.io', 'https://admin.skillsync.io'],
      trustProxy: 1,
      stellarNetwork: 'mainnet',
      dbSynchronize: false,
    });
  });

  it('accepts minimal development defaults', () => {
    expect(validateEnvironment({ NODE_ENV: 'development' })).toMatchObject({
      nodeEnv: 'development',
      port: 3000,
      corsOrigins: [],
      trustProxy: 0,
    });
  });

  it('rejects missing production secrets and services', () => {
    expect(() => validateEnvironment({ NODE_ENV: 'production' })).toThrow(
      /DATABASE_URL is required in production/,
    );
    expect(() => validateEnvironment({ NODE_ENV: 'production' })).toThrow(
      /JWT_SECRET is required in production/,
    );
    expect(() => validateEnvironment({ NODE_ENV: 'production' })).toThrow(
      /CORS_ORIGINS is required in production/,
    );
    expect(() => validateEnvironment({ NODE_ENV: 'production' })).toThrow(
      /STELLAR_NETWORK is required in production/,
    );
  });

  it('rejects weak JWT secrets and wildcard CORS in production', () => {
    expect(() =>
      validateEnvironment({
        ...productionEnv,
        JWT_SECRET: 'change-me-change-me-change-me-change-me',
        CORS_ORIGINS: '*',
      }),
    ).toThrow(/placeholder/);
    expect(() =>
      validateEnvironment({ ...productionEnv, JWT_SECRET: 'short' }),
    ).toThrow(/at least 32/);
    expect(() =>
      validateEnvironment({ ...productionEnv, CORS_ORIGINS: '*' }),
    ).toThrow(/wildcard/);
  });

  it('forbids schema synchronization in production', () => {
    expect(() =>
      validateEnvironment({ ...productionEnv, DB_SYNCHRONIZE: 'true' }),
    ).toThrow(/DB_SYNCHRONIZE must be false/);
  });

  it('validates ports, protocols, networks and origins', () => {
    expect(() =>
      validateEnvironment({
        ...productionEnv,
        PORT: '70000',
        DATABASE_URL: 'mysql://db/skillsync',
        REDIS_URL: 'http://cache',
        STELLAR_NETWORK: 'mars',
        CORS_ORIGINS: 'not-an-origin',
      }),
    ).toThrow(/PORT must be an integer/);
    expect(() =>
      validateEnvironment({
        ...productionEnv,
        PORT: '70000',
        DATABASE_URL: 'mysql://db/skillsync',
        REDIS_URL: 'http://cache',
        STELLAR_NETWORK: 'mars',
        CORS_ORIGINS: 'not-an-origin',
      }),
    ).toThrow(/postgres:\/\//);
  });
});

describe('configureSecurityHeaders', () => {
  it('registers Helmet middleware', () => {
    const use = jest.fn();
    configureSecurityHeaders({ use } as never, 'production');
    expect(use).toHaveBeenCalledWith(expect.any(Function));
  });
});
