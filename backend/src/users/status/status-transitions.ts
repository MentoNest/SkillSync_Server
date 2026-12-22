import { BadRequestException } from '@nestjs/common';
import { UserStatus } from '../enums/user-status.enum';

/** `deleted` is terminal here: restoring goes through the account-restore flow. */
export const ALLOWED_TRANSITIONS: Record<UserStatus, UserStatus[]> = {
  [UserStatus.PendingVerification]: [
    UserStatus.Active,
    UserStatus.Suspended,
    UserStatus.Deleted,
  ],
  [UserStatus.Active]: [UserStatus.Suspended, UserStatus.Deleted],
  [UserStatus.Suspended]: [UserStatus.Active, UserStatus.Deleted],
  [UserStatus.Deleted]: [],
};

export function canTransition(from: UserStatus, to: UserStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: UserStatus, to: UserStatus): void {
  if (!canTransition(from, to)) {
    throw new BadRequestException({
      message: `Cannot change status from ${from} to ${to}`,
      code: 'invalid_status_transition',
    });
  }
}
