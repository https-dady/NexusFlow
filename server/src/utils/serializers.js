export function serializeDoc(doc) {
  if (!doc) return null;
  const obj = doc.toObject ? doc.toObject() : { ...doc };
  if (obj._id !== undefined) {
    obj.id = String(obj._id);
    delete obj._id;
  }
  if (obj.__v !== undefined) delete obj.__v;
  return obj;
}

export function serializeMany(docs) {
  return docs.map(serializeDoc);
}

export function serializeDevice(device) {
  const obj = serializeDoc(device);
  if (!obj) return null;
  obj.sensorCount = Array.isArray(obj.sensors) ? obj.sensors.length : 0;
  delete obj.metadata;
  return obj;
}

export function serializeAlert(alert) {
  const obj = serializeDoc(alert);
  if (!obj) return null;
  obj.deviceId = obj.deviceKey;
  return obj;
}

export function serializeRule(rule) {
  const obj = serializeDoc(rule);
  if (!obj) return null;
  obj.conditionCount = obj.conditions?.items?.length ?? 0;
  return obj;
}

export function serializeNotification(notification) {
  return serializeDoc(notification);
}
