import "dotenv/config";
import http from "node:http";
import pino from "pino";
import app from "./app";
import { connectDatabase } from "./config/database";

const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
});

const port = Number(process.env.PORT ?? 3000);
const server = http.createServer(app);

async function start(): Promise<void> {
  try {
    await connectDatabase(logger, server);
    server.listen(port, () => {
      logger.info({ port }, "GPS Fleet Tracker backend listening");
    });
  } catch (err) {
    logger.error({ err }, "Failed to start backend");
    process.exit(1);
  }
}

void start();
