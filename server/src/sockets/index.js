import { initPublisher, setPublisherUnsubscribe } from './publisher.js';
import { User } from '../models/User.js';
import { verifyAccessToken } from '../utils/security.js';
import { hasPermission, PERMISSIONS } from '../config/permissions.js';
import { logger } from '../config/logger.js';

export function initSockets(io) {
  initPublisher(io);

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('AUTH_REQUIRED'));
      const payload = verifyAccessToken(token);
      const user = await User.findById(payload.sub);
      if (!user || user.status !== 'active') return next(new Error('ACCOUNT_INACTIVE'));
      if ((user.tokenVersion ?? 0) !== (payload.tv ?? 0)) {
        return next(new Error('SESSION_REVOKED'));
      }
      socket.data.user = {
        id: String(user._id),
        name: user.name,
        role: user.role,
      };
      socket.data.deviceRooms = new Set();
      return next();
    } catch (error) {
      return next(new Error(error.code ?? 'AUTH_FAILED'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user.id}`);
    if (hasPermission(user.role, PERMISSIONS.DASHBOARD_VIEW)) {
      socket.join('dashboard');
    }

    socket.on('subscribe:device', (deviceId) => {
      if (!hasPermission(user.role, PERMISSIONS.TELEMETRY_READ)) return;
      if (typeof deviceId !== 'string' || deviceId.length > 80) return;
      if (socket.data.deviceRooms.size >= 50) {
        socket.emit('subscription:error', { message: 'Device subscription limit reached.' });
        return;
      }
      socket.join(`device:${deviceId}`);
      socket.data.deviceRooms.add(deviceId);
      socket.emit('subscription:ok', { deviceId });
    });

    socket.on('unsubscribe:device', (deviceId) => {
      if (typeof deviceId !== 'string') return;
      socket.leave(`device:${deviceId}`);
      socket.data.deviceRooms.delete(deviceId);
    });

    socket.on('disconnect', (reason) => {
      logger.debug({ socketId: socket.id, reason, userId: user.id }, 'Socket disconnected');
    });
  });

  const heartbeat = setInterval(() => {
    for (const socket of io.sockets.sockets.values()) {
      if (!socket.conn?.readyState || socket.conn.readyState === 'closed') {
        socket.disconnect(true);
      }
    }
  }, 60_000).unref?.();

  setPublisherUnsubscribe(() => clearInterval(heartbeat));

  io.engine.on('connection_error', (error) => {
    logger.warn({ code: error.code, message: error.message }, 'Socket connection error');
  });

  return io;
}

export function socketStats(io) {
  return {
    clients: io?.engine?.clientsCount ?? 0,
    rooms: io?.sockets?.adapter?.rooms?.size ?? 0,
  };
}
