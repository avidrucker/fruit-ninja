import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const PORT = process.env.PORT ?? 3000;
  const app = await NestFactory.create(AppModule);
  
  // Enable CORS
  app.enableCors({
    origin: [
      'https://fruitninja.mberrishdev.me',
      'http://localhost:3000',  // For local development
      'http://localhost:5500',  // For local development
      'http://localhost:3050',  // The local frontend (frontend/server.js)
      'http://127.0.0.1:3050',
    ],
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