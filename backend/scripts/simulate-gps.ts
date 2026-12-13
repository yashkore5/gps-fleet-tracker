import "dotenv/config";
import mqtt, { type IClientOptions } from "mqtt";

type SimMode = "normal" | "duplicate" | "delayed" | "offline" | "mixed";
type LatLng = [number, number];

interface RoadCorridor {
  name: string;
  fallback: LatLng[];
}

interface RouteLoop {
  points: LatLng[];
  cumDistMeters: number[];
  totalMeters: number;
}

interface DeviceSimState {
  deviceId: string;
  route: RouteLoop;
  distanceMeters: number;
  latitude: number;
  longitude: number;
  heading: number;
  speed: number;
  lastPayload?: Record<string, unknown>;
}

const EARTH_RADIUS_M = 6_371_000;

// Real-world Maharashtra road corridors (Mumbai, Navi Mumbai, Thane, Pune, Satara, Kolhapur, Nashik).
const MAHARASHTRA_CORRIDORS: RoadCorridor[] = [
  {
    name: "Mumbai Marine Drive - Bandra Sea Link",
    fallback: [
      [18.9432, 72.8235],
      [18.9725, 72.8132],
      [19.0022, 72.8154],
      [19.0298, 72.8178],
      [19.0485, 72.8195],
    ],
  },
  {
    name: "Mumbai Eastern Express Highway (Sion - Mulund)",
    fallback: [
      [19.0434, 72.8639],
      [19.0760, 72.8915],
      [19.1082, 72.9222],
      [19.1415, 72.9398],
      [19.1726, 72.9565],
    ],
  },
  {
    name: "Mumbai Western Express Highway (Bandra - Borivali)",
    fallback: [
      [19.0596, 72.8407],
      [19.1075, 72.8520],
      [19.1520, 72.8554],
      [19.1930, 72.8615],
      [19.2307, 72.8567],
    ],
  },
  {
    name: "Navi Mumbai Palm Beach Road (Vashi - Belapur)",
    fallback: [
      [19.0645, 72.9986],
      [19.0468, 73.0052],
      [19.0272, 73.0124],
      [19.0138, 73.0258],
      [19.0180, 73.0397],
    ],
  },
  {
    name: "Thane Ghodbunder Road (Majiwada - Mira Bhayandar)",
    fallback: [
      [19.2116, 72.9781],
      [19.2435, 72.9732],
      [19.2775, 72.9510],
      [19.2882, 72.9055],
      [19.2869, 72.8691],
    ],
  },
  {
    name: "Sion-Panvel Expressway (Vashi - Panvel)",
    fallback: [
      [19.0640, 73.0005],
      [19.0402, 73.0250],
      [19.0245, 73.0585],
      [19.0095, 73.0910],
      [18.9894, 73.1175],
    ],
  },
  {
    name: "Mumbai-Pune Expressway (Kalamboli - Lonavala)",
    fallback: [
      [19.0321, 73.1029],
      [18.9405, 73.1842],
      [18.8550, 73.2680],
      [18.7820, 73.3490],
      [18.7557, 73.4091],
    ],
  },
  {
    name: "Mumbai-Pune Expressway (Lonavala - Wakad)",
    fallback: [
      [18.7557, 73.4091],
      [18.7320, 73.5320],
      [18.6975, 73.6580],
      [18.6420, 73.7320],
      [18.5987, 73.7604],
    ],
  },
  {
    name: "Pune City Arterial (Shivajinagar - Hadapsar)",
    fallback: [
      [18.5308, 73.8475],
      [18.5245, 73.8732],
      [18.5180, 73.8960],
      [18.5122, 73.9130],
      [18.5089, 73.9260],
    ],
  },
  {
    name: "Pune Bypass NH48 (Katraj - Hinjewadi)",
    fallback: [
      [18.4451, 73.8589],
      [18.4680, 73.8020],
      [18.5120, 73.7760],
      [18.5580, 73.7650],
      [18.5913, 73.7389],
    ],
  },
  {
    name: "Pune - Satara NH48 (Khed Shivapur - Satara)",
    fallback: [
      [18.3347, 73.8470],
      [18.1480, 73.9310],
      [17.9820, 73.9820],
      [17.8120, 74.0060],
      [17.6805, 74.0183],
    ],
  },
  {
    name: "Satara - Karad NH48",
    fallback: [
      [17.6805, 74.0183],
      [17.5620, 74.0620],
      [17.4480, 74.1150],
      [17.3610, 74.1520],
      [17.2865, 74.1814],
    ],
  },
  {
    name: "Karad - Kolhapur NH48",
    fallback: [
      [17.2865, 74.1814],
      [17.1320, 74.2280],
      [16.9680, 74.2590],
      [16.8240, 74.2740],
      [16.7050, 74.2433],
    ],
  },
  {
    name: "Kolhapur City Arterial (Shiroli - Rankala)",
    fallback: [
      [16.7333, 74.2810],
      [16.7180, 74.2620],
      [16.7060, 74.2430],
      [16.6970, 74.2260],
      [16.6908, 74.2102],
    ],
  },
  {
    name: "Thane - Nashik NH160 (Bhiwandi - Igatpuri)",
    fallback: [
      [19.3002, 73.0588],
      [19.4120, 73.1950],
      [19.5180, 73.3260],
      [19.6120, 73.4480],
      [19.6967, 73.5624],
    ],
  },
];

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

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function computeBearingDeg(a: LatLng, b: LatLng): number {
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const dLng = toRad(b[1] - a[1]);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return Math.round((deg + 360) % 360);
}

/** Build a closed ping-pong loop so vehicles return smoothly along the same road. */
function buildRouteLoop(basePoints: LatLng[], reverseStart: boolean): RouteLoop {
  const ordered = reverseStart ? [...basePoints].reverse() : [...basePoints];
  const points =
    ordered.length >= 2
      ? [...ordered, ...ordered.slice(0, -1).reverse()]
      : ordered;

  const cumDistMeters: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += haversineMeters(points[i - 1], points[i]);
    cumDistMeters.push(total);
  }

  return {
    points,
    cumDistMeters,
    totalMeters: Math.max(total, 1),
  };
}

function sampleRoute(
  route: RouteLoop,
  distanceMeters: number,
): { latitude: number; longitude: number; heading: number } {
  const wrapped =
    ((distanceMeters % route.totalMeters) + route.totalMeters) %
    route.totalMeters;

  const { points, cumDistMeters } = route;
  for (let i = 1; i < points.length; i += 1) {
    if (wrapped <= cumDistMeters[i] || i === points.length - 1) {
      const segStart = cumDistMeters[i - 1];
      const segLen = Math.max(cumDistMeters[i] - segStart, 1e-6);
      const t = Math.min(1, Math.max(0, (wrapped - segStart) / segLen));
      const a = points[i - 1];
      const b = points[i];
      return {
        latitude: Number((a[0] + (b[0] - a[0]) * t).toFixed(6)),
        longitude: Number((a[1] + (b[1] - a[1]) * t).toFixed(6)),
        heading: computeBearingDeg(a, b),
      };
    }
  }

  return {
    latitude: Number(points[0][0].toFixed(6)),
    longitude: Number(points[0][1].toFixed(6)),
    heading: 0,
  };
}

interface OsrmRouteResponse {
  code?: string;
  routes?: Array<{
    geometry?: {
      coordinates?: unknown;
    };
  }>;
}

async function fetchOsrmPolyline(corridor: RoadCorridor): Promise<LatLng[]> {
  const start = corridor.fallback[0];
  const end = corridor.fallback[corridor.fallback.length - 1];
  const url = `https://router.project-osrm.org/route/v1/driving/${start[1]},${start[0]};${end[1]},${end[0]}?overview=full&geometries=geojson`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as OsrmRouteResponse;
    const rawCoords = data.routes?.[0]?.geometry?.coordinates;
    if (data.code !== "Ok" || !Array.isArray(rawCoords) || rawCoords.length < 2) {
      throw new Error("Empty OSRM route geometry");
    }

    const parsed: LatLng[] = [];
    for (const pair of rawCoords) {
      if (
        Array.isArray(pair) &&
        pair.length >= 2 &&
        typeof pair[0] === "number" &&
        typeof pair[1] === "number" &&
        Number.isFinite(pair[0]) &&
        Number.isFinite(pair[1])
      ) {
        parsed.push([pair[1], pair[0]]);
      }
    }
    if (parsed.length < 2) {
      throw new Error("Invalid OSRM coordinate pairs");
    }
    return parsed;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`OSRM fallback for "${corridor.name}": ${msg}`);
    return corridor.fallback;
  }
}

async function loadCorridorPolylines(neededCount: number): Promise<LatLng[][]> {
  const uniqueCount = Math.min(neededCount, MAHARASHTRA_CORRIDORS.length);
  return Promise.all(
    MAHARASHTRA_CORRIDORS.slice(0, uniqueCount).map((corridor) =>
      fetchOsrmPolyline(corridor),
    ),
  );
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
  parseArgValue("--offline-count") ??
    (mode === "offline" || mode === "mixed" ? "3" : "0"),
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
  options.rejectUnauthorized =
    process.env.MQTT_TLS_REJECT_UNAUTHORIZED !== "false";
}

async function main(): Promise<void> {
  console.log("Fetching OSRM road geometry for Maharashtra corridors...");
  const basePolylines = await loadCorridorPolylines(count);

  const devices: DeviceSimState[] = Array.from({ length: count }, (_, idx) => {
    const corridorIdx = idx % basePolylines.length;
    const reverseStart = Math.floor(idx / basePolylines.length) % 2 === 1;
    const route = buildRouteLoop(basePolylines[corridorIdx], reverseStart);
    const speed = 35 + (idx % 6) * 8; // 35..75 km/h realistic highway/arterial speed
    const startOffsetFraction = ((idx * 0.19) % 0.85);
    const distanceMeters = route.totalMeters * startOffsetFraction;
    const initial = sampleRoute(route, distanceMeters);

    return {
      deviceId: `GPS${String(idx + 1).padStart(3, "0")}`,
      route,
      distanceMeters,
      latitude: initial.latitude,
      longitude: initial.longitude,
      heading: initial.heading,
      speed,
    };
  });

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

      const stepMeters = (dev.speed / 3.6) * (intervalMs / 1000);
      dev.distanceMeters =
        (dev.distanceMeters + stepMeters) % dev.route.totalMeters;
      const sample = sampleRoute(dev.route, dev.distanceMeters);
      dev.latitude = sample.latitude;
      dev.longitude = sample.longitude;
      dev.heading = sample.heading;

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
}

void main();
