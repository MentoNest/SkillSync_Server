import { SetMetadata } from '@nestjs/common';

export const RESPONSE_MESSAGE_KEY = 'response:message';
export const SKIP_ENVELOPE_KEY = 'response:skip';

/** Overrides the default "OK" message in the success envelope. */
export const ResponseMessage = (message: string) =>
  SetMetadata(RESPONSE_MESSAGE_KEY, message);

/** Returns the handler's value as-is (health checks, file streams, webhooks). */
export const SkipEnvelope = () => SetMetadata(SKIP_ENVELOPE_KEY, true);
