import { BadRequestException } from '@nestjs/common';
import { DateTime, IANAZone } from 'luxon';
import { ErrorCode } from '../errors/error-codes';

export const DEFAULT_TIMEZONE = 'UTC';

export function isValidIanaTimezone(value: string): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && IANAZone.isValidZone(trimmed);
}

export function assertValidTimezone(value: string): string {
  const normalized = value.trim();
  if (!isValidIanaTimezone(normalized)) {
    throw new BadRequestException({
      message: `Invalid timezone "${value}". Use an IANA timezone like "America/New_York".`,
      error: 'Bad Request',
      code: ErrorCode.VALIDATION_FAILED,
    });
  }
  return normalized;
}

/**
 * Resolve the timezone for a response. Priority: Accept-Timezone header > user preference > UTC.
 * Invalid header values fall back to the user/default timezone (header is advisory).
 */
export function resolveResponseTimezone(
  acceptTimezoneHeader: string | string[] | undefined,
  userTimezone?: string | null,
): string {
  const header = Array.isArray(acceptTimezoneHeader) ? acceptTimezoneHeader[0] : acceptTimezoneHeader;
  if (typeof header === 'string' && header.trim()) {
    const candidate = header.trim();
    if (isValidIanaTimezone(candidate)) return candidate;
  }
  if (userTimezone && isValidIanaTimezone(userTimezone)) return userTimezone;
  return DEFAULT_TIMEZONE;
}

function toDateTime(date: Date | string): DateTime {
  const dt =
    typeof date === 'string'
      ? DateTime.fromISO(date, { zone: 'utc' })
      : DateTime.fromJSDate(date, { zone: 'utc' });
  if (!dt.isValid) {
    throw new Error(`Invalid date value: ${String(date)}`);
  }
  return dt;
}

export function toUtcIso(date: Date | string): string {
  return toDateTime(date).toUTC().toISO({ suppressMilliseconds: false }) as string;
}

export function convertUtcToTimezone(date: Date | string, timezone: string): string {
  const zone = isValidIanaTimezone(timezone) ? timezone : DEFAULT_TIMEZONE;
  return toDateTime(date).setZone(zone).toISO({ suppressMilliseconds: false }) as string;
}

export interface TimezonedDate {
  utc: string;
  local: string;
  timezone: string;
}

export function formatDateForResponse(date: Date | string, timezone: string): TimezonedDate {
  const zone = isValidIanaTimezone(timezone) ? timezone : DEFAULT_TIMEZONE;
  return {
    utc: toUtcIso(date),
    local: convertUtcToTimezone(date, zone),
    timezone: zone,
  };
}

export interface AvailabilitySlot {
  start: Date | string;
  end: Date | string;
  [key: string]: unknown;
}

export interface ConvertedAvailabilitySlot<T extends AvailabilitySlot = AvailabilitySlot> {
  startUtc: string;
  endUtc: string;
  startLocal: string;
  endLocal: string;
  timezone: string;
  slot: Omit<T, 'start' | 'end'>;
}

/** Converts UTC-stored availability slot times to the user's timezone for display. */
export function convertAvailabilitySlotToTimezone<T extends AvailabilitySlot>(
  slot: T,
  timezone: string,
): ConvertedAvailabilitySlot<T> {
  const zone = isValidIanaTimezone(timezone) ? timezone : DEFAULT_TIMEZONE;
  const { start, end, ...rest } = slot;
  return {
    startUtc: toUtcIso(start),
    endUtc: toUtcIso(end),
    startLocal: convertUtcToTimezone(start, zone),
    endLocal: convertUtcToTimezone(end, zone),
    timezone: zone,
    slot: rest as Omit<T, 'start' | 'end'>,
  };
}

export function convertAvailabilitySlotsToTimezone<T extends AvailabilitySlot>(
  slots: readonly T[],
  timezone: string,
): ConvertedAvailabilitySlot<T>[] {
  return slots.map((slot) => convertAvailabilitySlotToTimezone(slot, timezone));
}
