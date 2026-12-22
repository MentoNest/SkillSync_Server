const NODE_ENVIRONMENTS = ['development', 'test', 'production'] as const;
const STELLAR_NETWORKS = ['testnet', 'mainnet'] as const;
const WEAK_SECRET = /(change[-_ ]?me|replace[-_ ]?with|default|example|password|secret|development|localhost)/i;

export type NodeEnvironment = (typeof NODE_ENVIRONMENTS)[number];

export interface ValidatedEnvironment {
  nodeEnv: NodeEnvironment;
  isProduction: boolean;
  port: number;
  databaseUrl?: string;
  redisUrl?: string;
  jwtSecret?: string;
  corsOrigins: string[];
  trustProxy: number;
  stellarNetwork?: (typeof STELLAR_NETWORKS)[number];
  dbSynchronize: boolean;
  dbMigrationsRun: boolean;
  sorobanRpcUrl?: string;
  sorobanContractId?: string;
  indexerPollIntervalMs: number;
  indexerStartLedger: number;
}

function parseInteger(
  value: string | undefined,
  name: string,
  fallback: number,
  min: number,
  max: number,
  errors: string[],
): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    errors.push(`${name} must be an integer between ${min} and ${max}`);
    return fallback;
  }
  return parsed;
}

function parseBoolean(value: string | undefined): boolean {
  return value?.toLowerCase() === 'true' || value === '1';
}

/**
 * Validates environment variables before the Nest application is created.
 * Production fails fast on missing, weak or unsafe configuration.
 */
export function validateEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): ValidatedEnvironment {
  const errors: string[] = [];
  const nodeEnv = (env.NODE_ENV || 'development') as NodeEnvironment;

  if (!NODE_ENVIRONMENTS.includes(nodeEnv)) {
    errors.push(`NODE_ENV must be one of: ${NODE_ENVIRONMENTS.join(', ')}`);
  }

  const isProduction = nodeEnv === 'production';
  const port = parseInteger(env.PORT, 'PORT', 3000, 1, 65535, errors);
  const trustProxy = parseInteger(env.TRUST_PROXY, 'TRUST_PROXY', 0, 0, 10, errors);
  const dbSynchronize = parseBoolean(env.DB_SYNCHRONIZE);
  const dbMigrationsRun = parseBoolean(env.DB_MIGRATIONS_RUN);

  for (const [name, fallback] of [
    ['JWT_ACCESS_TTL_SECONDS', 900],
    ['JWT_REFRESH_TTL_SECONDS', 604800],
    ['NONCE_TTL_SECONDS', 300],
  ] as const) {
    parseInteger(env[name], name, fallback, 1, 31_536_000, errors);
  }

  const databaseUrl = env.DATABASE_URL?.trim();
  if (databaseUrl && !/^postgres(ql)?:\/\//i.test(databaseUrl)) {
    errors.push('DATABASE_URL must start with postgres:// or postgresql://');
  }
  const redisUrl = env.REDIS_URL?.trim();
  if (redisUrl && !/^rediss?:\/\//i.test(redisUrl)) {
    errors.push('REDIS_URL must start with redis:// or rediss://');
  }

  const jwtSecret = env.JWT_SECRET;
  if (jwtSecret && jwtSecret.length < 32) {
    errors.push('JWT_SECRET must be at least 32 characters long');
  }
  if (jwtSecret && WEAK_SECRET.test(jwtSecret)) {
    errors.push('JWT_SECRET must not contain a placeholder or predictable value');
  }

  const stellarNetwork = env.STELLAR_NETWORK as ValidatedEnvironment['stellarNetwork'];
  if (stellarNetwork && !STELLAR_NETWORKS.includes(stellarNetwork)) {
    errors.push(`STELLAR_NETWORK must be one of: ${STELLAR_NETWORKS.join(', ')}`);
  }

  const sorobanRpcUrl = env.SOROBAN_RPC_URL?.trim();
  if (sorobanRpcUrl && !/^https?:\/\//i.test(sorobanRpcUrl)) {
    errors.push('SOROBAN_RPC_URL must start with http:// or https://');
  }
  const sorobanContractId = env.SOROBAN_CONTRACT_ID?.trim();
  if (sorobanContractId && !/^C[A-Z2-7]{55}$/.test(sorobanContractId)) {
    errors.push('SOROBAN_CONTRACT_ID must be a valid Stellar contract address');
  }
  const indexerPollIntervalMs = parseInteger(
    env.INDEXER_POLL_INTERVAL_MS,
    'INDEXER_POLL_INTERVAL_MS',
    5_000,
    1_000,
    3_600_000,
    errors,
  );
  const indexerStartLedger = parseInteger(
    env.INDEXER_START_LEDGER,
    'INDEXER_START_LEDGER',
    0,
    0,
    4_294_967_295,
    errors,
  );

  const corsOrigins = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of corsOrigins) {
    if (origin === '*') {
      if (isProduction) errors.push('CORS_ORIGINS must not contain a wildcard in production');
      continue;
    }
    try {
      const parsed = new URL(origin);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        errors.push(`CORS_ORIGINS contains an unsupported origin: ${origin}`);
      }
    } catch {
      errors.push(`CORS_ORIGINS contains an invalid origin: ${origin}`);
    }
  }

  if (isProduction) {
    if (!databaseUrl) errors.push('DATABASE_URL is required in production');
    if (!redisUrl) errors.push('REDIS_URL is required in production');
    if (!jwtSecret) {
      errors.push('JWT_SECRET is required in production');
    } else if (jwtSecret.length < 32 || WEAK_SECRET.test(jwtSecret)) {
      errors.push('JWT_SECRET must be a strong secret of at least 32 characters in production');
    }
    if (corsOrigins.length === 0) {
      errors.push('CORS_ORIGINS is required in production');
    }
    if (dbSynchronize) {
      errors.push('DB_SYNCHRONIZE must be false in production; use migrations instead');
    }
    if (!stellarNetwork) {
      errors.push('STELLAR_NETWORK is required in production');
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n- ${errors.join('\n- ')}`);
  }

  return {
    nodeEnv,
    isProduction,
    port,
    databaseUrl,
    redisUrl,
    jwtSecret,
    corsOrigins,
    trustProxy,
    stellarNetwork,
    dbSynchronize,
    dbMigrationsRun,
    sorobanRpcUrl,
    sorobanContractId,
    indexerPollIntervalMs,
    indexerStartLedger,
  };
}
