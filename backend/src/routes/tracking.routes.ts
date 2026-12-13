import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { Device, type DeviceStatus } from "../models/Device";
import { LatestLocation } from "../models/LatestLocation";
import { Vehicle } from "../models/Vehicle";
import { computeHeartbeatStatus } from "../services/telemetry.service";

const trackingRouter = Router();

interface LiveVehicleTracking {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  vehicleType: string;
  deviceId: string | null;
  deviceName: string | null;
  latitude: number | null;
  longitude: number | null;
  speed: number | null;
  deviceTimestamp: Date | null;
  receivedAt: Date | null;
  status: DeviceStatus;
}

trackingRouter.get(
  "/live",
  async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const [vehicles, devices, latestLocations] = await Promise.all([
        Vehicle.find()
          .select("vehicleNumber vehicleName vehicleType")
          .sort({ vehicleNumber: 1 })
          .lean(),
        Device.find({ vehicleId: { $ne: null } })
          .select("deviceId deviceName vehicleId lastSeenAt")
          .lean(),
        LatestLocation.find()
          .select(
            "vehicleId deviceId latitude longitude speed deviceTimestamp receivedAt",
          )
          .lean(),
      ]);

      const deviceByVehicleId = new Map<string, (typeof devices)[number]>();
      for (const device of devices) {
        if (device.vehicleId) {
          deviceByVehicleId.set(device.vehicleId.toString(), device);
        }
      }

      const latestByVehicleId = new Map(
        latestLocations.map((loc) => [loc.vehicleId.toString(), loc]),
      );

      const liveVehicles: LiveVehicleTracking[] = vehicles.map((vehicle) => {
        const vehicleId = vehicle._id.toString();
        const device = deviceByVehicleId.get(vehicleId);
        const latest = latestByVehicleId.get(vehicleId);

        return {
          vehicleId,
          vehicleNumber: vehicle.vehicleNumber,
          vehicleName: vehicle.vehicleName,
          vehicleType: vehicle.vehicleType,
          deviceId: device?.deviceId ?? latest?.deviceId ?? null,
          deviceName: device?.deviceName ?? null,
          latitude: latest?.latitude ?? null,
          longitude: latest?.longitude ?? null,
          speed: latest?.speed ?? null,
          deviceTimestamp: latest?.deviceTimestamp ?? null,
          receivedAt: latest?.receivedAt ?? null,
          status: computeHeartbeatStatus(device?.lastSeenAt ?? null),
        };
      });

      res.status(200).json({ vehicles: liveVehicles });
    } catch (err) {
      next(err);
    }
  },
);

export default trackingRouter;
