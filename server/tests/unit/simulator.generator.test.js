import { describe, expect, it } from 'vitest';
import {
  createGenerator,
  createPrng,
  generateBackfillEnvelopes,
} from '../../src/modules/simulator/simulator.generator.js';

const device = {
  deviceId: 'NF-ENV-TEST',
  firmware: 'sim-test',
  sensors: [
    {
      key: 'temperature',
      label: 'Temperature',
      type: 'temperature',
      unit: '°C',
      min: -20,
      max: 60,
      precision: 1,
      model: { type: 'random_walk', base: 24, noise: 0.2 },
      enabled: true,
    },
    {
      key: 'humidity',
      label: 'Humidity',
      type: 'humidity',
      unit: '%',
      min: 0,
      max: 100,
      precision: 1,
      model: { type: 'random_walk', base: 50, noise: 1 },
      enabled: true,
    },
    {
      key: 'battery',
      label: 'Battery',
      type: 'battery',
      unit: '%',
      min: 0,
      max: 100,
      precision: 0,
      model: { type: 'random_walk', base: 80, noise: 0 },
      enabled: true,
    },
    {
      key: 'uptime',
      label: 'Uptime',
      type: 'uptime',
      unit: 's',
      min: 0,
      max: 100000000,
      precision: 0,
      model: { type: 'random_walk', base: 100, noise: 0 },
      enabled: true,
    },
  ],
};

const scenario = {
  _id: 'scenario-1',
  seed: 'seed',
  behavior: {
    anomalyChance: 0,
    sensorFailureChance: 0,
    offlineChance: 0,
    temperatureBias: 0,
    humidityBias: 0,
  },
  sensorOverrides: [],
};

describe('simulator generator', () => {
  it('produces deterministic sequences from the same seed', () => {
    const a = createGenerator({ device, scenario, seed: 'abc', intervalSec: 5 });
    const b = createGenerator({ device, scenario, seed: 'abc', intervalSec: 5 });
    const first = a.next({}, new Date('2026-01-01T00:00:00Z'));
    const second = b.next({}, new Date('2026-01-01T00:00:00Z'));
    expect(first.envelope.readings).toEqual(second.envelope.readings);
  });

  it('keeps generated readings inside sensor bounds', () => {
    const generator = createGenerator({ device, scenario, seed: 'bounds', intervalSec: 2 });
    for (let index = 0; index < 200; index += 1) {
      const { envelope } = generator.next({}, new Date(2026, 0, 1, 0, 0, index * 2));
      expect(envelope.readings.temperature).toBeGreaterThanOrEqual(-20);
      expect(envelope.readings.temperature).toBeLessThanOrEqual(60);
      expect(envelope.readings.humidity).toBeGreaterThanOrEqual(0);
      expect(envelope.readings.humidity).toBeLessThanOrEqual(100);
    }
  });

  it('marks sensors as faulted when failures are injected', () => {
    const generator = createGenerator({ device, scenario, seed: 'fault', intervalSec: 2 });
    const { envelope } = generator.next(
      { sensorFailures: [{ key: 'temperature', until: new Date(Date.now() + 60_000) }] },
      new Date()
    );
    expect(envelope.quality.temperature).toBe('fault');
    expect(envelope.readings.temperature).toBeUndefined();
  });

  it('applies scenario bias to temperature', () => {
    const hot = { ...scenario, behavior: { ...scenario.behavior, temperatureBias: 10 } };
    const normal = createGenerator({ device, scenario, seed: 'bias', intervalSec: 5 });
    const biased = createGenerator({ device, scenario: hot, seed: 'bias', intervalSec: 5 });
    const date = new Date('2026-02-01T12:00:00Z');
    const base = normal.next({}, date).envelope.readings.temperature;
    const hotValue = biased.next({}, date).envelope.readings.temperature;
    expect(hotValue).toBeGreaterThan(base);
  });

  it('generates bounded backfill batches', () => {
    const from = new Date('2026-01-01T00:00:00Z');
    const to = new Date('2026-01-01T00:10:00Z');
    const points = generateBackfillEnvelopes({
      device,
      scenario,
      seed: 'batch',
      intervalSec: 60,
      from,
      to,
      maxPoints: 100,
    });
    expect(points).toHaveLength(11);
    expect(points[0].seq).toBe(1);
    expect(points.at(-1).ts).toBe('2026-01-01T00:10:00.000Z');
  });

  it('rejects backfills above the point limit', () => {
    expect(() =>
      generateBackfillEnvelopes({
        device,
        scenario,
        seed: 'too-many',
        intervalSec: 60,
        from: new Date('2026-01-01T00:00:00Z'),
        to: new Date('2026-01-02T00:00:00Z'),
        maxPoints: 10,
      })
    ).toThrow(/maximum/);
  });

  it('creates a repeatable pseudo random generator', () => {
    const a = createPrng('seed');
    const b = createPrng('seed');
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
