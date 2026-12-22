import { ApiProperty } from '@nestjs/swagger';

export class TokenPairDto {
  @ApiProperty({
    description: 'JWT access token used in the Authorization header',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example.access-token',
  })
  accessToken: string;

  @ApiProperty({
    description: 'JWT refresh token used to obtain a new token pair',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example.refresh-token',
  })
  refreshToken: string;

  @ApiProperty({
    description: 'Authentication scheme for the access token',
    example: 'Bearer',
    enum: ['Bearer'],
  })
  tokenType: 'Bearer';

  @ApiProperty({
    description: 'Access-token lifetime in seconds',
    example: 900,
    minimum: 1,
  })
  expiresIn: number;
}

export class NonceResponseDto {
  @ApiProperty({
    description: 'Single-use challenge that the wallet must sign',
    example: 'f9f3f35db3f6b524cb75db65fd0fc46d7b8ce91c9d0d2e3bd',
  })
  nonce: string;

  @ApiProperty({
    description: 'Stellar network associated with the challenge',
    example: 'testnet',
    enum: ['mainnet', 'testnet'],
  })
  network: 'mainnet' | 'testnet';

  @ApiProperty({
    description: 'Nonce lifetime in seconds',
    example: 300,
    minimum: 1,
  })
  expiresIn: number;
}

export class ErrorResponseDto {
  @ApiProperty({
    description: 'Indicates that the request failed',
    example: false,
  })
  success: false;

  @ApiProperty({
    description: 'HTTP status code',
    example: 401,
  })
  statusCode: number;

  @ApiProperty({
    description: 'Human-readable error message',
    example: 'Invalid token',
  })
  message: string;

  @ApiProperty({
    description: 'HTTP reason phrase',
    example: 'Unauthorized',
  })
  error: string;

  @ApiProperty({
    description: 'Stable application error code',
    example: 'invalid_token',
  })
  code: string;

  @ApiProperty({
    description: 'Timestamp when the error was generated',
    example: '2026-12-22T08:02:44.091Z',
    format: 'date-time',
  })
  timestamp: string;

  @ApiProperty({
    description: 'Request path that produced the error',
    example: '/api/v1/auth/login',
  })
  path: string;

  @ApiProperty({
    description: 'Request identifier supplied by the request-id middleware',
    example: '4f339a4e-981d-4e4f-82c4-09d32444d165',
    nullable: true,
  })
  requestId: string | null;
}
