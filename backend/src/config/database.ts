import type { Server } from "node:http";
import mongoose from "mongoose";
import type { Logger } from "pino";

const READY_STATES: Record<number, string> = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

export function getDatabaseState(): string {
  return READY_STATES[mongoose.connection.readyState] ?? "disconnected";
}

export async function connectDatabase(
  logger: Logger,
  server?: Server,
  onShutdown?: () => Promise<void>,
): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI environment variable is required");
  }

  // Register listeners once before connect so initial connection and errors are logged.
  if (mongoose.connection.listenerCount("connected") === 0) {
    mongoose.connection.on("connected", () => {
      logger.info("MongoDB connected");
    });
    mongoose.connection.on("error", (err: Error) => {
      logger.error({ err }, "MongoDB connection error");
    });
    mongoose.connection.on("disconnected", () => {
      logger.warn("MongoDB disconnected");
    });
  }

  await mongoose.connect(uri);

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down gracefully");

    try {
      if (server?.listening) {
        await new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      }
      if (onShutdown) {
        await onShutdown();
      }
      await mongoose.connection.close();
      process.exit(0);
    } catch (err) {
      logger.error({ err }, "Error during graceful shutdown");
      process.exit(1);
    }
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}
