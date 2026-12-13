import mqtt, { type IClientOptions, type MqttClient } from "mqtt";
import type { Logger } from "pino";

export function connectMqtt(logger: Logger): MqttClient {
  const brokerUrl = process.env.MQTT_BROKER_URL ?? "mqtt://127.0.0.1:1883";

  const options: IClientOptions = {
    reconnectPeriod: 5000,
    connectTimeout: 30_000,
    clean: true,
  };

  if (process.env.MQTT_USERNAME) {
    options.username = process.env.MQTT_USERNAME;
  }
  if (process.env.MQTT_PASSWORD) {
    options.password = process.env.MQTT_PASSWORD;
  }
  if (brokerUrl.startsWith("mqtts://") || brokerUrl.startsWith("wss://")) {
    options.rejectUnauthorized =
      process.env.MQTT_TLS_REJECT_UNAUTHORIZED !== "false";
  }

  const client = mqtt.connect(brokerUrl, options);

  client.on("connect", () => {
    logger.info({ brokerUrl }, "MQTT broker connected");
  });
  client.on("reconnect", () => {
    logger.warn({ brokerUrl }, "MQTT broker reconnecting");
  });
  client.on("offline", () => {
    logger.warn("MQTT client offline");
  });
  client.on("close", () => {
    logger.info("MQTT connection closed");
  });
  client.on("error", (err: Error) => {
    logger.error({ err }, "MQTT client error");
  });

  return client;
}

export async function disconnectMqtt(
  client: MqttClient,
  logger: Logger,
): Promise<void> {
  await client.endAsync();
  logger.info("MQTT client disconnected");
}
