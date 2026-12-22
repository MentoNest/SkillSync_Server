import { plainToInstance } from 'class-transformer';
import { IsDate, validate } from 'class-validator';
import { Type } from 'class-transformer';
import { AvailabilitySlotDto } from './availability-slot.dto';
import { AvailabilitySlotsDto, IdParamDto } from './base.dto';
import { translate } from './messages';
import {
  IsAfterDate,
  isValidStellarAddress,
  IsStellarAddress,
  IsValidTimezone,
  isValidTimezone,
} from './validators';
import { createValidationPipe, flattenErrors } from './validation.pipe';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function encodeAddress(key: Buffer, corruptChecksum = false): string {
  const payload = [48, ...key];
  let crc = 0;
  for (const byte of payload) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  if (corruptChecksum) crc ^= 1;
  const bytes = [...payload, crc & 0xff, crc >> 8];
  let out = '';
  let acc = 0;
  let bits = 0;
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(acc >> (bits - 5)) & 31];
      bits -= 5;
      acc &= (1 << bits) - 1;
    }
  }
  return out;
}

describe('isValidStellarAddress', () => {
  const valid = encodeAddress(Buffer.alloc(32, 7));

  it('accepts a well-formed public key', () => {
    expect(valid).toHaveLength(56);
    expect(valid.startsWith('G')).toBe(true);
    expect(isValidStellarAddress(valid)).toBe(true);
  });

  it('rejects bad checksums, shapes and types', () => {
    expect(isValidStellarAddress(encodeAddress(Buffer.alloc(32, 7), true))).toBe(false);
    expect(isValidStellarAddress(valid.slice(1))).toBe(false);
    expect(isValidStellarAddress(`S${valid.slice(1)}`)).toBe(false);
    expect(isValidStellarAddress('not-an-address')).toBe(false);
    expect(isValidStellarAddress(undefined)).toBe(false);
  });
});

describe('isValidTimezone', () => {
  it('accepts IANA zones and rejects junk', () => {
    expect(isValidTimezone('Africa/Lagos')).toBe(true);
    expect(isValidTimezone('UTC')).toBe(true);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);
    expect(isValidTimezone('')).toBe(false);
    expect(isValidTimezone(42)).toBe(false);
  });
});

class ProfileDto {
  @IsStellarAddress()
  wallet: string;

  @IsValidTimezone()
  timezone: string;
}

class RangeDto {
  @Type(() => Date)
  @IsDate()
  startsAt: Date;

  @Type(() => Date)
  @IsDate()
  @IsAfterDate('startsAt')
  endsAt: Date;
}

describe('custom decorators', () => {
  it('reports localized, property-specific messages', async () => {
    const errors = await validate(
      plainToInstance(ProfileDto, { wallet: 'nope', timezone: 'x/y' }),
    );
    const messages = errors.flatMap((e) => Object.values(e.constraints ?? {}));
    expect(messages).toEqual([
      'wallet must be a valid Stellar public key',
      'timezone must be a valid IANA timezone, e.g. Africa/Lagos',
    ]);
  });

  it('passes valid values', async () => {
    const errors = await validate(
      plainToInstance(ProfileDto, {
        wallet: encodeAddress(Buffer.alloc(32, 1)),
        timezone: 'Europe/London',
      }),
    );
    expect(errors).toHaveLength(0);
  });

  it('IsAfterDate requires a later date', async () => {
    const run = (startsAt: string, endsAt: string) =>
      validate(plainToInstance(RangeDto, { startsAt, endsAt }));
    expect(await run('2026-01-01', '2026-01-02')).toHaveLength(0);
    expect((await run('2026-01-02', '2026-01-01')).length).toBe(1);
    expect((await run('2026-01-01', '2026-01-01')).length).toBe(1);
  });
});

describe('availability slots', () => {
  const run = (availabilitySlots: unknown) =>
    validate(plainToInstance(AvailabilitySlotsDto, { availabilitySlots }));
  const slot = (dayOfWeek: number, startTime: string, endTime: string) => ({
    dayOfWeek,
    startTime,
    endTime,
  });

  it('accepts valid, non-overlapping slots', async () => {
    expect(
      await run([slot(1, '09:00', '10:00'), slot(1, '10:00', '11:00'), slot(2, '09:00', '12:00')]),
    ).toHaveLength(0);
  });

  it('validates nested slot fields', async () => {
    const [error] = await run([slot(9, '9am', '10:00')]);
    expect(error.property).toBe('availabilitySlots');
    expect(flattenErrors([error]).map((e) => e.field)).toEqual(
      expect.arrayContaining([
        'availabilitySlots.0.dayOfWeek',
        'availabilitySlots.0.startTime',
      ]),
    );
  });

  it('rejects end before start', async () => {
    const errors = await validate(plainToInstance(AvailabilitySlotDto, slot(1, '10:00', '09:00')));
    expect(errors[0].constraints?.endAfterStart).toBe(translate('validation.availabilitySlot.order'));
  });

  it('rejects overlapping slots on the same day only', async () => {
    expect((await run([slot(1, '09:00', '11:00'), slot(1, '10:00', '12:00')])).length).toBe(1);
    expect(await run([slot(1, '09:00', '11:00'), slot(2, '10:00', '12:00')])).toHaveLength(0);
  });
});

describe('global validation pipe', () => {
  const pipe = createValidationPipe();
  const meta = { type: 'body' as const, metatype: IdParamDto };

  it('transforms into a DTO instance', async () => {
    const result = await pipe.transform({ id: 'b6c4a7f0-1c2d-4e5f-8a9b-0c1d2e3f4a5b' }, meta);
    expect(result).toBeInstanceOf(IdParamDto);
  });

  it('rejects unknown properties with field errors', async () => {
    const error = await pipe
      .transform({ id: 'b6c4a7f0-1c2d-4e5f-8a9b-0c1d2e3f4a5b', admin: true }, meta)
      .catch((e) => e);
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse().errors[0]).toEqual({
      field: 'admin',
      errors: ['property admin should not exist'],
    });
  });

  it('rejects an invalid uuid', async () => {
    await expect(pipe.transform({ id: 'nope' }, meta)).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe('translate', () => {
  it('falls back to English for unknown locales', () => {
    expect(translate('validation.timezone', { property: 'tz' }, 'fr')).toContain('tz');
  });
});
