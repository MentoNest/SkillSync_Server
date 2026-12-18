export enum UserStatus {
  Active = 'active',
  PendingVerification = 'pending_verification',
  Suspended = 'suspended',
  Deleted = 'deleted',
}

/** New users start `pending_verification` only when email verification is on. */
export function defaultStatusForNewUser(
  env: NodeJS.ProcessEnv = process.env,
): UserStatus {
  return env.EMAIL_VERIFICATION_ENABLED === 'true'
    ? UserStatus.PendingVerification
    : UserStatus.Active;
}
