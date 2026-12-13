import "dotenv/config";
import http from "node:http";
import pino from "pino";
import app from "./app";

const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
});

const port = Number(process.env.PORT ?? 5000);
const server = http.createServer(app);

server.listen(port, () => {
  logger.info({ port }, "GPS Fleet Tracker backend listening");
});
