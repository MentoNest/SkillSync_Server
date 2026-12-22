import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../common/auth/auth-user';
import type { AuthUser } from '../common/auth/auth-user';
import { validationExceptionFactory } from '../common/filters/validation-errors';
import { AuthService } from './auth.service';
import {
  ErrorResponseDto,
  NonceResponseDto,
  TokenPairDto,
} from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import {
  NonceDto,
  NonceParamsDto,
  NonceQueryDto,
  STELLAR_NETWORKS,
} from './dto/nonce.dto';
import { RefreshDto } from './dto/refresh.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

@Controller({ path: 'auth', version: '1' })
@ApiTags('Authentication')
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: validationExceptionFactory,
  }),
)
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('nonce')
  @HttpCode(HttpStatus.OK)
  @ApiTags('Wallet')
  @ApiOperation({
    summary: 'Create a wallet authentication challenge',
    description:
      'Creates a single-use nonce for a Stellar wallet. The nonce expires after the configured lifetime and must be signed by the wallet before login.',
  })
  @ApiBody({ type: NonceDto })
  @ApiOkResponse({ description: 'Nonce created', type: NonceResponseDto })
  @ApiBadRequestResponse({
    description: 'Invalid wallet or network',
    type: ErrorResponseDto,
  })
  @ApiInternalServerErrorResponse({
    description: 'Nonce could not be created',
    type: ErrorResponseDto,
  })
  nonce(@Body() dto: NonceDto) {
    return this.auth.createNonce(dto);
  }

  @Get('nonce/:wallet')
  @HttpCode(HttpStatus.OK)
  @ApiTags('Wallet')
  @ApiOperation({
    summary: 'Create a wallet authentication challenge',
    description:
      'Creates a single-use nonce for the supplied Stellar wallet address. The wallet signs this challenge to prove ownership during login.',
  })
  @ApiParam({
    name: 'wallet',
    description: 'Stellar public key for the wallet',
    example: 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUV',
  })
  @ApiQuery({
    name: 'network',
    required: false,
    enum: STELLAR_NETWORKS,
    description: 'Stellar network for the challenge',
    example: 'testnet',
  })
  @ApiOkResponse({ description: 'Nonce created', type: NonceResponseDto })
  @ApiBadRequestResponse({
    description: 'Invalid wallet or network',
    type: ErrorResponseDto,
  })
  @ApiInternalServerErrorResponse({
    description: 'Nonce could not be created',
    type: ErrorResponseDto,
  })
  nonceByWallet(
    @Param() params: NonceParamsDto,
    @Query() query: NonceQueryDto,
  ) {
    return this.auth.createNonce({
      walletAddress: params.wallet,
      network: query.network,
    });
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Authenticate a Stellar wallet',
    description:
      'Consumes the issued nonce and verifies the wallet signature. A valid signature creates or updates the user and returns access and refresh tokens.',
  })
  @ApiBody({ type: LoginDto })
  @ApiOkResponse({
    description: 'Authentication succeeded',
    type: TokenPairDto,
  })
  @ApiBadRequestResponse({
    description: 'Malformed login request',
    type: ErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Nonce or signature is invalid',
    type: ErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Wallet is not permitted on this network',
    type: ErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description: 'Login attempt limit exceeded',
    type: ErrorResponseDto,
  })
  @ApiInternalServerErrorResponse({
    description: 'Authentication failed',
    type: ErrorResponseDto,
  })
  login(@Body() dto: LoginDto, @Req() request: Request) {
    return this.auth.login(dto, request.ip);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rotate authentication tokens',
    description:
      'Verifies the refresh token and issues a new access/refresh token pair for the current user.',
  })
  @ApiBody({ type: RefreshDto })
  @ApiOkResponse({ description: 'Tokens refreshed', type: TokenPairDto })
  @ApiBadRequestResponse({
    description: 'Malformed refresh request',
    type: ErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Refresh token is invalid or expired',
    type: ErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Refresh is not permitted',
    type: ErrorResponseDto,
  })
  @ApiInternalServerErrorResponse({
    description: 'Token rotation failed',
    type: ErrorResponseDto,
  })
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard)
  @ApiTags('Session Management')
  @ApiBearerAuth('Bearer Auth')
  @ApiOperation({
    summary: 'Log out the current session',
    description:
      'Revokes the access token presented in the Authorization header. Other sessions remain active.',
  })
  @ApiNoContentResponse({ description: 'Current access token revoked' })
  @ApiUnauthorizedResponse({
    description: 'Access token is missing or invalid',
    type: ErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Session logout is forbidden',
    type: ErrorResponseDto,
  })
  @ApiInternalServerErrorResponse({
    description: 'Logout failed',
    type: ErrorResponseDto,
  })
  async logout(@CurrentUser() user: AuthUser) {
    await this.auth.logout(user.id, user.jti, user.iat);
  }

  @Post('revoke-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard)
  @ApiTags('Session Management')
  @ApiBearerAuth('Bearer Auth')
  @ApiOperation({
    summary: 'Revoke all user sessions',
    description:
      'Revokes every access and refresh token issued to the authenticated user before this request. The current token is revoked as part of the operation.',
  })
  @ApiNoContentResponse({ description: 'All user sessions revoked' })
  @ApiUnauthorizedResponse({
    description: 'Access token is missing or invalid',
    type: ErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Session revocation is forbidden',
    type: ErrorResponseDto,
  })
  @ApiInternalServerErrorResponse({
    description: 'Session revocation failed',
    type: ErrorResponseDto,
  })
  async revokeAll(@CurrentUser() user: AuthUser) {
    await this.auth.revokeAll(user.id);
  }
}
