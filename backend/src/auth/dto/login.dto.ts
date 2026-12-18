import { IsNotEmpty, IsString, Matches } from 'class-validator';
import { NonceDto } from './nonce.dto';

export class LoginDto extends NonceDto {
  @IsString()
  @IsNotEmpty()
  nonce: string;

  /** Base64 ed25519 signature of the nonce, produced by the wallet. */
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/, {
    message: 'signature must be base64 encoded',
  })
  signature: string;
}
