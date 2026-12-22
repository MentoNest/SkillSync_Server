import { registerDecorator, ValidationOptions, ValidationArguments } from 'class-validator';
import { MessageKey, translate } from './messages';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const ED25519_PUBLIC_KEY_VERSION = 6 << 3; // 'G' addresses

function crc16Xmodem(bytes: number[]): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

/** Validates a Stellar `G...` public key including its version byte and CRC16 checksum. */
export function isValidStellarAddress(value: unknown): boolean {
  if (typeof value !== 'string' || !/^G[A-Z2-7]{55}$/.test(value)) return false;

  const bytes: number[] = [];
  let bits = 0;
  let acc = 0;
  for (const char of value) {
    acc = (acc << 5) | BASE32.indexOf(char);
    bits += 5;
    while (bits >= 8) {
      bytes.push((acc >> (bits - 8)) & 0xff);
      bits -= 8;
      acc &= (1 << bits) - 1;
    }
  }
  if (bytes.length !== 35 || bytes[0] !== ED25519_PUBLIC_KEY_VERSION) return false;
  const checksum = bytes[33] | (bytes[34] << 8);
  return crc16Xmodem(bytes.slice(0, 33)) === checksum;
}

export function isValidTimezone(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function message(key: MessageKey, extra: Record<string, string> = {}) {
  return (args: ValidationArguments) =>
    translate(key, { property: args.property, ...extra });
}

export function IsStellarAddress(options?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isStellarAddress',
      target: target.constructor,
      propertyName,
      options: { message: message('validation.stellarAddress'), ...options },
      validator: { validate: isValidStellarAddress },
    });
}

export function IsValidTimezone(options?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isValidTimezone',
      target: target.constructor,
      propertyName,
      options: { message: message('validation.timezone'), ...options },
      validator: { validate: isValidTimezone },
    });
}

/** The decorated date must be strictly later than `relatedProperty` of the same object. */
export function IsAfterDate(relatedProperty: string, options?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isAfterDate',
      target: target.constructor,
      propertyName,
      constraints: [relatedProperty],
      options: {
        message: (args: ValidationArguments) =>
          translate('validation.afterDate', {
            property: args.property,
            related: String(args.constraints[0]),
          }),
        ...options,
      },
      validator: {
        validate(value: unknown, args: ValidationArguments) {
          const other = (args.object as Record<string, unknown>)[args.constraints[0]];
          const a = value instanceof Date ? value : new Date(String(value));
          const b = other instanceof Date ? other : new Date(String(other));
          return !Number.isNaN(a.getTime()) && !Number.isNaN(b.getTime()) && a > b;
        },
      },
    });
}
