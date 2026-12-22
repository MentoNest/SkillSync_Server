import {
  IsEmail,
  IsLocale,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
} from 'class-validator';
import { IsIanaTimezone } from '../../common/timezone/timezone.validator';
import { USERNAME_MAX, USERNAME_MIN } from '../username/username.rules';

/** Payload used to create a user account (auth, seed and admin flows). */
export class CreateUserDto {
  @IsString()
  @Matches(/^G[A-Z2-7]{55}$/, {
    message: 'walletAddress must be a Stellar public key',
  })
  walletAddress: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @Length(1, 50)
  displayName?: string;

  @IsOptional()
  @IsString()
  @Length(USERNAME_MIN, USERNAME_MAX)
  username?: string;

  @IsOptional()
  @IsUrl()
  avatarUrl?: string;

  @IsOptional()
  @IsString()
  @Length(1, 64)
  @IsIanaTimezone()
  timezone?: string;

  @IsOptional()
  @IsLocale()
  locale?: string;
}
