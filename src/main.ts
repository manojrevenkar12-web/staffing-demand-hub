import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './api/app.module';

async function main() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });
  app.enableShutdownHooks();
  app.enableCors({ origin: process.env.PORTAL_ORIGIN ?? false });
  await app.listen(Number(process.env.PORT ?? 3000));
}
void main();
