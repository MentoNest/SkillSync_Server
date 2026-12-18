const DAY_MS = 24 * 60 * 60 * 1000;

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function featuredConfig(env: NodeJS.ProcessEnv = process.env) {
  return {
    max: positiveInt(env.FEATURED_MAX, 10),
    durationDays: positiveInt(env.FEATURED_DURATION_DAYS, 30),
  };
}

/** Mentors featured before this instant have expired. */
export function featuredCutoff(now = new Date(), env: NodeJS.ProcessEnv = process.env): Date {
  return new Date(now.getTime() - featuredConfig(env).durationDays * DAY_MS);
}
