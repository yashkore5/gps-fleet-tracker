import "dotenv/config";
import mongoose from "mongoose";
import { Device } from "../src/models/Device";
import { DeviceAssignment } from "../src/models/DeviceAssignment";
import { Vehicle } from "../src/models/Vehicle";

function parseArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

function resolveFleetCount(): number {
  const raw = parseArgValue("--count") ?? process.env.FLEET_COUNT ?? "30";
  const count = Number.parseInt(raw, 10);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`Invalid fleet count "${raw}". Provide a positive integer.`);
  }
  return count;
}

async function run(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is required in backend/.env");
  }

  const count = resolveFleetCount();
  await mongoose.connect(uri);

  try {
    await Promise.all([
      Vehicle.syncIndexes(),
      Device.syncIndexes(),
      DeviceAssignment.syncIndexes(),
    ]);

    let vehiclesCreated = 0;
    let devicesCreated = 0;
    let assignmentsCreated = 0;

    for (let i = 1; i <= count; i += 1) {
      const padded = String(i).padStart(3, "0");
      const vehicleNumber = i === 1 ? "MH02AB1234" : `MH02AB${1233 + i}`;
      const deviceId = `GPS${padded}`;

      let vehicle = await Vehicle.findOne({ vehicleNumber });
      if (!vehicle) {
        vehicle = await Vehicle.create({
          vehicleNumber,
          vehicleName: i === 1 ? "Test Truck 01" : `Fleet Vehicle ${padded}`,
          vehicleType: "Truck",
          status: "active",
        });
        vehiclesCreated += 1;
      }

      let device = await Device.findOne({ deviceId });
      if (!device) {
        device = await Device.create({
          deviceId,
          deviceName: i === 1 ? "Tracker 001" : `Controller ${deviceId}`,
          vehicleId: vehicle._id,
          status: "offline",
          lastSeenAt: null,
        });
        devicesCreated += 1;
      } else if (!device.vehicleId) {
        device.vehicleId = vehicle._id;
        await device.save();
      }

      if (device.vehicleId) {
        const activeAssignment = await DeviceAssignment.findOne({
          deviceId: device.deviceId,
          unassignedAt: null,
        }).lean();

        if (!activeAssignment) {
          await DeviceAssignment.create({
            deviceId: device.deviceId,
            vehicleId: device.vehicleId,
            assignedAt: new Date(),
            unassignedAt: null,
          });
          assignmentsCreated += 1;
        }
      }
    }

    console.log(
      `Seeded fleet target=${count}: vehiclesCreated=${vehiclesCreated}, devicesCreated=${devicesCreated}, assignmentsCreated=${assignmentsCreated} (existing MH02AB1234/GPS001 preserved).`,
    );
  } finally {
    await mongoose.connection.close();
  }
}

run().catch((err) => {
  console.error("Failed to seed fleet:", err);
  process.exit(1);
});
