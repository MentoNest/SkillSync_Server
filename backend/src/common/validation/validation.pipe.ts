import { ValidationPipe } from '@nestjs/common';
import {
  formatValidationErrors,
  validationExceptionFactory,
} from '../filters/validation-errors';

/** Kept for callers that flatten nested class-validator errors. */
export const flattenErrors = formatValidationErrors;

/**
 * Strict global pipe: strips unknown properties, rejects requests that send
 * them, and converts payloads/params into DTO instances. Failures use the
 * shared `{ field, errors[] }` format.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: validationExceptionFactory,
  });
}
