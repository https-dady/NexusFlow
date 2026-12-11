import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../../src/app.js';
import { connectDatabase, disconnectDatabase } from '../../src/db/connect.js';
import { initializeDatabase } from '../../src/db/bootstrap.js';
import { User } from '../../src/models/User.js';
import { hashPassword } from '../../src/utils/security.js';
import { shutdownSimulations } from '../../src/modules/simulator/simulator.service.js';

let mongod;
let adminToken;
let operatorToken;
let viewerToken;
let testDevice;

const api = () => request(app);
const auth = (token) => ({ Authorization: `Bearer ${token}` });

async function login(email, password) {
  const response = await api().post('/api/v1/auth/login').send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken;
}

async function createUser(name, email, role) {
  const passwordHash = await hashPassword('UserPass!123');
  await User.create({
    name,
    email,
    role,
    status: 'active',
    passwordHash,
    passwordChangedAt: new Date(),
  });
}

async function waitFor(check, { timeout = 8000, interval = 150 } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw new Error('Timed out waiting for condition');
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDatabase(mongod.getUri('nexusflow_test'));
  await initializeDatabase();
  await createUser('Test Admin', 'admin@test.local', 'admin');
  await createUser('Test Operator', 'operator@test.local', 'operator');
  await createUser('Test Viewer', 'viewer@test.local', 'viewer');
  adminToken = await login('admin@test.local', 'UserPass!123');
  operatorToken = await login('operator@test.local', 'UserPass!123');
  viewerToken = await login('viewer@test.local', 'UserPass!123');
});

afterAll(async () => {
  await shutdownSimulations();
  await disconnectDatabase();
  await mongod?.stop();
});

describe('health, authentication and RBAC', () => {
  it('reports liveness and readiness', async () => {
    const live = await api().get('/api/v1/health');
    expect(live.status).toBe(200);
    expect(live.body.status).toBe('ok');
    const ready = await api().get('/api/v1/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.checks.database).toBe('connected');
  });

  it('rejects unauthenticated access', async () => {
    const response = await api().get('/api/v1/devices');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('MISSING_TOKEN');
  });

  it('rejects weak registration passwords', async () => {
    const response = await api()
      .post('/api/v1/auth/register')
      .send({ name: 'Weak User', email: 'weak@test.local', password: 'weak' });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('registers, logs in and refreshes a session', async () => {
    const agent = request.agent(app);
    const register = await agent
      .post('/api/v1/auth/register')
      .send({ name: 'New Viewer', email: 'new-viewer@test.local', password: 'ViewerPass!123' });
    expect(register.status).toBe(201);
    expect(register.body.user.role).toBe('viewer');
    expect(register.body.accessToken).toBeTruthy();

    const me = await agent.get('/api/v1/auth/me').set(auth(register.body.accessToken));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('new-viewer@test.local');

    const refreshed = await agent.post('/api/v1/auth/refresh');
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.accessToken).toBeTruthy();

    const logout = await agent.post('/api/v1/auth/logout');
    expect(logout.status).toBe(200);
    const afterLogout = await agent.post('/api/v1/auth/refresh');
    expect(afterLogout.status).toBe(401);
  });

  it('enforces role permissions', async () => {
    const viewerCreate = await api()
      .post('/api/v1/devices')
      .set(auth(viewerToken))
      .send({ name: 'Forbidden Device', type: 'temperature_humidity' });
    expect(viewerCreate.status).toBe(403);

    const viewerUsers = await api().get('/api/v1/users').set(auth(viewerToken));
    expect(viewerUsers.status).toBe(403);

    const operatorUsers = await api().get('/api/v1/users').set(auth(operatorToken));
    expect(operatorUsers.status).toBe(403);

    const adminUsers = await api().get('/api/v1/users').set(auth(adminToken));
    expect(adminUsers.status).toBe(200);
  });

  it('prevents lower roles from escalating privileges', async () => {
    const users = await api().get('/api/v1/users?search=operator@test.local').set(auth(adminToken));
    const operator = users.body.data[0];
    const response = await api()
      .patch(`/api/v1/users/${operator.id}`)
      .set(auth(adminToken))
      .send({ role: 'super_admin' });
    expect(response.status).toBe(403);
  });
});

describe('devices, telemetry, rules and alerts', () => {
  it('creates a device and ingests telemetry', async () => {
    const created = await api()
      .post('/api/v1/devices')
      .set(auth(adminToken))
      .send({
        name: 'Integration Cold Room',
        type: 'temperature_humidity',
        source: 'simulated',
        location: { zone: 'Test Zone', label: 'Rack 1' },
        tags: ['test'],
      });
    expect(created.status).toBe(201);
    testDevice = created.body.device;
    expect(testDevice.sensors.length).toBeGreaterThan(2);

    const ingest = await api()
      .post('/api/v1/telemetry/ingest')
      .set(auth(adminToken))
      .send({
        deviceId: testDevice.deviceId,
        readings: { temperature: 50.5, humidity: 55, battery: 90, rssi: -60, uptime: 1200 },
      });
    expect(ingest.status).toBe(202);
    expect(ingest.body.accepted).toBe(true);

    const history = await api()
      .get(`/api/v1/telemetry/device/${testDevice.deviceId}?resolution=raw`)
      .set(auth(viewerToken));
    expect(history.status).toBe(200);
    expect(history.body.points.length).toBeGreaterThan(0);
    expect(history.body.points[0].metrics.temperature).toBe(50.5);
  });

  it('creates a rule and raises a deduplicated alert', async () => {
    const rule = await api()
      .post('/api/v1/rules')
      .set(auth(adminToken))
      .send({
        name: 'Integration overheat',
        severity: 'critical',
        deviceSelector: { mode: 'device', deviceIds: [testDevice.id] },
        conditions: {
          logic: 'AND',
          items: [{ metric: 'temperature', operator: 'gt', value: 40 }],
        },
        actions: [
          { type: 'alert', roles: ['admin'], message: '{device} hit {value}°C' },
          { type: 'notify', roles: ['admin'] },
        ],
        cooldownSec: 0,
      });
    expect(rule.status).toBe(201);
    expect(rule.body.rule.conditionCount).toBe(1);

    const reingest = await api()
      .post('/api/v1/telemetry/ingest')
      .set(auth(adminToken))
      .send({
        deviceId: testDevice.deviceId,
        readings: { temperature: 51.2, humidity: 54, battery: 89, rssi: -61, uptime: 1260 },
      });
    expect(reingest.status).toBe(202);

    const alert = await waitFor(async () => {
      const response = await api()
        .get(`/api/v1/alerts?active=true&deviceId=${testDevice.deviceId}`)
        .set(auth(adminToken));
      return response.body.data?.[0] ?? null;
    });
    expect(alert.severity).toBe('critical');
    expect(alert.occurrenceCount).toBeGreaterThanOrEqual(1);
    expect(alert.message).toContain('Integration Cold Room');

    const ack = await api().post(`/api/v1/alerts/${alert.id}/acknowledge`).set(auth(operatorToken));
    expect(ack.status).toBe(200);
    expect(ack.body.alert.status).toBe('acknowledged');

    const resolved = await api()
      .post(`/api/v1/alerts/${alert.id}/resolve`)
      .set(auth(operatorToken))
      .send({ note: 'Verified by integration test' });
    expect(resolved.status).toBe(200);
    expect(resolved.body.alert.status).toBe('resolved');

    const notifications = await api().get('/api/v1/notifications').set(auth(adminToken));
    expect(notifications.status).toBe(200);
    expect(notifications.body.data.length).toBeGreaterThan(0);
  });

  it('lists alert summaries and rule executions', async () => {
    const summary = await api().get('/api/v1/alerts/summary').set(auth(viewerToken));
    expect(summary.status).toBe(200);
    expect(summary.body.active).toBeDefined();

    const executions = await api()
      .get(`/api/v1/logs/executions?deviceId=${testDevice.deviceId}`)
      .set(auth(operatorToken));
    expect(executions.status).toBe(200);
    expect(executions.body.data.length).toBeGreaterThan(0);
  });

  it('blocks operators from archiving devices', async () => {
    const response = await api()
      .post(`/api/v1/devices/${testDevice.deviceId}/archive`)
      .set(auth(operatorToken))
      .send({ confirmation: testDevice.deviceId });
    expect(response.status).toBe(403);
  });

  it('serves dashboard and analytics aggregates', async () => {
    const dashboard = await api().get('/api/v1/dashboard/overview').set(auth(viewerToken));
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.devices.total).toBeGreaterThan(0);
    expect(dashboard.body.alerts.active).toBeDefined();

    const analytics = await api().get('/api/v1/analytics/overview?range=24h').set(auth(adminToken));
    expect(analytics.status).toBe(200);
    expect(analytics.body.metrics.length).toBeGreaterThan(0);
    expect(analytics.body.telemetry.points).toBeGreaterThan(0);

    const usage = await api().get('/api/v1/analytics/devices?range=24h').set(auth(adminToken));
    expect(usage.status).toBe(200);
    expect(usage.body.data.length).toBeGreaterThan(0);
  });

  it('exports CSV reports and restricts audit exports', async () => {
    const alerts = await api().get('/api/v1/reports/alerts').set(auth(adminToken));
    expect(alerts.status).toBe(200);
    expect(alerts.headers['content-type']).toMatch(/text\/csv/);
    expect(alerts.headers['content-disposition']).toMatch(/nexusflow-alerts/);

    const operatorAudit = await api().get('/api/v1/reports/audit').set(auth(operatorToken));
    expect(operatorAudit.status).toBe(403);

    const adminAudit = await api().get('/api/v1/reports/audit').set(auth(adminToken));
    expect(adminAudit.status).toBe(200);
  });

  it('protects audit logs and sanitises query input', async () => {
    const operatorLogs = await api().get('/api/v1/logs/audit').set(auth(operatorToken));
    expect(operatorLogs.status).toBe(403);
    const adminLogs = await api().get('/api/v1/logs/audit').set(auth(adminToken));
    expect(adminLogs.status).toBe(200);

    const sanitized = await api()
      .get('/api/v1/devices')
      .query({ 'search[$ne]': 'x' })
      .set(auth(viewerToken));
    expect(sanitized.status).toBe(200);
  });

  it('updates settings as admin and blocks operators', async () => {
    const operator = await api()
      .patch('/api/v1/settings')
      .set(auth(operatorToken))
      .send({ orgName: 'Nope' });
    expect(operator.status).toBe(403);

    const admin = await api()
      .patch('/api/v1/settings')
      .set(auth(adminToken))
      .send({ orgName: 'NexusFlow Test Lab' });
    expect(admin.status).toBe(200);
    expect(admin.body.settings.orgName).toBe('NexusFlow Test Lab');
  });

  it('reports detailed system health to administrators', async () => {
    const response = await api().get('/api/v1/system/health').set(auth(adminToken));
    expect(response.status).toBe(200);
    expect(response.body.database.status).toBe('connected');
    expect(response.body.retention.telemetryDays).toBeGreaterThan(0);
  });
});

describe('simulator control plane', () => {
  let simulatedDevice;

  it('starts, pauses, resumes and stops a simulation', async () => {
    const created = await api()
      .post('/api/v1/devices')
      .set(auth(operatorToken))
      .send({ name: 'Simulator Device', type: 'air_quality', source: 'simulated' });
    expect(created.status).toBe(201);
    simulatedDevice = created.body.device;

    const started = await api()
      .post('/api/v1/simulator/runs/start')
      .set(auth(operatorToken))
      .send({ deviceId: simulatedDevice.deviceId, intervalSec: 2 });
    expect(started.status).toBe(201);
    const runId = started.body.run.id;
    expect(started.body.run.state).toBe('running');

    await new Promise((resolve) => setTimeout(resolve, 2600));
    const runs = await api()
      .get(`/api/v1/simulator/runs?deviceId=${simulatedDevice.deviceId}`)
      .set(auth(operatorToken));
    expect(runs.status).toBe(200);
    expect(runs.body.data[0].generatedCount).toBeGreaterThan(0);

    const paused = await api()
      .post(`/api/v1/simulator/runs/${runId}/pause`)
      .set(auth(operatorToken));
    expect(paused.status).toBe(200);
    expect(paused.body.run.state).toBe('paused');

    const resumed = await api()
      .post(`/api/v1/simulator/runs/${runId}/resume`)
      .set(auth(operatorToken));
    expect(resumed.status).toBe(200);
    expect(resumed.body.run.state).toBe('running');

    const stopped = await api()
      .post(`/api/v1/simulator/runs/${runId}/stop`)
      .set(auth(operatorToken));
    expect(stopped.status).toBe(200);
    expect(stopped.body.run.state).toBe('stopped');
  });

  it('backfills historical telemetry', async () => {
    const to = new Date();
    const from = new Date(to.getTime() - 10 * 60_000);
    const response = await api().post('/api/v1/simulator/backfill').set(auth(operatorToken)).send({
      deviceId: simulatedDevice.deviceId,
      intervalSec: 60,
      from: from.toISOString(),
      to: to.toISOString(),
    });
    expect(response.status).toBe(201);
    expect(response.body.inserted).toBeGreaterThan(5);
  });

  it('rejects duplicate active runs', async () => {
    const first = await api()
      .post('/api/v1/simulator/runs/start')
      .set(auth(operatorToken))
      .send({ deviceId: simulatedDevice.deviceId, intervalSec: 2 });
    expect(first.status).toBe(201);
    const second = await api()
      .post('/api/v1/simulator/runs/start')
      .set(auth(operatorToken))
      .send({ deviceId: simulatedDevice.deviceId, intervalSec: 2 });
    expect(second.status).toBe(409);
    await api().post(`/api/v1/simulator/runs/${first.body.run.id}/stop`).set(auth(operatorToken));
  });
});
