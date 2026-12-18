import { Injectable, Logger } from '@nestjs/common';
import { UserSuspension } from './user-suspension.entity';

/** Placeholder until an email provider is wired in. */
@Injectable()
export class SuspensionNotificationService {
  private readonly logger = new Logger(SuspensionNotificationService.name);

  async sendSuspensionEmail(
    userId: string,
    suspension: UserSuspension,
  ): Promise<void> {
    this.logger.log(
      `[placeholder] would email user ${userId}: suspended ${
        suspension.suspendedUntil
          ? `until ${suspension.suspendedUntil.toISOString()}`
          : 'permanently'
      } (${suspension.reason})`,
    );
  }
}
