import type { DeviceStatus } from "../models/Device";

const ONLINE_THRESHOLD_MS = 30_000;
const DELAYED_THRESHOLD_MS = 60_000;

export function computeHeartbeatStatus(
  lastSeenAt: Date | null,
  now: Date = new Date(),
): DeviceStatus {
  if (!lastSeenAt) {
    return "offline";
  }
  const elapsedMs = now.getTime() - lastSeenAt.getTime();
  if (elapsedMs < ONLINE_THRESHOLD_MS) {
    return "online";
  }
  if (elapsedMs <= DELAYED_THRESHOLD_MS) {
    return "delayed";
  }
  return "offline";
}
