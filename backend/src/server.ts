import "dotenv/config";
import http from "node:http";
import type { MqttClient } from "mqtt";
import pino from "pino";
import app from "./app";
import { connectDatabase } from "./config/database";
import { connectMqtt, disconnectMqtt } from "./mqtt/mqttClient";
import { attachTelemetrySubscriber } from "./mqtt/mqttSubscriber";
import { closeSocketServer, initSocketServer } from "./realtime/socket";

const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
});

const port = Number(process.env.PORT ?? 3000);
const server = http.createServer(app);

async function start(): Promise<void> {
  let mqttClient: MqttClient | null = null;

  try {
    await connectDatabase(logger, server, async () => {
      if (mqttClient) {
        await disconnectMqtt(mqttClient, logger);
      }
      await closeSocketServer(logger);
    });

    initSocketServer(server, logger);
    mqttClient = connectMqtt(logger);
    attachTelemetrySubscriber(mqttClient, logger);

    server.listen(port, () => {
      logger.info({ port }, "GPS Fleet Tracker backend listening");
    });
  } catch (err) {
    logger.error({ err }, "Failed to start backend");
    process.exit(1);
  }
}

void start();
