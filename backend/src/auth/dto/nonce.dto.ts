import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';

export const STELLAR_PUBLIC_KEY_PATTERN = /^G[A-Z2-7]{55}$/;
export const STELLAR_NETWORKS = ['mainnet', 'testnet'] as const;
export type StellarNetwork = (typeof STELLAR_NETWORKS)[number];

export class NonceQueryDto {
  @ApiPropertyOptional({
    description: 'Stellar network for which the challenge is generated',
    enum: STELLAR_NETWORKS,
    example: 'testnet',
  })
  @IsOptional()
  @IsIn(STELLAR_NETWORKS)
  network?: StellarNetwork;
}

export class NonceDto extends NonceQueryDto {
  @ApiProperty({
    description:
      'Stellar public key that will sign the authentication challenge',
    example: 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUV',
    pattern: STELLAR_PUBLIC_KEY_PATTERN.source,
  })
  @Matches(STELLAR_PUBLIC_KEY_PATTERN, {
    message: 'walletAddress must be a valid Stellar public key',
  })
  walletAddress: string;
}

export class NonceParamsDto {
  @ApiProperty({
    description:
      'Stellar public key that will sign the authentication challenge',
    example: 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUV',
    pattern: STELLAR_PUBLIC_KEY_PATTERN.source,
  })
  @Matches(STELLAR_PUBLIC_KEY_PATTERN, {
    message: 'wallet must be a valid Stellar public key',
  })
  wallet: string;
}
