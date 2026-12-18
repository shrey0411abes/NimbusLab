import { createApp } from './app.js';
import { getEnv } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './db/connection.js';
import { seedInfrastructure } from './db/seed.js';

async function bootstrap(): Promise<void> {
  const env = getEnv();

  await connectDatabase(env.MONGODB_URI);
  await seedInfrastructure();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`[nimbuslab-api] Simulated control plane listening on port ${env.PORT}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[nimbuslab-api] Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[nimbuslab-api] Fatal startup error:', err);
  process.exit(1);
});
