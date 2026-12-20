import { Keypair } from '@stellar/stellar-sdk';
import { WalletStrategy } from './wallet.strategy';

describe('WalletStrategy', () => {
  const strategy = new WalletStrategy();
  const keypair = Keypair.random();
  const message = 'Sign in to SkillSync nonce-123';

  it('accepts valid Stellar public keys', () => {
    expect(strategy.isValidAddress(keypair.publicKey())).toBe(true);
  });

  it('rejects malformed or secret addresses', () => {
    expect(strategy.isValidAddress('not-a-wallet')).toBe(false);
    expect(strategy.isValidAddress(keypair.secret())).toBe(false);
    expect(strategy.isValidAddress('')).toBe(false);
  });

  it('verifies a signature created by the wallet owner', () => {
    const signature = keypair.sign(Buffer.from(message)).toString('base64');
    expect(strategy.verify(keypair.publicKey(), message, signature)).toBe(true);
  });

  it('rejects a signature made by another wallet', () => {
    const other = Keypair.random();
    const signature = other.sign(Buffer.from(message)).toString('base64');
    expect(strategy.verify(keypair.publicKey(), message, signature)).toBe(false);
  });

  it('rejects tampered messages', () => {
    const signature = keypair.sign(Buffer.from(message)).toString('base64');
    expect(strategy.verify(keypair.publicKey(), `${message}!`, signature)).toBe(false);
  });

  it('returns false for invalid base64 signatures without throwing', () => {
    expect(strategy.verify(keypair.publicKey(), message, '%%%not-base64%%%')).toBe(false);
  });

  it('returns false for invalid wallet addresses', () => {
    const signature = keypair.sign(Buffer.from(message)).toString('base64');
    expect(strategy.verify('invalid', message, signature)).toBe(false);
  });
});
