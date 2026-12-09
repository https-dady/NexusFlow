import { EventEmitter } from 'node:events';
import { env } from '../../config/env.js';
import { createGenerator } from '../../modules/simulator/simulator.generator.js';

export class BaseDeviceAdapter extends EventEmitter {
  constructor(device) {
    super();
    this.device = device;
    this.kind = 'base';
    this.connected = false;
  }

  async initialize() {
    return this;
  }

  async connect() {
    this.connected = true;
    this.emit('status', { state: 'online', reason: 'Adapter connected' });
    return this;
  }

  async disconnect() {
    this.connected = false;
    this.emit('status', { state: 'offline', reason: 'Adapter disconnected' });
  }

  async start() {}

  pause() {}

  resume() {}

  async stop() {}

  async shutdown() {
    await this.stop();
    await this.disconnect();
    this.removeAllListeners();
  }

  getStatus() {
    return { connected: this.connected, kind: this.kind };
  }

  async executeCommand(_command) {
    throw new Error('ACTUATORS_DISABLED: hardware commands are disabled by configuration.');
  }
}

export class SimulatorAdapter extends BaseDeviceAdapter {
  constructor({ device, scenario, run, controls = {} }) {
    super(device);
    this.kind = 'simulator';
    this.scenario = scenario;
    this.run = run;
    this.controls = controls;
    this.state = 'idle';
    this.seq = device.lastSeq ?? 0;
    this.count = 0;
    this.lastTickAt = null;
    this.nextTickAt = null;
    this.timer = null;
    this.ticking = false;
    this.wasOffline = false;
    this.generator = createGenerator({
      device,
      scenario,
      seed: run.seed,
      intervalSec: Math.max(env.simulatorMinIntervalSec, run.intervalSec),
    });
    this.intervalMs = Math.max(env.simulatorMinIntervalSec, run.intervalSec) * 1000;
  }

  async connect() {
    this.connected = true;
    this.state = 'connected';
    this.emit('status', { state: 'online', reason: 'Simulation connected' });
    return this;
  }

  async start() {
    if (!this.connected) await this.connect();
    this.state = 'running';
    this.schedule();
    this.emit('state', { state: 'running' });
    return this;
  }

  schedule() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), this.intervalMs);
    this.timer.unref?.();
    this.nextTickAt = new Date(Date.now() + this.intervalMs);
  }

  async tick() {
    if (this.state !== 'running' || this.ticking) return;
    this.ticking = true;
    try {
      const now = new Date();
      const offlineUntil = this.controls.offlineUntil ? new Date(this.controls.offlineUntil) : null;
      const forcedOffline = this.controls.offline === true && (!offlineUntil || offlineUntil > now);
      if (forcedOffline) {
        if (!this.wasOffline) {
          this.wasOffline = true;
          this.emit('status', {
            state: 'offline',
            reason: 'Injected network interruption',
          });
        }
        this.lastTickAt = now;
        this.emit('tick', { count: this.count, skipped: true, lastTickAt: now });
        return;
      }
      if (this.wasOffline) {
        this.wasOffline = false;
        this.emit('status', { state: 'online', reason: 'Network restored' });
      }

      const { envelope, offline } = this.generator.next(this.controls, now);
      this.count += 1;
      this.seq += 1;
      this.lastTickAt = now;
      this.nextTickAt = new Date(now.getTime() + this.intervalMs);

      if (offline) {
        this.emit('status', { state: 'offline', reason: 'Scenario network interruption' });
        this.emit('tick', { count: this.count, skipped: true, lastTickAt: now });
        return;
      }

      envelope.seq = this.seq;
      envelope.meta.runId = String(this.run._id ?? this.run.id);
      envelope.meta.scenarioId = String(this.scenario._id ?? this.scenario.id);
      envelope.meta.simulated = true;
      this.emit('telemetry', { envelope, count: this.count });
      this.emit('tick', { count: this.count, skipped: false, lastTickAt: now });
    } catch (error) {
      this.emit('error', error);
    } finally {
      this.ticking = false;
    }
  }

  pause() {
    this.state = 'paused';
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.emit('state', { state: 'paused' });
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'running';
    this.schedule();
    this.emit('state', { state: 'running' });
  }

  updateControls(controls) {
    this.controls = controls;
    if (controls.offline === false) this.wasOffline = false;
  }

  async stop() {
    this.state = 'stopped';
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.emit('state', { state: 'stopped' });
  }

  async shutdown() {
    await this.stop();
    this.connected = false;
    this.removeAllListeners();
  }

  getStatus() {
    return {
      connected: this.connected,
      kind: this.kind,
      state: this.state,
      generatedCount: this.count,
      lastTickAt: this.lastTickAt,
      nextTickAt: this.nextTickAt,
    };
  }
}
