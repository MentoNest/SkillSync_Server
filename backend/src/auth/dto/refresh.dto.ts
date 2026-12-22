import { ApiProperty } from '@nestjs/swagger';
import { IsJWT } from 'class-validator';

export class RefreshDto {
  @ApiProperty({
    description: 'JWT refresh token issued by the login endpoint',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example.refresh-token',
    format: 'JWT',
  })
  @IsJWT()
  refreshToken: string;
}
