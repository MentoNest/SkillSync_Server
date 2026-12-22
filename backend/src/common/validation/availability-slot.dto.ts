import {
  IsInt,
  Matches,
  Max,
  Min,
  registerDecorator,
  ValidationArguments,
} from 'class-validator';
import { translate } from './messages';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

export class AvailabilitySlotDto {
  /** 0 = Sunday … 6 = Saturday. */
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek: number;

  @Matches(TIME, {
    message: (args) => translate('validation.availabilitySlot.time', { property: args.property }),
  })
  startTime: string;

  @Matches(TIME, {
    message: (args) => translate('validation.availabilitySlot.time', { property: args.property }),
  })
  @EndAfterStart()
  endTime: string;
}

function EndAfterStart() {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'endAfterStart',
      target: target.constructor,
      propertyName,
      options: { message: () => translate('validation.availabilitySlot.order') },
      validator: {
        validate(value: unknown, args: ValidationArguments) {
          const start = (args.object as AvailabilitySlotDto).startTime;
          return (
            typeof value === 'string' &&
            typeof start === 'string' &&
            TIME.test(value) &&
            TIME.test(start) &&
            toMinutes(value) > toMinutes(start)
          );
        },
      },
    });
}

/** Array-level rule: no two slots on the same day may overlap. */
export function NoOverlappingSlots() {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'noOverlappingSlots',
      target: target.constructor,
      propertyName,
      options: {
        message: (args: ValidationArguments) =>
          translate('validation.availabilitySlots.overlap', { property: args.property }),
      },
      validator: {
        validate(value: unknown) {
          if (!Array.isArray(value)) return false;
          const slots = value.filter(
            (slot): slot is AvailabilitySlotDto =>
              !!slot && TIME.test(slot.startTime) && TIME.test(slot.endTime),
          );
          for (let i = 0; i < slots.length; i++) {
            for (let j = i + 1; j < slots.length; j++) {
              const a = slots[i];
              const b = slots[j];
              if (
                a.dayOfWeek === b.dayOfWeek &&
                toMinutes(a.startTime) < toMinutes(b.endTime) &&
                toMinutes(b.startTime) < toMinutes(a.endTime)
              ) {
                return false;
              }
            }
          }
          return true;
        },
      },
    });
}
