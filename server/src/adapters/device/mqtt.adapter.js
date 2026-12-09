import { EventEmitter } from 'node:events';
import { BaseDeviceAdapter } from './simulator.adapter.js';

export class MqttAdapter extends BaseDeviceAdapter {
  constructor({ client, topicPrefix = 'nexusflow/v1' }) {
    super(null);
    this.kind = 'mqtt';
    this.client = client;
    this.topicPrefix = topicPrefix;
    this.emitter = new EventEmitter();
  }

  async initialize() {
    if (!this.client) throw new Error('MQTT client is not available.');
    return this;
  }

  async connect() {
    this.connected = true;
    this.emit('status', { state: 'online', reason: 'MQTT bridge connected' });
  }

  async start() {
    this.client.on('message', this.onMessage);
    await this.client.subscribeAsync?.(`${this.topicPrefix}/devices/+/telemetry`, { qos: 1 });
  }

  onMessage = (topic, payload) => {
    try {
      const data = JSON.parse(payload.toString('utf8'));
      this.emit('telemetry', {
        topic,
        envelope: { ...data, source: 'mqtt' },
      });
    } catch (error) {
      this.emit('error', error);
    }
  };

  async stop() {
    this.client?.removeListener('message', this.onMessage);
  }
}
