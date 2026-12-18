import { Injectable } from '@nestjs/common';
import { Keypair, StrKey } from '@stellar/stellar-sdk';

/** Verifies that a Stellar wallet signed a message. Works on mainnet and testnet. */
@Injectable()
export class WalletStrategy {
  isValidAddress(walletAddress: string): boolean {
    return StrKey.isValidEd25519PublicKey(walletAddress);
  }

  verify(
    walletAddress: string,
    message: string,
    signatureBase64: string,
  ): boolean {
    if (!this.isValidAddress(walletAddress)) return false;
    try {
      return Keypair.fromPublicKey(walletAddress).verify(
        Buffer.from(message, 'utf8'),
        Buffer.from(signatureBase64, 'base64'),
      );
    } catch {
      return false;
    }
  }
}
