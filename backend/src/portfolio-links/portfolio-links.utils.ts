import { PortfolioPlatform } from './entities/portfolio-link.entity';

const HOST_PATTERNS: Array<[RegExp, PortfolioPlatform]> = [
  [/(^|\.)github\.com$/i, 'github'],
  [/(^|\.)linkedin\.com$/i, 'linkedin'],
  [/(^|\.)twitter\.com$/i, 'twitter_x'],
  [/(^|\.)x\.com$/i, 'twitter_x'],
  [/(^|\.)behance\.net$/i, 'behance'],
  [/(^|\.)dribbble\.com$/i, 'dribbble'],
  [/(^|\.)medium\.com$/i, 'medium'],
  [/(^|\.)dev\.to$/i, 'dev_to'],
  [/(^|\.)youtube\.com$/i, 'youtube'],
];

/** Set `PORTFOLIO_OWNERSHIP_VERIFICATION=true` to enable pattern checks. */
export const ownershipVerificationEnabled = (): boolean =>
  process.env.PORTFOLIO_OWNERSHIP_VERIFICATION === 'true';

/**
 * Canonical form used for duplicate detection and storage. Removes fragments,
 * lowercases the host and rejects anything that is not an absolute HTTPS URL.
 */
export const normalizeUrl = (raw: string): string => {
  if (typeof raw !== 'string' || /[\u0000-\u001f\u007f]/.test(raw)) {
    throw new Error('portfolio.url.invalid');
  }
  const trimmed = raw.trim();
  const url = new URL(trimmed);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('portfolio.url.invalid');
  }
  const path = url.pathname.replace(/\/$/, '');
  return `https://${url.host.toLowerCase()}${path}${url.search}`;
};

export const detectPlatform = (url: string): PortfolioPlatform => {
  const host = new URL(url).hostname;
  return (
    HOST_PATTERNS.find(([pattern]) => pattern.test(host))?.[1] ??
    'personal_website'
  );
};

/** Cleans display titles so no markup or control characters are stored. */
export const sanitizeTitle = (title?: string): string | null => {
  if (!title) return null;
  const cleaned = title
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return cleaned.slice(0, 100) || null;
};

/** Optional ownership check: the URL host must match the chosen platform. */
export const verifyOwnershipPattern = (
  url: string,
  platform: PortfolioPlatform,
): boolean => {
  const detected = detectPlatform(url);
  return detected === platform || platform === 'personal_website';
};

export const isDuplicateUrl = (
  url: string,
  existing: Array<{ url: string }>,
): boolean => existing.some((link) => normalizeUrl(link.url) === url);
