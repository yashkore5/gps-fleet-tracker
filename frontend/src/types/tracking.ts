export type VehicleStatus = "online" | "delayed" | "offline";

export interface LiveVehicle {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  vehicleType: string;
  deviceId: string | null;
  deviceName: string | null;
  latitude: number | null;
  longitude: number | null;
  speed: number | null;
  deviceTimestamp: string | null;
  receivedAt: string | null;
  status: VehicleStatus;
}

export interface LocationUpdatePayload {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  deviceId: string;
  deviceName: string;
  latitude: number;
  longitude: number;
  speed: number;
  deviceTimestamp: string;
  receivedAt: string;
  status: VehicleStatus;
}

export interface DeviceSummary {
  deviceId: string;
  deviceName: string;
  status: VehicleStatus;
  lastSeenAt: string | null;
  vehicleId: string | null;
}
