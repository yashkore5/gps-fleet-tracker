import "dotenv/config";
import mqtt, { type IClientOptions } from "mqtt";

type SimMode = "normal" | "duplicate" | "delayed" | "offline" | "mixed";

interface DeviceSimState {
  deviceId: string;
  latitude: number;
  longitude: number;
  heading: number;
  speed: number;
  lastPayload?: Record<string, unknown>;
}

function parseArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

function parsePositiveInt(raw: string, label: string): number {
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`Invalid ${label} "${raw}"`);
  }
  return value;
}

function resolveMode(raw: string | undefined): SimMode {
  const mode = (raw ?? "normal") as SimMode;
  const valid: SimMode[] = ["normal", "duplicate", "delayed", "offline", "mixed"];
  if (!valid.includes(mode)) {
    throw new Error(`Invalid --mode "${raw}". Expected one of: ${valid.join(", ")}`);
  }
  return mode;
}

const count = parsePositiveInt(
  parseArgValue("--count") ?? process.env.FLEET_COUNT ?? "30",
  "count",
);
const intervalMs = parsePositiveInt(
  parseArgValue("--interval") ?? "10000",
  "interval",
);
const mode = resolveMode(parseArgValue("--mode"));
const offlineCount = Number.parseInt(
  parseArgValue("--offline-count") ?? (mode === "offline" || mode === "mixed" ? "3" : "0"),
  10,
);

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
  options.rejectUnauthorized = process.env.MQTT_TLS_REJECT_UNAUTHORIZED !== "false";
}

// Spread initial vehicle positions around Mumbai (non-zero coordinates).
const devices: DeviceSimState[] = Array.from({ length: count }, (_, idx) => ({
  deviceId: `GPS${String(idx + 1).padStart(3, "0")}`,
  latitude: Number((19.04 + (idx % 10) * 0.012).toFixed(6)),
  longitude: Number((72.83 + Math.floor(idx / 10) * 0.015).toFixed(6)),
  heading: (idx * 37) % 360,
  speed: 25 + (idx % 6) * 7,
}));

const client = mqtt.connect(brokerUrl, options);
let tick = 0;
let timer: NodeJS.Timeout | null = null;

function publishTick(): void {
  if (!client.connected) {
    console.warn("Simulator waiting for MQTT broker connection...");
    return;
  }

  tick += 1;
  const activeLimit = Math.max(0, devices.length - Math.max(0, offlineCount));
  let published = 0;

  for (let i = 0; i < activeLimit; i += 1) {
    const dev = devices[i];
    const topic = `fleet/device/${dev.deviceId}/telemetry`;

    // Advance simulated position slightly along heading.
    const rad = (dev.heading * Math.PI) / 180;
    dev.latitude = Number((dev.latitude + Math.cos(rad) * 0.0005).toFixed(6));
    dev.longitude = Number((dev.longitude + Math.sin(rad) * 0.0005).toFixed(6));
    dev.heading = (dev.heading + 5) % 360;

    let payload: Record<string, unknown>;

    const sendDuplicate =
      (mode === "duplicate" || (mode === "mixed" && i % 5 === 0)) &&
      tick > 1 &&
      tick % 2 === 0 &&
      dev.lastPayload !== undefined;

    const sendDelayed =
      (mode === "delayed" || (mode === "mixed" && i % 7 === 0)) &&
      tick > 1 &&
      tick % 3 === 0;

    if (sendDuplicate && dev.lastPayload) {
      payload = dev.lastPayload;
    } else if (sendDelayed) {
      payload = {
        deviceId: dev.deviceId,
        latitude: dev.latitude,
        longitude: dev.longitude,
        speed: dev.speed,
        heading: dev.heading,
        deviceTimestamp: new Date(Date.now() - 45_000).toISOString(),
      };
    } else {
      payload = {
        deviceId: dev.deviceId,
        latitude: dev.latitude,
        longitude: dev.longitude,
        speed: dev.speed,
        heading: dev.heading,
        deviceTimestamp: new Date().toISOString(),
      };
      dev.lastPayload = payload;
    }

    client.publish(topic, JSON.stringify(payload), { qos: 1 }, (err) => {
      if (err) {
        console.error(`Publish error for ${dev.deviceId}:`, err.message);
      }
    });
    published += 1;
  }

  console.log(
    `[tick=${tick}] Published QoS 1 telemetry for ${published}/${count} devices (mode=${mode}, offline=${count - activeLimit})`,
  );
}

client.on("connect", () => {
  console.log(
    `GPS simulator connected to ${brokerUrl} (count=${count}, interval=${intervalMs}ms, mode=${mode})`,
  );
  publishTick();
  if (!timer) {
    timer = setInterval(publishTick, intervalMs);
  }
});

client.on("error", (err) => {
  console.error("Simulator MQTT error:", err.message);
});

async function shutdown(): Promise<void> {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  await client.endAsync();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
