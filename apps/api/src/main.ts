import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { isAllowedOrigin, localAccessMiddleware } from './common/http/local-access';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.use(localAccessMiddleware);
  app.enableCors({ origin: (origin, callback) => callback(null, isAllowedOrigin(origin)), credentials: false });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new HttpExceptionFilter());
  const port = Number(process.env.API_PORT ?? 3000);
  await app.listen(port, '127.0.0.1');
  console.log(`API listening on http://localhost:${port}/api`);
}

bootstrap();
