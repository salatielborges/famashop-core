import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  // Disable NestJS built-in body parser so RawBodyMiddleware can capture the
  // raw request body for webhook routes before JSON parsing happens.
  const app = await NestFactory.create(AppModule, { bodyParser: false });

  // Security headers
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", '*.r2.cloudflarestorage.com'],
        },
      },
    }),
  );

  app.use(cookieParser());

  // Manually apply body parsing only for non-webhook routes.
  // Webhook routes use RawBodyMiddleware (registered in AppModule) to capture
  // the raw body for HMAC signature verification.
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/webhooks')) return next();
    express.json()(req, res, next);
  });
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/webhooks')) return next();
    express.urlencoded({ extended: true })(req, res, next);
  });

  app.enableCors({
    origin: ['https://app.famashop.com.br', /\.famashop\.com\.br$/],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
