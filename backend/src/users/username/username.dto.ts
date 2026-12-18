import { IsString, MaxLength } from 'class-validator';

export class ChangeUsernameDto {
  @IsString()
  @MaxLength(64)
  username: string;
}

export class UsernameAvailabilityQuery {
  @IsString()
  @MaxLength(64)
  username: string;
}
