import { IsIn, IsOptional, Matches } from 'class-validator';

export const STELLAR_PUBLIC_KEY_PATTERN = /^G[A-Z2-7]{55}$/;
export const STELLAR_NETWORKS = ['mainnet', 'testnet'] as const;
export type StellarNetwork = (typeof STELLAR_NETWORKS)[number];

export class NonceDto {
  @Matches(STELLAR_PUBLIC_KEY_PATTERN, {
    message: 'walletAddress must be a valid Stellar public key',
  })
  walletAddress: string;

  @IsOptional()
  @IsIn(STELLAR_NETWORKS)
  network?: StellarNetwork;
}
