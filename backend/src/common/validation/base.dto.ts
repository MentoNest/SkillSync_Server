import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsUUID, ValidateNested } from 'class-validator';
import { AvailabilitySlotDto, NoOverlappingSlots } from './availability-slot.dto';

/** Reusable DTO for `:id` URL parameters. */
export class IdParamDto {
  @IsUUID()
  id: string;
}

/** Base for any DTO that carries a list of availability slots (nested validation). */
export class AvailabilitySlotsDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AvailabilitySlotDto)
  @NoOverlappingSlots()
  availabilitySlots: AvailabilitySlotDto[];
}
