import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PublicProfileResponseDto {
  @ApiProperty({
    description: 'Stellar wallet address.',
    example: 'GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3B2WSQHG4W37',
  })
  walletAddress!: string;

  @ApiPropertyOptional({
    description: 'Unique username, null if not yet set.',
    example: 'alice_dev',
    nullable: true,
  })
  username!: string | null;

  @ApiProperty({
    description:
      'Display name. Returns the user-set display name, or the first 8 characters of the ' +
      'wallet address when none has been set.',
    example: 'Alice the Developer',
  })
  displayName!: string;

  @ApiProperty({
    description: 'Preferred IANA timezone for display.',
    example: 'America/New_York',
    default: 'UTC',
  })
  timezone!: string;

  @ApiProperty({
    description: 'Account creation time in UTC (ISO 8601).',
    example: '2024-01-15T10:00:00.000Z',
  })
  createdAt!: string;

  @ApiProperty({
    description: 'Account creation time in UTC (ISO 8601).',
    example: '2024-01-15T10:00:00.000Z',
  })
  createdAtUtc!: string;

  @ApiProperty({
    description: 'Account creation time converted to the effective response timezone.',
    example: '2024-01-15T05:00:00.000-05:00',
  })
  createdAtLocal!: string;

  @ApiProperty({
    description: 'Timezone used for local time fields in this response.',
    example: 'America/New_York',
  })
  displayTimezone!: string;
}
