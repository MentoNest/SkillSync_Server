import { BadRequestException, ValidationError } from '@nestjs/common';
import { ErrorCode } from '../exceptions/app.exceptions';

export interface FieldErrors {
  field: string;
  errors: string[];
}

/**
 * Flattens class-validator errors (including nested children) into
 * `{ field, errors[] }` entries. Nested fields use dotted paths.
 */
export function formatValidationErrors(
  errors: ValidationError[],
  parent = '',
): FieldErrors[] {
  const result: FieldErrors[] = [];
  for (const error of errors) {
    const field = parent ? `${parent}.${error.property}` : error.property;
    if (error.constraints) {
      result.push({ field, errors: Object.values(error.constraints) });
    }
    if (error.children?.length) {
      result.push(...formatValidationErrors(error.children, field));
    }
  }
  return result;
}

/** Use as `ValidationPipe({ exceptionFactory })`. */
export function validationExceptionFactory(
  errors: ValidationError[],
): BadRequestException {
  return new BadRequestException({
    message: 'Validation failed',
    error: 'Bad Request',
    code: ErrorCode.ValidationFailed,
    errors: formatValidationErrors(errors),
  });
}
