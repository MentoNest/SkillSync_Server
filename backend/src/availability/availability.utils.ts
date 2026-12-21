import { registerDecorator, ValidationArguments } from 'class-validator';

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const DEFAULT_TIMEZONE = 'UTC';

export interface SlotLike {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface ExceptionLike {
  date: string;
  startTime?: string | null;
  endTime?: string | null;
}

export const toMinutes = (time: string): number => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

/** Half-open overlap test: `[aStart,aEnd)` intersects `[bStart,bEnd)`. */
export const rangesOverlap = (
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean => aStart < bEnd && bStart < aEnd;

/** Two weekly slots overlap only when they are on the same UTC day. */
export const slotsOverlap = (a: SlotLike, b: SlotLike): boolean =>
  a.dayOfWeek === b.dayOfWeek &&
  rangesOverlap(
    toMinutes(a.startTime),
    toMinutes(a.endTime),
    toMinutes(b.startTime),
    toMinutes(b.endTime),
  );

export const containsMinute = (
  minute: number,
  start: string | null | undefined,
  end: string | null | undefined,
): boolean => {
  if (start == null || end == null) return true; // whole-day exception
  return minute >= toMinutes(start) && minute < toMinutes(end);
};

/** Cross-field rule: `endTime` must be strictly after `startTime`. */
export function AddTimeOrder() {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'addTimeOrder',
      target: target.constructor,
      propertyName,
      options: { message: 'availability.time.order' },
      validator: {
        validate(value: unknown, args: ValidationArguments) {
          const object = args.object as SlotLike;
          return (
            typeof value === 'string' &&
            typeof object.startTime === 'string' &&
            TIME_PATTERN.test(value) &&
            TIME_PATTERN.test(object.startTime) &&
            toMinutes(value) > toMinutes(object.startTime)
          );
        },
      },
    });
}

const utcDate = (value: Date | string): Date =>
  value instanceof Date ? value : new Date(value);

export const utcDateKey = (value: Date | string): string =>
  utcDate(value).toISOString().slice(0, 10);

/**
 * Whether a mentor is available at an instant. Exceptions override weekly
 * slots for that date. All comparisons are in UTC; the stored timezone is only
 * used when rendering slots to a person.
 */
export const isAvailableAt = (
  slots: SlotLike[],
  exceptions: ExceptionLike[],
  at: Date | string,
): boolean => {
  const date = utcDate(at);
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  const day = date.getUTCDay();
  const key = utcDateKey(date);

  if (
    exceptions.some(
      (exception) =>
        exception.date === key &&
        containsMinute(minutes, exception.startTime, exception.endTime),
    )
  ) {
    return false;
  }

  return slots.some(
    (slot) =>
      slot.dayOfWeek === day &&
      containsMinute(minutes, slot.startTime, slot.endTime),
  );
};

export interface Occurrence extends SlotLike {
  date: string;
}

/** Expands weekly slots into concrete UTC dates for the next `days` days. */
export const upcomingOccurrences = (
  slots: SlotLike[],
  exceptions: ExceptionLike[],
  from: Date | string,
  days = 30,
): Occurrence[] => {
  const start = utcDate(from);
  const occurrences: Occurrence[] = [];
  for (let offset = 0; offset < days; offset++) {
    const day = new Date(start.getTime() + offset * 86_400_000);
    const key = utcDateKey(day);
    const blocked = exceptions.filter((exception) => exception.date === key);
    const wholeDayBlocked = blocked.some(
      (exception) => exception.startTime == null || exception.endTime == null,
    );
    if (wholeDayBlocked) continue;
    for (const slot of slots) {
      if (slot.dayOfWeek !== day.getUTCDay()) continue;
      if (
        blocked.some((exception) =>
          rangesOverlap(
            toMinutes(slot.startTime),
            toMinutes(slot.endTime),
            toMinutes(exception.startTime ?? '00:00'),
            toMinutes(exception.endTime ?? '23:59'),
          ),
        )
      ) {
        continue;
      }
      occurrences.push({
        date: key,
        dayOfWeek: slot.dayOfWeek,
        startTime: slot.startTime,
        endTime: slot.endTime,
      });
    }
  }
  return occurrences;
};

/** Renders a UTC time in the mentor's IANA timezone for display. */
export const formatInTimezone = (
  at: Date | string,
  timeZone: string,
): string => {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(utcDate(at));
  } catch {
    return utcDate(at).toISOString().slice(11, 16);
  }
};
