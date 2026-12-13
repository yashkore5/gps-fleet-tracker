import type { MqttClient } from "mqtt";
import type { Logger } from "pino";
import { emitLocationUpdate } from "../realtime/socket";
import { processGpsReading } from "../services/telemetry.service";

const TOPIC_DEVICE_REGEX = /^fleet\/device\/([^/]+)\/telemetry$/;

function extractDeviceIdFromTopic(topic: string): string | undefined {
  return TOPIC_DEVICE_REGEX.exec(topic)?.[1];
}

async function handleTelemetryMessage(
  topic: string,
  payload: Buffer,
  logger: Logger,
): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload.toString("utf8")) as unknown;
  } catch (err) {
    logger.warn({ topic, err }, "Ignored malformed JSON on MQTT telemetry topic");
    return;
  }

  let normalizedPayload: unknown = parsed;
  if (
    parsed !== null &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    !("deviceId" in parsed)
  ) {
    const topicDeviceId = extractDeviceIdFromTopic(topic);
    if (topicDeviceId) {
      normalizedPayload = { ...parsed, deviceId: topicDeviceId };
    }
  }

  try {
    const result = await processGpsReading(normalizedPayload);
    if (result.accepted && result.latestUpdated && result.locationUpdate) {
      emitLocationUpdate(result.locationUpdate);
    }

    if (result.duplicate) {
      logger.debug(
        { deviceId: result.deviceId, deviceTimestamp: result.deviceTimestamp },
        "Ignored duplicate QoS 1 MQTT telemetry",
      );
    } else {
      logger.debug(
        {
          deviceId: result.deviceId,
          vehicleId: result.vehicleId,
          latestUpdated: result.latestUpdated,
        },
        "Processed MQTT telemetry",
      );
    }
  } catch (err) {
    logger.warn({ topic, err }, "Failed to process MQTT telemetry packet");
  }
}

export function attachTelemetrySubscriber(
  client: MqttClient,
  logger: Logger,
): void {
  const topic = process.env.MQTT_TOPIC ?? "fleet/device/+/telemetry";

  client.on("connect", () => {
    client.subscribe(topic, { qos: 1 }, (err) => {
      if (err) {
        logger.error({ topic, err }, "Failed to subscribe to MQTT telemetry topic");
        return;
      }
      logger.info({ topic, qos: 1 }, "Subscribed to MQTT telemetry topic");
    });
  });

  client.on("message", (msgTopic: string, payload: Buffer) => {
    void handleTelemetryMessage(msgTopic, payload, logger);
  });
}
