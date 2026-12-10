import { clamp, roundTo } from '../../utils/helpers.js';

function hashSeed(input) {
  let hash = 2166136261;
  const text = String(input);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createPrng(seed) {
  let state = hashSeed(seed);
  return function prng() {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const sensorBase = (sensor) => {
  if (sensor.model?.base !== null && sensor.model?.base !== undefined) {
    return Number(sensor.model.base);
  }
  return (sensor.min + sensor.max) / 2;
};

const sensorNoise = (sensor) => {
  if (sensor.model?.noise !== null && sensor.model?.noise !== undefined) {
    return Math.max(0, Number(sensor.model.noise));
  }
  return Math.max(0.01, (sensor.max - sensor.min) * 0.004);
};

const sensorAmplitude = (sensor) => {
  if (sensor.model?.amplitude !== null && sensor.model?.amplitude !== undefined) {
    return Math.max(0, Number(sensor.model.amplitude));
  }
  return Math.max(0.1, (sensor.max - sensor.min) * 0.04);
};

const isActive = (entry, now) => new Date(entry.until).getTime() > now.getTime();

const isSensorFaulted = (key, faults, now) =>
  faults.some((fault) => fault.key === key && isActive(fault, now));

const anomalyValue = (key, anomalies, now) => {
  const anomaly = anomalies.find((entry) => entry.key === key && isActive(entry, now));
  return anomaly ? Number(anomaly.value) : null;
};

const phaseFor = (key, seed) => {
  const hash = hashSeed(`${seed}:${key}`);
  return (hash % 1000) / 1000;
};

export function createGenerator({ device, scenario, seed, intervalSec }) {
  const prng = createPrng(`${seed}:${device.deviceId}`);
  const sensors = (device.sensors ?? []).filter((sensor) => sensor.enabled !== false);
  const state = new Map();
  const tempSensor = sensors.find((sensor) => sensor.type === 'temperature');
  const tempBase = tempSensor ? sensorBase(tempSensor) : 24;
  let ticks = 0;

  for (const sensor of sensors) {
    state.set(sensor.key, sensorBase(sensor));
  }

  const overrides = new Map((scenario?.sensorOverrides ?? []).map((item) => [item.key, item]));

  const effectiveModel = (sensor) => {
    const override = overrides.get(sensor.key);
    return {
      base: override?.base ?? sensorBase(sensor),
      amplitude: override?.amplitude ?? sensorAmplitude(sensor),
      noise: override?.noise ?? sensorNoise(sensor),
      type: sensor.model?.type ?? 'random_walk',
    };
  };

  const generateReading = (sensor, timestamp, controls, readings) => {
    if (isSensorFaulted(sensor.key, controls.sensorFailures ?? [], timestamp)) return null;
    if (prng() < (scenario?.behavior?.sensorFailureChance ?? 0)) return null;

    const model = effectiveModel(sensor);
    let value = state.get(sensor.key) ?? model.base;
    const seconds = timestamp.getTime() / 1000;
    const phase = phaseFor(sensor.key, seed) * Math.PI * 2;

    if (sensor.type === 'uptime') {
      value = Math.max(0, value + intervalSec);
    } else if (sensor.type === 'battery') {
      value -= 0.002 * Math.max(1, intervalSec / 5);
    } else if (sensor.type === 'humidity' && tempSensor) {
      const temperature = readings[tempSensor.key] ?? tempBase;
      const target = model.base - (temperature - tempBase) * 1.2;
      value = value + (target - value) * 0.18 + (prng() - 0.5) * 2 * model.noise;
    } else if (model.type === 'sine') {
      const period = sensor.type === 'temperature' ? 86400 : 3600;
      value =
        model.base +
        model.amplitude * Math.sin((seconds / period) * Math.PI * 2 + phase) +
        (prng() - 0.5) * 2 * model.noise;
    } else if (model.type === 'constant') {
      value = model.base;
    } else {
      value =
        value +
        (model.base - value) * 0.08 +
        (prng() - 0.5) * 2 * model.noise +
        (sensor.type === 'rssi' && prng() < 0.015 ? -8 : 0);
    }

    const walkValue = value;

    if (sensor.type === 'temperature') {
      value += Number(scenario?.behavior?.temperatureBias ?? 0);
    }
    if (sensor.type === 'humidity') {
      value += Number(scenario?.behavior?.humidityBias ?? 0);
    }

    const bias = controls.bias?.[sensor.key];
    if (bias !== undefined && bias !== null && Number.isFinite(Number(bias))) {
      value += Number(bias);
    }

    const injected = anomalyValue(sensor.key, controls.anomalies ?? [], timestamp);
    if (injected !== null) value = injected;

    if (prng() < (scenario?.behavior?.anomalyChance ?? 0)) {
      value = sensor.warnHigh ?? sensor.criticalHigh ?? sensor.max * 0.9;
      if (sensor.warnHigh === null && sensor.criticalHigh === null) {
        value = model.base + (sensor.max - model.base) * 0.85;
      }
    }

    value = clamp(value, sensor.min, sensor.max);
    value = roundTo(value, sensor.precision);
    state.set(sensor.key, clamp(walkValue, sensor.min, sensor.max));
    return value;
  };

  const next = (controls = {}, timestamp = new Date()) => {
    ticks += 1;
    const readings = {};
    const quality = {};
    const sensorFailureChance = scenario?.behavior?.sensorFailureChance ?? 0;
    const offlineRoll = prng();
    const offline =
      !controls.offline && sensorFailureChance === 0
        ? offlineRoll < (scenario?.behavior?.offlineChance ?? 0)
        : false;

    for (const sensor of sensors) {
      const value = generateReading(sensor, timestamp, controls, readings);
      if (value === null) {
        quality[sensor.key] = 'fault';
      } else {
        readings[sensor.key] = value;
        quality[sensor.key] = 'good';
      }
    }

    return {
      envelope: {
        schemaVersion: 1,
        deviceId: device.deviceId,
        source: 'simulator',
        ts: timestamp.toISOString(),
        readings,
        quality,
        meta: {
          firmware: device.firmware,
          scenarioId: String(scenario?._id ?? ''),
        },
      },
      offline,
      tick: ticks,
    };
  };

  const batch = ({ from, to, stepSec, controls = {} }) => {
    const start = new Date(from).getTime();
    const end = new Date(to).getTime();
    const stepMs = Math.max(1, stepSec) * 1000;
    const envelopes = [];
    for (let time = start; time <= end; time += stepMs) {
      const { envelope } = next(controls, new Date(time));
      envelope.seq = envelopes.length + 1;
      envelopes.push(envelope);
    }
    return envelopes;
  };

  return { next, batch, getTicks: () => ticks };
}

export function generateBackfillEnvelopes({
  device,
  scenario,
  seed,
  intervalSec,
  from,
  to,
  maxPoints,
}) {
  const count =
    Math.floor((new Date(to).getTime() - new Date(from).getTime()) / (intervalSec * 1000)) + 1;
  if (count <= 0) throw new Error('The selected range is too short for this interval.');
  if (count > maxPoints) {
    throw new Error(`The range produces ${count} points; the maximum is ${maxPoints}.`);
  }
  const generator = createGenerator({ device, scenario, seed, intervalSec });
  return generator.batch({ from, to, stepSec: intervalSec });
}
