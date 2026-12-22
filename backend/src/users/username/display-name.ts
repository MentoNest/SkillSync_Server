/** Default display name derived from the wallet address prefix. */
export function defaultDisplayName(walletAddress: string): string {
  return walletAddress.slice(0, 8);
}
