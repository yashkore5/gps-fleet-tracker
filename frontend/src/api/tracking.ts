import axios from "axios";
import { io, type Socket } from "socket.io-client";
import type {
  DeviceSummary,
  LiveVehicle,
  LocationUpdatePayload,
} from "../types/tracking";

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:3000";

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 8000,
});

interface LiveTrackingResponse {
  vehicles: LiveVehicle[];
}

interface RenameDeviceResponse {
  device: DeviceSummary;
}

export async function fetchLiveFleet(): Promise<LiveVehicle[]> {
  const res = await api.get<LiveTrackingResponse>("/api/tracking/live");
  return res.data.vehicles;
}

export async function renameDevice(
  deviceId: string,
  deviceName: string,
): Promise<DeviceSummary> {
  const res = await api.patch<RenameDeviceResponse>(
    `/api/devices/${encodeURIComponent(deviceId)}`,
    { deviceName: deviceName.trim() },
  );
  return res.data.device;
}

export interface ServerToClientEvents {
  "location:update": (payload: LocationUpdatePayload) => void;
}

export type TrackingSocket = Socket<ServerToClientEvents>;

export function createTrackingSocket(): TrackingSocket {
  return io(API_BASE_URL, {
    transports: ["websocket", "polling"],
    withCredentials: true,
  });
}
