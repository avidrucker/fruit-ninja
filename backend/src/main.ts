import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { FRONTEND_ORIGINS } from './config';

async function bootstrap() {
  const PORT = process.env.PORT ?? 3000;
  const app = await NestFactory.create(AppModule);
  
  // Enable CORS
  app.enableCors({
    origin: FRONTEND_ORIGINS,
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type'],
    credentials: true,
  });

  // Loopback only, so nothing else on your network can reach this server.
  await app.listen(PORT, '127.0.0.1', () => {
    console.log(`Server started on port ${PORT}`);
  });
}
bootstrap();