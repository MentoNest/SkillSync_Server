import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';

/** Machine-readable error codes the frontend can switch on. */
export enum ErrorCode {
  BadRequest = 'bad_request',
  ValidationFailed = 'validation_failed',
  Unauthorized = 'unauthorized',
  MissingToken = 'missing_token',
  InvalidToken = 'invalid_token',
  TokenExpired = 'token_expired',
  TokenRevoked = 'token_revoked',
  InvalidSignature = 'invalid_signature',
  NonceExpired = 'nonce_expired',
  TooManyAttempts = 'too_many_attempts',
  Forbidden = 'forbidden',
  NotFound = 'not_found',
  Conflict = 'conflict',
  TooManyRequests = 'too_many_requests',
  Internal = 'internal_server_error',
}

export const STATUS_ERROR_CODES: Record<number, ErrorCode> = {
  400: ErrorCode.BadRequest,
  401: ErrorCode.Unauthorized,
  403: ErrorCode.Forbidden,
  404: ErrorCode.NotFound,
  409: ErrorCode.Conflict,
  429: ErrorCode.TooManyRequests,
  500: ErrorCode.Internal,
};

function body(message: string, code: ErrorCode, error: string) {
  return { message, code, error };
}

export class AppBadRequestException extends BadRequestException {
  constructor(message: string, code: ErrorCode = ErrorCode.BadRequest) {
    super(body(message, code, 'Bad Request'));
  }
}

export class AppUnauthorizedException extends UnauthorizedException {
  constructor(message: string, code: ErrorCode = ErrorCode.Unauthorized) {
    super(body(message, code, 'Unauthorized'));
  }
}

export class AppForbiddenException extends ForbiddenException {
  constructor(message: string, code: ErrorCode = ErrorCode.Forbidden) {
    super(body(message, code, 'Forbidden'));
  }
}

export class AppNotFoundException extends NotFoundException {
  constructor(message: string, code: ErrorCode = ErrorCode.NotFound) {
    super(body(message, code, 'Not Found'));
  }
}

export class AppConflictException extends ConflictException {
  constructor(message: string, code: ErrorCode = ErrorCode.Conflict) {
    super(body(message, code, 'Conflict'));
  }
}
