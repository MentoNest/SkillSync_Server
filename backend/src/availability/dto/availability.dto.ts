import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  registerDecorator,
  ValidationArguments,
} from 'class-validator';
import { AddTimeOrder } from '../availability.utils';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class SlotInputDto {
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek: number;

  @Matches(TIME)
  startTime: string;

  @Matches(TIME)
  @AddTimeOrder()
  endTime: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}

export class ReplaceSlotsDto {
  @IsArray()
  @ArrayMaxSize(7 * 24)
  @ValidateNested({ each: true })
  @Type(() => SlotInputDto)
  @NoOverlappingSlots()
  slots: SlotInputDto[];
}

export class CreateExceptionDto {
  @Matches(DATE)
  date: string;

  @IsOptional()
  @Matches(TIME)
  startTime?: string;

  @IsOptional()
  @Matches(TIME)
  endTime?: string;

  @IsString()
  @MaxLength(500)
  reason: string;
}

export class AvailabilityQueryDto {
  @IsDateString()
  dateTime: string;
}

/** Array-level rule: no two slots on the same day may overlap. */
export function NoOverlappingSlots() {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'noOverlappingSlots',
      target: target.constructor,
      propertyName,
      options: { message: 'availability.slots.overlap' },
      validator: {
        validate(value: unknown) {
          if (!Array.isArray(value)) return false;
          const slots = value as SlotInputDto[];
          for (let i = 0; i < slots.length; i++) {
            for (let j = i + 1; j < slots.length; j++) {
              if (slotsOverlap(slots[i], slots[j])) return false;
            }
          }
          return true;
        },
      },
    });
}

function slotsOverlap(a: SlotInputDto, b: SlotInputDto): boolean {
  if (!a || !b || a.dayOfWeek !== b.dayOfWeek) return false;
  return a.startTime < b.endTime && b.startTime < a.endTime;
}
