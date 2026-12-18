import { BadRequestException, ValidationError, ValidationPipe } from '@nestjs/common';

export interface FieldErrors {
  field: string;
  errors: string[];
}

export function flattenErrors(errors: ValidationError[], parent = ''): FieldErrors[] {
  return errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    return [
      ...(error.constraints
        ? [{ field, errors: Object.values(error.constraints) }]
        : []),
      ...flattenErrors(error.children ?? [], field),
    ];
  });
}

/**
 * Strict global pipe: strips unknown properties, rejects requests that send
 * them, and converts payloads/params into DTO instances.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) =>
      new BadRequestException({
        message: 'Validation failed',
        error: 'Bad Request',
        errors: flattenErrors(errors),
      }),
  });
}
