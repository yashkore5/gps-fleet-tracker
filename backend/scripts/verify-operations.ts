import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import app from "../src/app";
import { calculateMileageKmpl } from "../src/routes/fuel.routes";
import { computeMaintenanceReminderStatus } from "../src/routes/maintenance.routes";
import { detectZoneTransition } from "../src/services/geofence.service";
import { buildFleetDailyReport } from "../src/services/history.service";

function ts(iso: string): Date {
  return new Date(iso);
}

function verifyFleetDailyReportBuilder(): void {
  const baseMs = ts("2026-12-13T04:00:00Z").getTime();
  const result = buildFleetDailyReport("2026-12-13", [
    {
      vehicleId: "507f1f77bcf86cd799439011",
      vehicleNumber: "MH12AB1001",
      vehicleName: "Truck Alpha",
      deviceId: "dev-01",
      deviceName: "Controller 1",
      status: "offline",
      telemetryRecords: [
        {
          location: { coordinates: [72.8, 19.0] },
          speed: 36,
          deviceTimestamp: new Date(baseMs),
        },
        {
          location: { coordinates: [72.8, 19.01] },
          speed: 36,
          deviceTimestamp: new Date(baseMs + 100_000),
        },
        {
          location: { coordinates: [72.8, 19.01] },
          speed: 0,
          deviceTimestamp: new Date(baseMs + 250_000),
        },
      ],
    },
    {
      vehicleId: "507f1f77bcf86cd799439012",
      vehicleNumber: "MH12AB1002",
      vehicleName: "Truck Idle",
      deviceId: null,
      deviceName: null,
      status: "offline",
      telemetryRecords: [],
    },
  ]);

  assert.equal(result.date, "2026-12-13");
  assert.equal(result.timezone, "Asia/Kolkata");
  assert.equal(result.fleetSummary.totalVehicles, 2);
  assert.equal(result.fleetSummary.vehiclesWithActivity, 1);
  assert.equal(result.fleetSummary.totalTrips, 1);
  assert.equal(result.fleetSummary.totalStops, 1);
  assert.ok(
    result.fleetSummary.totalDistanceKm > 1.1 &&
      result.fleetSummary.totalDistanceKm < 1.13,
  );
  assert.equal("points" in result.vehicles[0], false);
  assert.equal(result.vehicles[0].summary.returnedPoints, 0);
  assert.equal(result.vehicles[1].trips.length, 0);
}

function verifyGeofenceTransitions(): void {
  assert.equal(detectZoneTransition(false, true), "zone_enter");
  assert.equal(detectZoneTransition(true, false), "zone_exit");
  assert.equal(detectZoneTransition(true, true), null);
  assert.equal(detectZoneTransition(false, false), null);
}

function verifyFuelMileageAndMaintenanceReminders(): void {
  assert.equal(
    calculateMileageKmpl({
      liters: 40,
      odometerKm: 12400,
      previousOdometerKm: 12000,
      gpsDistanceKm: 200,
    }),
    10,
  );
  assert.equal(
    calculateMileageKmpl({
      liters: 25,
      odometerKm: 12000,
      previousOdometerKm: 12000,
      gpsDistanceKm: 300,
    }),
    12,
  );
  assert.equal(
    calculateMileageKmpl({
      liters: 25,
      odometerKm: 12000,
      previousOdometerKm: null,
      gpsDistanceKm: null,
    }),
    null,
  );

  const now = ts("2026-12-13T10:00:00Z");
  assert.equal(
    computeMaintenanceReminderStatus(
      { nextDueDate: ts("2026-12-12T10:00:00Z"), nextDueOdometerKm: null },
      10000,
      now,
    ),
    "overdue",
  );
  assert.equal(
    computeMaintenanceReminderStatus(
      { nextDueDate: ts("2026-12-18T10:00:00Z"), nextDueOdometerKm: null },
      10000,
      now,
    ),
    "due_soon",
  );
  assert.equal(
    computeMaintenanceReminderStatus(
      { nextDueDate: ts("2027-01-15T10:00:00Z"), nextDueOdometerKm: 10400 },
      10000,
      now,
    ),
    "due_soon",
  );
  assert.equal(
    computeMaintenanceReminderStatus(
      { nextDueDate: ts("2027-01-15T10:00:00Z"), nextDueOdometerKm: 15000 },
      10000,
      now,
    ),
    "ok",
  );
}

async function verifyHttpValidation(): Promise<void> {
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}/api`;

    const badReports = await fetch(`${base}/reports/daily?date=2026-02-30`);
    assert.equal(badReports.status, 400);

    const badFence = await fetch(`${base}/geofences`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Invalid",
        latitude: 0,
        longitude: 0,
        radiusMeters: 20,
      }),
    });
    assert.equal(badFence.status, 400);

    const badAlert = await fetch(`${base}/alerts/not-an-id/read`, {
      method: "PATCH",
    });
    assert.equal(badAlert.status, 400);

    const badTrip = await fetch(`${base}/trips`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vehicleId: "bad-id" }),
    });
    assert.equal(badTrip.status, 400);

    const badFuel = await fetch(`${base}/fuel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vehicleId: "507f1f77bcf86cd799439011",
        date: "2026-12-13",
        liters: -5,
        costPerLiter: 95,
      }),
    });
    assert.equal(badFuel.status, 400);

    const badMaint = await fetch(`${base}/maintenance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vehicleId: "507f1f77bcf86cd799439011",
        serviceType: "Unknown",
      }),
    });
    assert.equal(badMaint.status, 400);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

async function run(): Promise<void> {
  verifyFleetDailyReportBuilder();
  verifyGeofenceTransitions();
  verifyFuelMileageAndMaintenanceReminders();
  await verifyHttpValidation();
  console.log("[PASS] Fleet operations unit & HTTP validation checks passed.");
}

run().catch((err) => {
  console.error("[FAIL] Fleet operations verification failed:", err);
  process.exit(1);
});
