import http from 'node:http';
import { Server as SocketServer } from 'socket.io';
import app from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { connectDatabase, disconnectDatabase } from './db/connect.js';
import { initializeDatabase } from './db/bootstrap.js';
import { initSockets } from './sockets/index.js';
import { getPublisherUnsubscribe } from './sockets/publisher.js';
import { startScheduler, stopScheduler } from './jobs/scheduler.js';
import { recoverSimulations, shutdownSimulations } from './modules/simulator/simulator.service.js';
import { startMqttBridge, stopMqttBridge } from './integrations/mqtt.bridge.js';

const server = http.createServer(app);

const io = new SocketServer(server, {
  cors: {
    origin: env.clientOrigins,
    credentials: true,
    methods: ['GET', 'POST'],
  },
  transports: ['websocket', 'polling'],
  pingTimeout: 30_000,
  maxHttpBufferSize: 1e6,
});

app.set('io', io);
initSockets(io);

let shuttingDown = false;

async function start() {
  try {
    await connectDatabase();
    await initializeDatabase();
    await recoverSimulations();
    startMqttBridge();
    startScheduler();

    server.listen(env.PORT, () => {
      logger.info(
        {
          port: env.PORT,
          env: env.NODE_ENV,
          origins: env.clientOrigins,
          mqtt: env.MQTT_ENABLED,
        },
        'NexusFlow API is listening'
      );
    });
  } catch (error) {
    logger.fatal({ err: error }, 'Failed to start NexusFlow');
    process.exitCode = 1;
    setTimeout(() => process.exit(1), 100);
  }
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down NexusFlow');

  const force = setTimeout(() => {
    logger.error('Graceful shutdown timed out');
    process.exit(1);
  }, 15_000);
  force.unref();

  try {
    stopScheduler();
    getPublisherUnsubscribe()?.();
    await stopMqttBridge();
    await shutdownSimulations();
    await new Promise((resolve) => server.close(resolve));
    io.close();
    await disconnectDatabase();
    clearTimeout(force);
    logger.info('Shutdown complete');
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, 'Shutdown failed');
    process.exit(1);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection');
});

process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'Uncaught exception');
  shutdown('UNCAUGHT_EXCEPTION');
});

if (!env.isTest) start();

export { app, server, io, start, shutdown };
