import {
  containsMinute,
  formatInTimezone,
  isAvailableAt,
  rangesOverlap,
  slotsOverlap,
  toMinutes,
  upcomingOccurrences,
} from './availability.utils';

describe('availability utils', () => {
  it('converts times and detects half-open overlaps', () => {
    expect(toMinutes('10:30')).toBe(630);
    expect(rangesOverlap(600, 720, 720, 840)).toBe(false);
    expect(rangesOverlap(600, 720, 660, 780)).toBe(true);
  });

  it('rejects overlapping slots only on the same weekday', () => {
    const a = { dayOfWeek: 1, startTime: '10:00', endTime: '12:00' };
    expect(
      slotsOverlap(a, { dayOfWeek: 1, startTime: '11:00', endTime: '13:00' }),
    ).toBe(true);
    expect(
      slotsOverlap(a, { dayOfWeek: 1, startTime: '12:00', endTime: '14:00' }),
    ).toBe(false);
    expect(
      slotsOverlap(a, { dayOfWeek: 2, startTime: '11:00', endTime: '13:00' }),
    ).toBe(false);
  });

  it('checks availability against weekly slots in UTC', () => {
    // 2026-12-21 is a Monday (UTC day 1).
    const slots = [{ dayOfWeek: 1, startTime: '10:00', endTime: '12:00' }];
    expect(isAvailableAt(slots, [], '2026-12-21T10:30:00Z')).toBe(true);
    expect(isAvailableAt(slots, [], '2026-12-21T12:00:00Z')).toBe(false);
    expect(isAvailableAt(slots, [], '2026-12-22T10:30:00Z')).toBe(false);
  });

  it('lets date exceptions override the weekly slot', () => {
    const slots = [{ dayOfWeek: 1, startTime: '10:00', endTime: '12:00' }];
    const partial = [
      { date: '2026-12-21', startTime: '10:30', endTime: '11:00' },
    ];
    expect(isAvailableAt(slots, partial, '2026-12-21T10:15:00Z')).toBe(true);
    expect(isAvailableAt(slots, partial, '2026-12-21T10:45:00Z')).toBe(false);
    const wholeDay = [{ date: '2026-12-21', startTime: null, endTime: null }];
    expect(isAvailableAt(slots, wholeDay, '2026-12-21T10:45:00Z')).toBe(false);
    expect(containsMinute(600, null, null)).toBe(true);
  });

  it('expands weekly slots for the next 30 days and skips exceptions', () => {
    const slots = [{ dayOfWeek: 1, startTime: '10:00', endTime: '12:00' }];
    const all = upcomingOccurrences(slots, [], '2026-12-21T00:00:00Z', 30);
    expect(all.length).toBeGreaterThanOrEqual(4);
    expect(all.every((occurrence) => occurrence.dayOfWeek === 1)).toBe(true);
    const skipped = upcomingOccurrences(
      slots,
      [{ date: '2026-12-21', startTime: null, endTime: null }],
      '2026-12-21T00:00:00Z',
      7,
    );
    expect(skipped.some((occurrence) => occurrence.date === '2026-12-21')).toBe(
      false,
    );
  });

  it('renders UTC times in a display timezone with a safe fallback', () => {
    expect(formatInTimezone('2026-12-21T10:00:00Z', 'UTC')).toBe('10:00');
    expect(formatInTimezone('2026-12-21T10:00:00Z', 'Not/AZone')).toBe('10:00');
  });
});
