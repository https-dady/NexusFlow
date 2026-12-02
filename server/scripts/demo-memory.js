/**
 * Boots a fully seeded NexusFlow demo against an ephemeral MongoDB instance.
 *
 * This is a convenience runner for local reviews, screenshots and demos where
 * a MongoDB server is not installed. It uses the same API, socket server,
 * scheduler and simulator runtime as production, seeded through the shared
 * `seedDemoData()` routine.
 *
 * Usage:
 *   npm run demo:memory -w server
 *
 * Environment overrides:
 *   DEMO_DB_PORT   MongoDB port for the in-memory instance (default 27099)
 *   PORT           API port (default 5000)
 */
import net from 'node:net';

const dbPort = Number(process.env.DEMO_DB_PORT || 27099);
const apiPort = Number(process.env.PORT || 5000);
const uiPort = Number(process.env.CLIENT_UI_PORT || 5173);

process.env.NODE_ENV = process.env.NODE_ENV || 'development';
process.env.PORT = String(apiPort);
process.env.MONGODB_URI = `mongodb://127.0.0.1:${dbPort}/nexusflow?directConnection=true`;
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || 'demo-only-access-secret-change-before-deploying-7f3c';
process.env.SEED_SUPERADMIN_EMAIL = process.env.SEED_SUPERADMIN_EMAIL || 'admin@nexusflow.local';
process.env.SEED_SUPERADMIN_PASSWORD = process.env.SEED_SUPERADMIN_PASSWORD || 'NexusFlow!Demo2026';
process.env.CLIENT_ORIGIN =
  process.env.CLIENT_ORIGIN ||
  [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
    'http://localhost:5180',
    'http://127.0.0.1:5180',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
    'http://localhost:5000',
    'http://127.0.0.1:5000',
  ].join(',');
// Demo traffic is bursty (page tours, screenshot runs); keep the guardrails on
// in real deployments and out of the way for this local showcase.
process.env.RATE_LIMIT_ENABLED = process.env.RATE_LIMIT_ENABLED || 'false';

const { MongoMemoryServer } = await import('mongodb-memory-server');

function assertPortFree(port, label) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', (error) => {
      reject(
        new Error(
          `${label} port ${port} is already in use (${error.code}). Stop the other process or set an override.`
        )
      );
    });
    probe.once('listening', () => {
      probe.close(() => resolve());
    });
    probe.listen(port, '127.0.0.1');
  });
}

await assertPortFree(apiPort, 'API');
await assertPortFree(dbPort, 'MongoDB');

console.log(`Starting an in-memory MongoDB on port ${dbPort}…`);
const mongod = await MongoMemoryServer.create({
  instance: { port: dbPort, dbName: 'nexusflow' },
});

let dbConnected = false;
let runtime;

async function shutdown(signal = 'SIGINT') {
  console.log(`\nStopping demo (${signal})…`);
  try {
    runtime?.io?.close();
    if (runtime?.server?.listening) {
      await new Promise((resolve) => runtime.server.close(resolve));
    }
    if (dbConnected) {
      const { disconnectDatabase } = await import('../src/db/connect.js');
      await disconnectDatabase().catch(() => {});
    }
    await mongod.stop();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

try {
  const { connectDatabase, disconnectDatabase } = await import('../src/db/connect.js');
  const { initializeDatabase } = await import('../src/db/bootstrap.js');
  const { seedDemoData } = await import('../src/db/seed.js');

  await connectDatabase();
  dbConnected = true;
  await initializeDatabase();
  await seedDemoData();

  // The real server entrypoint connects on boot and resumes queued runs.
  await disconnectDatabase();
  dbConnected = false;

  runtime = await import('../src/server.js');
  if (!runtime.server.listening) {
    await new Promise((resolve, reject) => {
      runtime.server.once('listening', resolve);
      runtime.server.once('error', reject);
    });
  }
  dbConnected = true;

  console.log(`
NexusFlow demo is running.

  Web UI : http://localhost:${uiPort}  (npm run dev -w client)
  API    : http://localhost:${apiPort}/api/v1
  Health : http://localhost:${apiPort}/api/v1/health

  Super Admin : admin@nexusflow.local / NexusFlow!Demo2026
  Administrator: admin@nexusflow.local / NexusFlow!Demo2026
  Operator     : operator@nexusflow.local / NexusFlow!Demo2026
  Viewer       : viewer@nexusflow.local / NexusFlow!Demo2026

  Press Ctrl+C to stop.
`);
} catch (error) {
  console.error('Demo failed to start:', error);
  await mongod.stop().catch(() => {});
  process.exit(1);
}
