import { SetMetadata } from '@nestjs/common';

export const OPTIONAL_AUTH_KEY = 'auth:optional';

/**
 * Lets a route work with or without a valid token: `req.user` is set when the
 * token is valid and left undefined otherwise.
 */
export const OptionalAuth = () => SetMetadata(OPTIONAL_AUTH_KEY, true);
