const ALLOWED = /^[a-zA-Z0-9_-]+$/;
const CONSECUTIVE_SPECIAL = /[_-]{2,}/;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;
export const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'api',
  'me',
  'root',
  'support',
  'system',
]);

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

/** Returns a human-readable problem, or null when the username is valid. */
export function validateUsername(username: string): string | null {
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    return `Username must be ${USERNAME_MIN}-${USERNAME_MAX} characters`;
  }
  if (!ALLOWED.test(username)) {
    return 'Username may only contain letters, numbers, underscores and dashes';
  }
  if (CONSECUTIVE_SPECIAL.test(username)) {
    return 'Username cannot contain consecutive underscores or dashes';
  }
  if (RESERVED_USERNAMES.has(normalizeUsername(username))) {
    return 'This username is reserved';
  }
  return null;
}

export function cooldownDays(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.USERNAME_COOLDOWN_DAYS);
  return Number.isFinite(value) && value >= 0 && env.USERNAME_COOLDOWN_DAYS ? value : 30;
}
