import { VersioningType } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { join } from 'path';
import { AppModule } from './app.module';
import { validateEnvironment } from './config/environment';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ResponseInterceptor } from './common/response/response.interceptor';
import { setupGracefulShutdown } from './common/shutdown/graceful-shutdown';
import { createValidationPipe } from './common/validation/validation.pipe';

async function bootstrap() {
  const env = validateEnvironment(process.env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  setupGracefulShutdown(app);
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI });
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useStaticAssets(join(process.cwd(), 'uploads'), { prefix: '/uploads/' });

  if (!env.isProduction) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('SkillSync API')
        .setDescription('SkillSync authentication and application API')
        .setVersion('1')
        .addBearerAuth(
          {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
            description: 'Enter a valid SkillSync access token',
          },
          'Bearer Auth',
        )
        .addTag(
          'Authentication',
          'Wallet-based authentication and token exchange',
        )
        .addTag('Wallet', 'Stellar wallet challenge generation')
        .addTag(
          'Session Management',
          'Current-session logout and global session revocation',
        )
        .build(),
    );
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  await app.listen(env.port);
}

bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
