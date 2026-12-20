import { VersioningType } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { validateEnvironment } from './config/environment';
import { configureSecurityHeaders } from './config/security';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ResponseInterceptor } from './common/response/response.interceptor';
import { createValidationPipe } from './common/validation/validation.pipe';

async function bootstrap() {
  const env = validateEnvironment(process.env);
  const app = await NestFactory.create(AppModule);
  configureSecurityHeaders(app, env.nodeEnv);
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI });
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));
  app.useGlobalFilters(new AllExceptionsFilter());

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('SkillSync API').setVersion('1').build(),
  );
  SwaggerModule.setup('docs', app, document);

  await app.listen(env.port);
}

bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
