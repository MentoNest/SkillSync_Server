import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches } from 'class-validator';
import { NonceDto } from './nonce.dto';

export class LoginDto extends NonceDto {
  @ApiProperty({
    description: 'Single-use challenge issued by the nonce endpoint',
    example: 'f9f3f35db3f6b524cb75db65fd0fc46d7b8ce91c9d0d2e3bd',
  })
  @IsString()
  @IsNotEmpty()
  nonce: string;

  @ApiProperty({
    description: 'Base64-encoded Ed25519 signature of the nonce',
    example: 'MEUCIQDz6YF5jYMn2p9m8A8VrMZQY3V0Y2K1hNzN4mR2rU8QYQ==',
    format: 'base64',
  })
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/, {
    message: 'signature must be base64 encoded',
  })
  signature: string;
}
