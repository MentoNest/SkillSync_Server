import { BadRequestException } from '@nestjs/common';

export function encodeCursor(value: string | number | Date): string {
  const raw = value instanceof Date ? value.toISOString() : String(value);
  return Buffer.from(raw, 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string): string {
  const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  // Round-trip check rejects strings that are not valid base64url.
  if (!decoded || Buffer.from(decoded, 'utf8').toString('base64url') !== cursor) {
    throw new BadRequestException('Invalid pagination cursor');
  }
  return decoded;
}
