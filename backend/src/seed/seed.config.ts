export const TEST_ADMIN_WALLET =
  'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7';

export interface SeedConfig {
  enabled: boolean;
  adminWallet: string | null;
  demoAccounts: boolean;
}

/** Test runs use their own seed data so they never depend on real wallets. */
export function resolveSeedConfig(env: NodeJS.ProcessEnv): SeedConfig {
  if (env.DISABLE_SEED === 'true') {
    return { enabled: false, adminWallet: null, demoAccounts: false };
  }

  const isProduction = env.NODE_ENV === 'production';
  const demoRequested =
    env.SEED_DEMO_ACCOUNTS === undefined
      ? !isProduction
      : env.SEED_DEMO_ACCOUNTS === 'true';
  const demoAccounts =
    demoRequested &&
    (!isProduction || env.ALLOW_DEMO_SEED_IN_PRODUCTION === 'true');

  if (env.NODE_ENV === 'test') {
    return {
      enabled: true,
      adminWallet: env.TEST_ADMIN_WALLET ?? TEST_ADMIN_WALLET,
      demoAccounts,
    };
  }
  return {
    enabled: true,
    adminWallet: env.DEFAULT_ADMIN_WALLET ?? null,
    demoAccounts,
  };
}
