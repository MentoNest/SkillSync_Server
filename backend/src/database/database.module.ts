import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { join } from 'path';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        type: 'postgres' as const,
        url: process.env.DATABASE_URL,
        autoLoadEntities: true,
        synchronize: process.env.DB_SYNCHRONIZE === 'true',
        migrations: [join(__dirname, '..', 'migrations', '*{.ts,.js}')],
        migrationsRun: process.env.DB_MIGRATIONS_RUN === 'true',
      }),
    }),
  ],
})
export class DatabaseModule {}
