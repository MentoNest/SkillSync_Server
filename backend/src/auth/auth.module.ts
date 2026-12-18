import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { TokenBlacklistService } from './token-blacklist.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if (!secret) {
          throw new Error('JWT_SECRET must be set');
        }
        return { secret };
      },
    }),
  ],
  providers: [JwtAuthGuard, TokenBlacklistService],
  exports: [JwtAuthGuard, TokenBlacklistService, JwtModule],
})
export class AuthModule {}
