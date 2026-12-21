import { BadRequestException } from '@nestjs/common';
import {
  assertValidTimezone,
  convertAvailabilitySlotsToTimezone,
  convertUtcToTimezone,
  formatDateForResponse,
  isValidIanaTimezone,
  resolveResponseTimezone,
  toUtcIso,
} from '../timezone.util';

describe('timezone.util', () => {
  describe('isValidIanaTimezone', () => {
    it('accepts valid IANA zones', () => {
      expect(isValidIanaTimezone('UTC')).toBe(true);
      expect(isValidIanaTimezone('America/New_York')).toBe(true);
      expect(isValidIanaTimezone('Europe/London')).toBe(true);
      expect(isValidIanaTimezone('Asia/Tokyo')).toBe(true);
    });

    it('rejects invalid zones', () => {
      expect(isValidIanaTimezone('')).toBe(false);
      expect(isValidIanaTimezone('New_York')).toBe(false);
      expect(isValidIanaTimezone('GMT+2')).toBe(false);
      expect(isValidIanaTimezone('Not/AZone')).toBe(false);
    });
  });

  describe('assertValidTimezone', () => {
    it('returns trimmed valid timezone', () => {
      expect(assertValidTimezone('  UTC  ')).toBe('UTC');
    });

    it('throws for invalid timezone', () => {
      expect(() => assertValidTimezone('Mars/Phobos')).toThrow(BadRequestException);
    });
  });

  describe('resolveResponseTimezone', () => {
    it('prefers valid Accept-Timezone header', () => {
      expect(resolveResponseTimezone('Europe/Paris', 'America/New_York')).toBe('Europe/Paris');
    });

    it('falls back to user timezone when header is invalid', () => {
      expect(resolveResponseTimezone('Bad/Zone', 'America/New_York')).toBe('America/New_York');
    });

    it('falls back to UTC when neither is valid', () => {
      expect(resolveResponseTimezone(undefined, null)).toBe('UTC');
    });
  });

  describe('UTC conversions', () => {
    it('formats UTC ISO consistently', () => {
      expect(toUtcIso('2024-01-01T05:00:00.000Z')).toBe('2024-01-01T05:00:00.000Z');
      expect(toUtcIso(new Date('2024-01-01T05:00:00Z'))).toBe('2024-01-01T05:00:00.000Z');
    });

    it('converts UTC to a target timezone', () => {
      expect(convertUtcToTimezone('2024-01-01T00:00:00.000Z', 'America/New_York')).toBe(
        '2023-12-31T19:00:00.000-05:00',
      );
    });

    it('returns both UTC and local representations', () => {
      expect(formatDateForResponse('2024-06-01T12:30:00.000Z', 'Asia/Tokyo')).toEqual({
        utc: '2024-06-01T12:30:00.000Z',
        local: '2024-06-01T21:30:00.000+09:00',
        timezone: 'Asia/Tokyo',
      });
    });
  });

  describe('DST edge cases', () => {
    it('handles US spring-forward gap (non-existent local time reference uses UTC source)', () => {
      // 2024-03-10 07:30:00Z is after US DST jump; New York is UTC-4 in EDT.
      expect(convertUtcToTimezone('2024-03-10T07:30:00.000Z', 'America/New_York')).toBe(
        '2024-03-10T03:30:00.000-04:00',
      );
    });

    it('handles US fall-back overlap (UTC source is unambiguous)', () => {
      // 2024-11-03 05:30:00Z is before fall-back (EDT, UTC-4).
      expect(convertUtcToTimezone('2024-11-03T05:30:00.000Z', 'America/New_York')).toBe(
        '2024-11-03T01:30:00.000-04:00',
      );
      // 2024-11-03 06:30:00Z is after fall-back (EST, UTC-5) — same local clock time.
      expect(convertUtcToTimezone('2024-11-03T06:30:00.000Z', 'America/New_York')).toBe(
        '2024-11-03T01:30:00.000-05:00',
      );
    });
  });

  describe('availability slot conversion', () => {
    it('converts UTC slots into user timezone for display', () => {
      const slots = [
        {
          id: 'slot-1',
          start: '2024-06-01T14:00:00.000Z',
          end: '2024-06-01T15:00:00.000Z',
          mentor: 'alice',
        },
      ];

      expect(convertAvailabilitySlotsToTimezone(slots, 'America/Los_Angeles')).toEqual([
        {
          startUtc: '2024-06-01T14:00:00.000Z',
          endUtc: '2024-06-01T15:00:00.000Z',
          startLocal: '2024-06-01T07:00:00.000-07:00',
          endLocal: '2024-06-01T08:00:00.000-07:00',
          timezone: 'America/Los_Angeles',
          slot: { id: 'slot-1', mentor: 'alice' },
        },
      ]);
    });
  });
});
