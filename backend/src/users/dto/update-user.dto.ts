import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateUserDto } from './create-user.dto';

/**
 * Fields a user may change on their own account. The wallet address is
 * immutable and the username has its own cooldown-managed endpoint, so both
 * are omitted.
 */
export class UpdateUserDto extends PartialType(
  OmitType(CreateUserDto, ['walletAddress', 'username'] as const),
) {}
