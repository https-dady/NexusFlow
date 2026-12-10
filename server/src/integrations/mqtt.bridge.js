import mqtt from 'mqtt';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { incrementMqttMessage, setMqttStatus } from '../runtime/state.js';
import { ingestTelemetry } from '../modules/telemetry/telemetry.service.js';

let client = null;

function topicDeviceId(topic) {
  const parts = topic.split('/');
  const index = parts.indexOf('devices');
  return index >= 0 ? parts[index + 1] : null;
}

export function startMqttBridge() {
  if (!env.MQTT_ENABLED) {
    setMqttStatus({ enabled: false, connected: false });
    logger.info('MQTT bridge disabled by configuration');
    return null;
  }
  if (client) return client;

  setMqttStatus({ enabled: true, connected: false, lastError: null });
  client = mqtt.connect(env.MQTT_URL, {
    clientId: `nexusflow-bridge-${process.pid}-${Math.random().toString(16).slice(2, 8)}`,
    username: env.MQTT_USERNAME || undefined,
    password: env.MQTT_PASSWORD || undefined,
    clean: true,
    reconnectPeriod: 5000,
    connectTimeout: 15_000,
  });

  client.on('connect', () => {
    setMqttStatus({ connected: true, lastConnectedAt: new Date(), lastError: null });
    logger.info({ url: env.MQTT_URL }, 'MQTT bridge connected');
    const topics = [
      `${env.MQTT_TOPIC_PREFIX}/devices/+/telemetry`,
      `${env.MQTT_TOPIC_PREFIX}/devices/+/readings`,
    ];
    client.subscribe(topics, { qos: 1 }, (error) => {
      if (error) logger.error({ error: error.message }, 'MQTT subscription failed');
    });
  });

  client.on('reconnect', () => setMqttStatus({ connected: false }));
  client.on('close', () => setMqttStatus({ connected: false }));
  client.on('error', (error) => {
    setMqttStatus({ connected: false, lastError: error.message });
    logger.error({ error: error.message }, 'MQTT bridge error');
  });

  client.on('message', async (topic, buffer) => {
    if (!topic.includes('/devices/')) return;
    let payload;
    try {
      payload = JSON.parse(buffer.toString('utf8'));
    } catch {
      incrementMqttMessage(true);
      logger.warn({ topic }, 'MQTT payload was not valid JSON');
      return;
    }
    const deviceId = payload.deviceId ?? topicDeviceId(topic);
    if (!deviceId) {
      incrementMqttMessage(true);
      return;
    }
    try {
      await ingestTelemetry(
        {
          schemaVersion: payload.schemaVersion ?? 1,
          deviceId,
          source: 'mqtt',
          ts: payload.ts,
          readings: payload.readings ?? payload.metrics,
          quality: payload.quality,
          seq: payload.seq,
          meta: payload.meta,
        },
        { evaluateRules: true }
      );
      incrementMqttMessage(false);
    } catch (error) {
      incrementMqttMessage(true);
      logger.warn({ error: error.message, topic, deviceId }, 'MQTT telemetry rejected');
    }
  });

  return client;
}

export async function stopMqttBridge() {
  if (!client) return;
  const active = client;
  client = null;
  await new Promise((resolve) => active.end(false, {}, resolve));
  setMqttStatus({ connected: false });
  logger.info('MQTT bridge stopped');
}
