import {
  detectPlatform,
  isDuplicateUrl,
  normalizeUrl,
  sanitizeTitle,
  verifyOwnershipPattern,
} from './portfolio-links.utils';

describe('portfolio link validation', () => {
  it('normalizes HTTPS URLs and drops fragments', () => {
    expect(normalizeUrl(' https://GitHub.com/User/Repo/#section ')).toBe(
      'https://github.com/User/Repo',
    );
    expect(() => normalizeUrl('http://example.com')).toThrow(
      'portfolio.url.invalid',
    );
    expect(() => normalizeUrl('javascript:alert(1)')).toThrow(
      'portfolio.url.invalid',
    );
    expect(() => normalizeUrl('https://user:pass@example.com')).toThrow(
      'portfolio.url.invalid',
    );
  });

  it('detects known platforms and falls back to personal website', () => {
    expect(detectPlatform('https://github.com/a')).toBe('github');
    expect(detectPlatform('https://www.linkedin.com/in/a')).toBe('linkedin');
    expect(detectPlatform('https://x.com/a')).toBe('twitter_x');
    expect(detectPlatform('https://dev.to/a')).toBe('dev_to');
    expect(detectPlatform('https://example.com')).toBe('personal_website');
  });

  it('detects duplicate URLs regardless of fragments or host casing', () => {
    const existing = [{ url: 'https://github.com/a/b' }];
    expect(
      isDuplicateUrl(normalizeUrl('https://GitHub.com/a/b#readme'), existing),
    ).toBe(true);
    expect(
      isDuplicateUrl(normalizeUrl('https://github.com/a/c'), existing),
    ).toBe(false);
  });

  it('sanitizes titles and checks ownership patterns', () => {
    expect(sanitizeTitle('<b>Hello</b>\n')).toBe('Hello');
    expect(sanitizeTitle('   ')).toBeNull();
    expect(verifyOwnershipPattern('https://github.com/a', 'github')).toBe(true);
    expect(verifyOwnershipPattern('https://github.com/a', 'linkedin')).toBe(
      false,
    );
    expect(
      verifyOwnershipPattern('https://github.com/a', 'personal_website'),
    ).toBe(true);
  });
});
