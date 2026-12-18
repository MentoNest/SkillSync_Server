export interface JwtPayload {
  sub: string;
  wallet: string;
  roles: string[];
  type: 'access' | 'refresh';
  jti?: string;
  iat?: number;
  exp?: number;
}

export interface AuthUser {
  id: string;
  wallet: string;
  roles: string[];
  jti?: string;
}

export type AuthErrorCode =
  | 'missing_token'
  | 'invalid_token'
  | 'token_expired'
  | 'token_revoked';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}
