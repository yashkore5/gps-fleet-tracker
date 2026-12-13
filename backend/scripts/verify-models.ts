import "dotenv/config";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { Device } from "../src/models/Device";
import { DeviceAssignment } from "../src/models/DeviceAssignment";
import { GpsTelemetry } from "../src/models/GpsTelemetry";
import { LatestLocation } from "../src/models/LatestLocation";
import { User } from "../src/models/User";
import { Vehicle } from "../src/models/Vehicle";
import { processGpsReading } from "../src/services/telemetry.service";

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

async function run(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is required in backend/.env");
  }

  await mongoose.connect(uri);
  const results: TestResult[] = [];

  try {
    await Promise.all([
      Vehicle.syncIndexes(),
      Device.syncIndexes(),
      DeviceAssignment.syncIndexes(),
      GpsTelemetry.syncIndexes(),
      LatestLocation.syncIndexes(),
      User.syncIndexes(),
    ]);

    // Reset previous test records so the script can be re-run cleanly.
    const existingVehicle = await Vehicle.findOne({ vehicleNumber: "MH02AB1234" }).lean();
    if (existingVehicle) {
      await Promise.all([
        LatestLocation.deleteMany({ vehicleId: existingVehicle._id }),
        GpsTelemetry.deleteMany({ vehicleId: existingVehicle._id }),
        DeviceAssignment.deleteMany({ vehicleId: existingVehicle._id }),
        Vehicle.deleteOne({ _id: existingVehicle._id }),
      ]);
    }
    await Promise.all([
      GpsTelemetry.deleteMany({ deviceId: "GPS001" }),
      DeviceAssignment.deleteMany({ deviceId: "GPS001" }),
      Device.deleteOne({ deviceId: "GPS001" }),
    ]);

    const vehicle = await Vehicle.create({
      vehicleNumber: "MH02AB1234",
      vehicleName: "Test Truck 01",
      vehicleType: "Truck",
      status: "active",
    });

    await Device.create({
      deviceId: "GPS001",
      deviceName: "Tracker 001",
      vehicleId: vehicle._id,
      status: "offline",
      lastSeenAt: null,
    });

    await DeviceAssignment.create({
      deviceId: "GPS001",
      vehicleId: vehicle._id,
      assignedAt: new Date(),
      unassignedAt: null,
    });

    const now = Date.now();
    const newerTs = new Date(now - 5_000);
    const olderDelayedTs = new Date(now - 45_000);

    // 1. Normal reading (in knots, testing timestamp normalization & conversion)
    const normalRes = await processGpsReading({
      deviceId: "GPS001",
      latitude: 19.076,
      longitude: 72.8777,
      speed: 20,
      speedUnit: "knots",
      deviceTimestamp: newerTs.toISOString(),
    });
    assert.equal(normalRes.accepted, true);
    assert.equal(normalRes.duplicate, false);
    assert.equal(normalRes.latestUpdated, true);
    results.push({
      name: "1. Normal reading",
      passed: true,
      detail: `Inserted telemetry and updated latestLocations (latestUpdated=${normalRes.latestUpdated})`,
    });

    // 2. Duplicate QoS 1 reading (same deviceId + timestamp via `timestamp` field)
    const dupRes = await processGpsReading({
      deviceId: "GPS001",
      latitude: 19.076,
      longitude: 72.8777,
      speed: 20,
      speedUnit: "knots",
      timestamp: newerTs.toISOString(),
    });
    assert.equal(dupRes.accepted, false);
    assert.equal(dupRes.duplicate, true);
    assert.equal(dupRes.latestUpdated, false);
    results.push({
      name: "2. Duplicate QoS 1 reading",
      passed: true,
      detail: "Ignored duplicate gracefully without throwing",
    });

    // 3. Older delayed 2G reading
    const delayedRes = await processGpsReading({
      deviceId: "GPS001",
      latitude: 19.12,
      longitude: 72.91,
      speed: 55,
      deviceTimestamp: olderDelayedTs.toISOString(),
    });
    assert.equal(delayedRes.accepted, true);
    assert.equal(delayedRes.duplicate, false);
    assert.equal(delayedRes.latestUpdated, false);

    const latest = await LatestLocation.findOne({ vehicleId: vehicle._id }).lean();
    assert.ok(latest, "LatestLocation record must exist");
    assert.equal(latest.deviceTimestamp.getTime(), newerTs.getTime());
    assert.equal(latest.latitude, 19.076);
    assert.equal(latest.longitude, 72.8777);

    const telemetryCount = await GpsTelemetry.countDocuments({ vehicleId: vehicle._id });
    assert.equal(telemetryCount, 2);

    results.push({
      name: "3. Older delayed 2G reading",
      passed: true,
      detail: `Stored in gpsTelemetry (count=${telemetryCount}) without overwriting latestLocations`,
    });

    console.log("\n=== Model & Telemetry Verification Report ===");
    for (const r of results) {
      console.log(`[${r.passed ? "PASS" : "FAIL"}] ${r.name}: ${r.detail}`);
    }
    console.log("All checks passed.\n");
  } finally {
    await mongoose.connection.close();
  }
}

run().catch((err) => {
  console.error("\n[FAIL] Verification failed:", err);
  process.exit(1);
});
