import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { CreateExceptionDto, SlotInputDto } from './dto/availability.dto';
import { AvailabilityException } from './entities/availability-exception.entity';
import { AvailabilitySlot } from './entities/availability-slot.entity';
import {
  DEFAULT_TIMEZONE,
  isAvailableAt,
  slotsOverlap,
  Occurrence,
  upcomingOccurrences,
} from './availability.utils';

export const MAX_UPCOMING_DAYS = 30;

@Injectable()
export class AvailabilityService {
  constructor(
    @InjectRepository(AvailabilitySlot)
    private readonly slots: Repository<AvailabilitySlot>,
    @InjectRepository(AvailabilityException)
    private readonly exceptions: Repository<AvailabilityException>,
  ) {}

  async replaceSlots(
    mentorId: string,
    inputs: SlotInputDto[],
  ): Promise<AvailabilitySlot[]> {
    for (let i = 0; i < inputs.length; i++) {
      for (let j = i + 1; j < inputs.length; j++) {
        if (slotsOverlap(inputs[i], inputs[j])) {
          throw new ConflictException('availability.slots.overlap');
        }
      }
    }
    await this.slots.delete({ mentorId });
    return this.slots.save(
      inputs.map((input) =>
        this.slots.create({
          mentorId,
          dayOfWeek: input.dayOfWeek,
          startTime: input.startTime,
          endTime: input.endTime,
          timezone: input.timezone ?? DEFAULT_TIMEZONE,
        }),
      ),
    );
  }

  async createSlot(
    mentorId: string,
    input: SlotInputDto,
  ): Promise<AvailabilitySlot> {
    const existing = await this.listSlots(mentorId);
    if (existing.some((candidate) => slotsOverlap(input, candidate))) {
      throw new ConflictException('availability.slots.overlap');
    }
    return this.slots.save(
      this.slots.create({
        mentorId,
        dayOfWeek: input.dayOfWeek,
        startTime: input.startTime,
        endTime: input.endTime,
        timezone: input.timezone ?? DEFAULT_TIMEZONE,
      }),
    );
  }

  listSlots(mentorId: string): Promise<AvailabilitySlot[]> {
    return this.slots.find({
      where: { mentorId },
      order: { dayOfWeek: 'ASC', startTime: 'ASC' },
    });
  }

  async updateSlot(
    mentorId: string,
    id: string,
    input: SlotInputDto,
  ): Promise<AvailabilitySlot> {
    const slot = await this.slots.findOne({ where: { id, mentorId } });
    if (!slot) throw new NotFoundException('Availability slot not found');
    const siblings = (await this.listSlots(mentorId)).filter(
      (candidate) => candidate.id !== id,
    );
    if (
      siblings.some((candidate) =>
        slotsOverlap({ ...input, dayOfWeek: input.dayOfWeek }, candidate),
      )
    ) {
      throw new ConflictException('availability.slots.overlap');
    }
    Object.assign(slot, {
      dayOfWeek: input.dayOfWeek,
      startTime: input.startTime,
      endTime: input.endTime,
      timezone: input.timezone ?? DEFAULT_TIMEZONE,
    });
    return this.slots.save(slot);
  }

  async deleteSlot(mentorId: string, id: string): Promise<void> {
    const result = await this.slots.delete({ id, mentorId });
    if (!result.affected)
      throw new NotFoundException('Availability slot not found');
  }

  async createException(
    mentorId: string,
    dto: CreateExceptionDto,
  ): Promise<AvailabilityException> {
    if ((dto.startTime == null) !== (dto.endTime == null)) {
      throw new BadRequestException('availability.exception.timePair');
    }
    if (dto.startTime && dto.endTime && dto.startTime >= dto.endTime) {
      throw new BadRequestException('availability.time.order');
    }
    const exists = await this.exceptions.exist({
      where: {
        mentorId,
        date: dto.date,
        startTime: dto.startTime ?? IsNull(),
        endTime: dto.endTime ?? IsNull(),
      },
    });
    if (exists) throw new ConflictException('availability.exception.duplicate');
    return this.exceptions.save(
      this.exceptions.create({
        mentorId,
        date: dto.date,
        startTime: dto.startTime ?? null,
        endTime: dto.endTime ?? null,
        reason: dto.reason,
      }),
    );
  }

  listExceptions(mentorId: string): Promise<AvailabilityException[]> {
    return this.exceptions.find({
      where: { mentorId },
      order: { date: 'ASC' },
    });
  }

  async deleteException(mentorId: string, id: string): Promise<void> {
    const result = await this.exceptions.delete({ id, mentorId });
    if (!result.affected)
      throw new NotFoundException('Availability exception not found');
  }

  async isAvailable(
    mentorId: string,
    dateTime: string | Date,
  ): Promise<boolean> {
    const [slots, exceptions] = await Promise.all([
      this.listSlots(mentorId),
      this.listExceptions(mentorId),
    ]);
    return isAvailableAt(slots, exceptions, dateTime);
  }

  async next30Days(
    mentorId: string,
    from: string | Date = new Date(),
  ): Promise<Occurrence[]> {
    const [slots, exceptions] = await Promise.all([
      this.listSlots(mentorId),
      this.listExceptions(mentorId),
    ]);
    return upcomingOccurrences(slots, exceptions, from, MAX_UPCOMING_DAYS);
  }
}
