const jobStatuses = new Map();
let mqttStatus = {
  enabled: false,
  connected: false,
  lastConnectedAt: null,
  lastError: null,
  messages: 0,
  rejected: 0,
};

export function setJobStatus(name, patch) {
  const current = jobStatuses.get(name) ?? {
    name,
    lastRunAt: null,
    lastFinishedAt: null,
    lastDurationMs: null,
    lastResult: null,
    lastError: null,
    runs: 0,
    skipped: 0,
  };
  jobStatuses.set(name, { ...current, ...patch });
}

export function getJobStatuses() {
  return [...jobStatuses.values()];
}

export function setMqttStatus(patch) {
  mqttStatus = { ...mqttStatus, ...patch };
}

export function getMqttStatus() {
  return { ...mqttStatus };
}

export function incrementMqttMessage(rejected = false) {
  mqttStatus.messages += 1;
  if (rejected) mqttStatus.rejected += 1;
}
