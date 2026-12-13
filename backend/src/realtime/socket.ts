import type { Server as HttpServer } from "node:http";
import type { Logger } from "pino";
import { Server as SocketIOServer } from "socket.io";
import type { DeviceStatus } from "../models/Device";

export interface LocationUpdatePayload {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  deviceId: string;
  deviceName: string;
  latitude: number;
  longitude: number;
  speed: number;
  deviceTimestamp: Date;
  receivedAt: Date;
  status: DeviceStatus;
}

let io: SocketIOServer | null = null;

/** Initialize the Socket.IO server on the shared HTTP server and log client connections. */
export function initSocketServer(
  httpServer: HttpServer,
  logger: Logger,
): SocketIOServer {
  const socketServer = new SocketIOServer(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
      credentials: true,
    },
  });

  socketServer.on("connection", (socket) => {
    logger.info({ socketId: socket.id }, "Socket.IO client connected");
    socket.on("disconnect", (reason) => {
      logger.info({ socketId: socket.id, reason }, "Socket.IO client disconnected");
    });
  });

  io = socketServer;
  return socketServer;
}

/** Broadcast an accepted latest vehicle location update to all connected clients. */
export function emitLocationUpdate(payload: LocationUpdatePayload): void {
  io?.emit("location:update", payload);
}

/** Disconnect Socket.IO clients and close the server during graceful shutdown. */
export async function closeSocketServer(logger?: Logger): Promise<void> {
  if (!io) {
    return;
  }

  const activeServer = io;
  io = null;

  await new Promise<void>((resolve, reject) => {
    activeServer.close((err) => (err ? reject(err) : resolve()));
  });
  logger?.info("Socket.IO server closed");
}
