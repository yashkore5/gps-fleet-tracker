import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import ExcelJS from "exceljs";
import app from "../src/app";
import { Device } from "../src/models/Device";
import { FuelLog } from "../src/models/FuelLog";
import { Geofence } from "../src/models/Geofence";
import { GpsTelemetry } from "../src/models/GpsTelemetry";
import { LatestLocation } from "../src/models/LatestLocation";
import { MaintenanceLog } from "../src/models/MaintenanceLog";
import { Vehicle } from "../src/models/Vehicle";
import type { MultiPeriodAnalyticsResult } from "../src/services/history.service";
import { generateFleetReportExport } from "../src/services/reportExport.service";

function buildSampleDailyReport(): MultiPeriodAnalyticsResult {
  return {
    mode: "daily",
    fromDate: "2026-12-17",
    toDate: "2026-12-17",
    timezone: "Asia/Kolkata",
    fleetSummary: {
      totalVehicles: 2,
      vehiclesWithActivity: 1,
      totalDistanceKm: 120.5,
      totalTrips: 1,
      totalStops: 1,
      totalMovingDurationSec: 7200,
      totalStoppedDurationSec: 600,
      totalFuelLiters: 20,
      totalFuelCost: 1900,
      avgKmPerLiter: 6.03,
      totalMaintenanceCost: 500,
      totalMaintenanceCount: 1,
      totalCost: 2400,
      costPerKm: 19.92,
    },
    vehicles: [
      {
        vehicleId: "507f1f77bcf86cd799439011",
        vehicleNumber: "MH02AB1234",
        vehicleName: "Test Truck 01",
        deviceId: "DEV-001",
        deviceName: "Tracker 001",
        status: "online",
        totals: {
          distanceKm: 120.5,
          activeDays: 1,
          trips: 1,
          stops: 1,
          movingDurationSec: 7200,
          stoppedDurationSec: 600,
          avgMovingSpeedKmh: 60.25,
          maxSpeedKmh: 78,
          fuelLiters: 20,
          fuelCost: 1900,
          avgKmPerLiter: 6.03,
          maintenanceCost: 500,
          maintenanceCount: 1,
          totalCost: 2400,
          costPerKm: 19.92,
        },
        trips: [
          {
            tripNumber: 1,
            startTime: new Date("2026-12-17T03:30:00Z"), // 09:00 AM IST
            endTime: new Date("2026-12-17T05:30:00Z"), // 11:00 AM IST
            startLocation: { latitude: 19.076, longitude: 72.8777 },
            endLocation: { latitude: 19.9975, longitude: 73.7898 },
            distanceKm: 120.5,
            avgSpeedKmh: 60.25,
            maxSpeedKmh: 78,
            movingDurationSec: 7200,
            stoppedDurationSec: 600,
            stops: [],
          },
        ],
        stops: [
          {
            latitude: 19.5,
            longitude: 73.2,
            startTime: new Date("2026-12-17T04:15:00Z"),
            endTime: new Date("2026-12-17T04:25:00Z"),
            durationSec: 600,
            zoneName: "Highway Depot",
          },
        ],
      },
      {
        vehicleId: "507f1f77bcf86cd799439012",
        vehicleNumber: "MH02CD5678",
        vehicleName: "Spare Van 02",
        deviceId: null,
        deviceName: null,
        status: "offline",
        totals: {
          distanceKm: 0,
          activeDays: 0,
          trips: 0,
          stops: 0,
          movingDurationSec: 0,
          stoppedDurationSec: 0,
          avgMovingSpeedKmh: 0,
          maxSpeedKmh: 0,
          fuelLiters: 0,
          fuelCost: 0,
          avgKmPerLiter: null,
          maintenanceCost: 0,
          maintenanceCount: 0,
          totalCost: 0,
          costPerKm: null,
        },
        trips: [],
        stops: [],
      },
    ],
  };
}

function buildSampleMonthlyReport(): MultiPeriodAnalyticsResult {
  return {
    mode: "monthly",
    fromDate: "2026-01-01",
    toDate: "2026-03-31",
    timezone: "Asia/Kolkata",
    fleetSummary: {
      totalVehicles: 1,
      vehiclesWithActivity: 1,
      totalDistanceKm: 450,
      totalTrips: 6,
      totalStops: 4,
      totalMovingDurationSec: 28800,
      totalStoppedDurationSec: 1800,
      totalFuelLiters: 75,
      totalFuelCost: 7125,
      avgKmPerLiter: 6,
      totalMaintenanceCost: 1200,
      totalMaintenanceCount: 1,
      totalCost: 8325,
      costPerKm: 18.5,
    },
    vehicles: [
      {
        vehicleId: "507f1f77bcf86cd799439011",
        vehicleNumber: "MH02AB1234",
        vehicleName: "Test Truck 01",
        deviceId: "DEV-001",
        deviceName: "Tracker 001",
        status: "online",
        totals: {
          distanceKm: 450,
          activeDays: 5,
          trips: 6,
          stops: 4,
          movingDurationSec: 28800,
          stoppedDurationSec: 1800,
          avgMovingSpeedKmh: 56.25,
          maxSpeedKmh: 80,
          fuelLiters: 75,
          fuelCost: 7125,
          avgKmPerLiter: 6,
          maintenanceCost: 1200,
          maintenanceCount: 1,
          totalCost: 8325,
          costPerKm: 18.5,
        },
        monthlyRows: [
          {
            month: "2026-01",
            distanceKm: 450,
            activeDays: 5,
            trips: 6,
            stops: 4,
            movingDurationSec: 28800,
            stoppedDurationSec: 1800,
            avgMovingSpeedKmh: 56.25,
            maxSpeedKmh: 80,
            fuelLiters: 75,
            fuelCost: 7125,
            avgKmPerLiter: 6,
            maintenanceCost: 1200,
            maintenanceCount: 1,
          },
          {
            month: "2026-02",
            distanceKm: 0,
            activeDays: 0,
            trips: 0,
            stops: 0,
            movingDurationSec: 0,
            stoppedDurationSec: 0,
            avgMovingSpeedKmh: 0,
            maxSpeedKmh: 0,
            fuelLiters: 0,
            fuelCost: 0,
            avgKmPerLiter: null,
            maintenanceCost: 0,
            maintenanceCount: 0,
          },
          {
            month: "2026-03",
            distanceKm: 0,
            activeDays: 0,
            trips: 0,
            stops: 0,
            movingDurationSec: 0,
            stoppedDurationSec: 0,
            avgMovingSpeedKmh: 0,
            maxSpeedKmh: 0,
            fuelLiters: 0,
            fuelCost: 0,
            avgKmPerLiter: null,
            maintenanceCost: 0,
            maintenanceCount: 0,
          },
        ],
      },
    ],
  };
}

function buildSampleRangeReport(): MultiPeriodAnalyticsResult {
  return {
    mode: "range",
    fromDate: "2026-12-16",
    toDate: "2026-12-17",
    timezone: "Asia/Kolkata",
    fleetSummary: {
      totalVehicles: 2,
      vehiclesWithActivity: 2,
      totalDistanceKm: 185.25,
      totalTrips: 3,
      totalStops: 2,
      totalMovingDurationSec: 10800,
      totalStoppedDurationSec: 900,
      totalFuelLiters: 30,
      totalFuelCost: 2850,
      avgKmPerLiter: 6.18,
      totalMaintenanceCost: 500,
      totalMaintenanceCount: 1,
      totalCost: 3350,
      costPerKm: 18.08,
    },
    vehicles: [
      {
        vehicleId: "507f1f77bcf86cd799439011",
        vehicleNumber: "MH02AB1234",
        vehicleName: "Test Truck 01",
        deviceId: "DEV-001",
        deviceName: "Tracker 001",
        status: "online",
        totals: {
          distanceKm: 120.5,
          activeDays: 1,
          trips: 2,
          stops: 1,
          movingDurationSec: 7200,
          stoppedDurationSec: 600,
          avgMovingSpeedKmh: 60.25,
          maxSpeedKmh: 78,
          fuelLiters: 20,
          fuelCost: 1900,
          avgKmPerLiter: 6.03,
          maintenanceCost: 500,
          maintenanceCount: 1,
          totalCost: 2400,
          costPerKm: 19.92,
        },
        dailyRows: [
          {
            date: "2026-12-16",
            distanceKm: 0,
            trips: 0,
            stops: 0,
            movingDurationSec: 0,
            stoppedDurationSec: 0,
            avgMovingSpeedKmh: 0,
            maxSpeedKmh: 0,
            fuelLiters: 0,
            fuelCost: 0,
            maintenanceCost: 0,
            maintenanceCount: 0,
          },
          {
            date: "2026-12-17",
            distanceKm: 120.5,
            trips: 2,
            stops: 1,
            movingDurationSec: 7200,
            stoppedDurationSec: 600,
            avgMovingSpeedKmh: 60.25,
            maxSpeedKmh: 78,
            fuelLiters: 20,
            fuelCost: 1900,
            maintenanceCost: 500,
            maintenanceCount: 1,
          },
        ],
      },
      {
        vehicleId: "507f1f77bcf86cd799439012",
        vehicleNumber: "MH02CD5678",
        vehicleName: "Spare Van 02",
        deviceId: "DEV-002",
        deviceName: "Tracker 002",
        status: "online",
        totals: {
          distanceKm: 64.75,
          activeDays: 1,
          trips: 1,
          stops: 1,
          movingDurationSec: 3600,
          stoppedDurationSec: 300,
          avgMovingSpeedKmh: 64.75,
          maxSpeedKmh: 72,
          fuelLiters: 10,
          fuelCost: 950,
          avgKmPerLiter: 6.48,
          maintenanceCost: 0,
          maintenanceCount: 0,
          totalCost: 950,
          costPerKm: 14.67,
        },
        dailyRows: [
          {
            date: "2026-12-16",
            distanceKm: 64.75,
            trips: 1,
            stops: 1,
            movingDurationSec: 3600,
            stoppedDurationSec: 300,
            avgMovingSpeedKmh: 64.75,
            maxSpeedKmh: 72,
            fuelLiters: 10,
            fuelCost: 950,
            maintenanceCost: 0,
            maintenanceCount: 0,
          },
          {
            date: "2026-12-17",
            distanceKm: 0,
            trips: 0,
            stops: 0,
            movingDurationSec: 0,
            stoppedDurationSec: 0,
            avgMovingSpeedKmh: 0,
            maxSpeedKmh: 0,
            fuelLiters: 0,
            fuelCost: 0,
            maintenanceCost: 0,
            maintenanceCount: 0,
          },
        ],
      },
    ],
  };
}

function assertVehicleBreakdownIdentity(
  ws: ExcelJS.Worksheet,
  report: MultiPeriodAnalyticsResult,
): void {
  const byNumber = new Map(
    report.vehicles.map((v) => [v.vehicleNumber, v.vehicleName]),
  );

  assert.equal(ws.getRow(1).getCell(1).value, "Vehicle #");
  assert.equal(ws.getRow(1).getCell(2).value, "Vehicle Name");
  assert.equal(ws.getRow(1).getCell(3).value, "Period (IST)");
  assert.equal(ws.getRow(1).getCell(4).value, "Distance (km)");
  assert.equal(ws.views[0]?.state, "frozen");
  assert.equal(ws.views[0]?.xSplit, 2);
  assert.equal(ws.views[0]?.ySplit, 1);

  let subtotalCount = 0;
  let grandTotalSeen = false;

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const colA = String(row.getCell(1).value ?? "").trim();
    const colB = String(row.getCell(2).value ?? "").trim();
    const colC = String(row.getCell(3).value ?? "").trim();

    assert.notEqual(colC, "Vehicle Subtotal");
    assert.notEqual(colA, "Vehicle Subtotal");

    if (!colA) continue;
    // Merged vehicle banner row spans Col 1..17
    if (row.getCell(1).isMerged) continue;

    if (colA === "FLEET GRAND TOTAL") {
      grandTotalSeen = true;
      assert.ok(colB.includes(`${report.fleetSummary.totalVehicles} Vehicles`));
      continue;
    }

    if (colA.startsWith("Subtotal — ")) {
      subtotalCount += 1;
      const vNum = colA.replace("Subtotal — ", "");
      assert.equal(colB, byNumber.get(vNum));
      continue;
    }

    assert.ok(
      byNumber.has(colA),
      `Expected Vehicle # in Col A on row ${r}, got "${colA}"`,
    );
    assert.equal(
      colB,
      byNumber.get(colA),
      `Expected Vehicle Name in Col B on row ${r}`,
    );
  }

  assert.equal(subtotalCount, report.vehicles.length);
  assert.ok(grandTotalSeen, "Expected FLEET GRAND TOTAL row in Vehicle Breakdown");
}

async function verifyExcelDailyAndPerVehicleSheets(): Promise<void> {
  const daily = buildSampleDailyReport();
  const res = await generateFleetReportExport(daily, {
    format: "xlsx",
    timeFormat: "12h",
    hideEmptyPeriods: true,
    perVehicleSheets: true,
    generatedAt: new Date("2026-12-17T15:00:00Z"),
  });

  assert.ok(res.buffer.length > 0);
  assert.equal(res.filename, "fleet-daily-report-2026-12-17.xlsx");

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(res.buffer as unknown as ArrayBuffer);

  const sheetNames = wb.worksheets.map((w) => w.name);
  assert.deepEqual(sheetNames, [
    "Executive Summary",
    "Vehicle Breakdown",
    "Trips & Stops",
    "MH02AB1234",
    "MH02CD5678",
  ]);

  const execSheet = wb.getWorksheet("Executive Summary")!;
  const execText = execSheet.getSheetValues().flat().join(" ");
  assert.ok(execText.includes("17 Dec 2026"));
  assert.ok(execText.includes("1900") || execText.includes("2400"));
  assert.ok(execText.includes("Share of Fleet (%)"));
  assert.ok(execText.includes("FLEET TOTAL (2 Vehicles)"));
  assert.equal(execSheet.views[0]?.xSplit, 2);

  const bdSheet = wb.getWorksheet("Vehicle Breakdown")!;
  assertVehicleBreakdownIdentity(bdSheet, daily);

  const tsSheet = wb.getWorksheet("Trips & Stops")!;
  assert.equal(tsSheet.views[0]?.state, "frozen");
  assert.equal(tsSheet.views[0]?.xSplit, 2);
  assert.equal(tsSheet.views[0]?.ySplit, 1);

  const tsValues = tsSheet.getSheetValues().flat().join(" ");
  assert.ok(tsValues.includes("Trips — MH02AB1234 (Test Truck 01)"));
  assert.ok(tsValues.includes("Stops — MH02AB1234 (Test Truck 01)"));
  assert.ok(tsValues.includes("Highway Depot"));
  assert.ok(tsValues.includes("Trip #1"));
  assert.ok(tsValues.includes("09:00:00 AM"));

  const byNumber = new Map(
    daily.vehicles.map((v) => [v.vehicleNumber, v.vehicleName]),
  );
  let tripRowsChecked = 0;
  let stopRowsChecked = 0;
  for (let r = 2; r <= tsSheet.rowCount; r++) {
    const row = tsSheet.getRow(r);
    const colA = String(row.getCell(1).value ?? "").trim();
    const colB = String(row.getCell(2).value ?? "").trim();
    const colC = String(row.getCell(3).value ?? "").trim();
    if (!colA || row.getCell(1).isMerged || colA === "Vehicle #") continue;
    assert.ok(
      byNumber.has(colA),
      `Trips & Stops row ${r} missing Vehicle # in Col A: "${colA}"`,
    );
    assert.equal(colB, byNumber.get(colA));
    if (colC.startsWith("Trip #")) tripRowsChecked += 1;
    if (/^P\d+$/.test(colC)) stopRowsChecked += 1;
  }
  assert.equal(tripRowsChecked, 1);
  assert.equal(stopRowsChecked, 1);
}

async function verifyExcelDistanceComparison(): Promise<void> {
  const range = buildSampleRangeReport();
  const rangeRes = await generateFleetReportExport(range, {
    format: "xlsx",
    timeFormat: "12h",
    hideEmptyPeriods: true,
    generatedAt: new Date("2026-12-17T15:00:00Z"),
  });
  const rangeWb = new ExcelJS.Workbook();
  await rangeWb.xlsx.load(rangeRes.buffer as unknown as ArrayBuffer);
  assert.deepEqual(
    rangeWb.worksheets.map((w) => w.name),
    ["Executive Summary", "Vehicle Breakdown", "Distance Comparison"],
  );
  assertVehicleBreakdownIdentity(
    rangeWb.getWorksheet("Vehicle Breakdown")!,
    range,
  );

  const rangeDc = rangeWb.getWorksheet("Distance Comparison")!;
  assert.equal(rangeDc.views[0]?.state, "frozen");
  assert.equal(rangeDc.views[0]?.xSplit, 1);
  assert.equal(rangeDc.views[0]?.ySplit, 1);
  assert.equal(rangeDc.getRow(1).getCell(1).value, "Period (IST)");
  assert.equal(
    rangeDc.getRow(1).getCell(2).value,
    "Test Truck 01 (MH02AB1234) — km",
  );
  assert.equal(
    rangeDc.getRow(1).getCell(3).value,
    "Spare Van 02 (MH02CD5678) — km",
  );
  assert.equal(rangeDc.getRow(1).getCell(4).value, "Fleet Total (km)");
  const rangeLastRow = rangeDc.getRow(rangeDc.rowCount);
  assert.equal(rangeLastRow.getCell(1).value, "TOTAL DISTANCE (km)");
  assert.equal(rangeLastRow.getCell(2).value, 120.5);
  assert.equal(rangeLastRow.getCell(3).value, 64.75);
  assert.equal(rangeLastRow.getCell(4).value, 185.25);

  const monthly = buildSampleMonthlyReport();
  const monthlyRes = await generateFleetReportExport(monthly, {
    format: "xlsx",
    timeFormat: "24h",
    hideEmptyPeriods: true,
    generatedAt: new Date("2026-12-17T15:00:00Z"),
  });
  const monthlyWb = new ExcelJS.Workbook();
  await monthlyWb.xlsx.load(monthlyRes.buffer as unknown as ArrayBuffer);
  assert.deepEqual(
    monthlyWb.worksheets.map((w) => w.name),
    ["Executive Summary", "Vehicle Breakdown", "Distance Comparison"],
  );
  assertVehicleBreakdownIdentity(
    monthlyWb.getWorksheet("Vehicle Breakdown")!,
    monthly,
  );

  const monthlyDc = monthlyWb.getWorksheet("Distance Comparison")!;
  assert.equal(monthlyDc.rowCount, 3); // Header + Jan 2026 + TOTAL DISTANCE (km)
  assert.equal(monthlyDc.getRow(2).getCell(1).value, "Jan 2026");
  assert.equal(
    monthlyDc.getRow(monthlyDc.rowCount).getCell(1).value,
    "TOTAL DISTANCE (km)",
  );
  assert.equal(monthlyDc.getRow(monthlyDc.rowCount).getCell(2).value, 450);
  assert.equal(monthlyDc.getRow(monthlyDc.rowCount).getCell(3).value, 450);
}

async function verifyCsvHideEmptyPeriods(): Promise<void> {
  const monthly = buildSampleMonthlyReport();

  const hiddenRes = await generateFleetReportExport(monthly, {
    format: "csv",
    timeFormat: "24h",
    hideEmptyPeriods: true,
    generatedAt: new Date("2026-12-17T15:00:00Z"),
  });
  const hiddenCsv = hiddenRes.buffer.toString("utf8");
  assert.ok(hiddenCsv.includes("--- MH02AB1234 | Test Truck 01 ---"));
  assert.ok(hiddenCsv.includes("\nMH02AB1234,Test Truck 01,Jan 2026,"));
  assert.ok(!hiddenCsv.includes(",Feb 2026,"));
  assert.ok(!hiddenCsv.includes(",Mar 2026,"));
  assert.ok(hiddenCsv.includes("\nSubtotal - MH02AB1234,Test Truck 01,"));
  assert.ok(hiddenCsv.includes("\nFLEET GRAND TOTAL,1 Vehicles (1 Active),"));

  const shownRes = await generateFleetReportExport(monthly, {
    format: "csv",
    timeFormat: "24h",
    hideEmptyPeriods: false,
    generatedAt: new Date("2026-12-17T15:00:00Z"),
  });
  const shownCsv = shownRes.buffer.toString("utf8");
  assert.ok(shownCsv.includes("\nMH02AB1234,Test Truck 01,Jan 2026,"));
  assert.ok(shownCsv.includes("\nMH02AB1234,Test Truck 01,Feb 2026,"));
  assert.ok(shownCsv.includes("\nMH02AB1234,Test Truck 01,Mar 2026,"));
  assert.ok(shownCsv.includes("\nSubtotal - MH02AB1234,Test Truck 01,"));

  const dailyCsvRes = await generateFleetReportExport(buildSampleDailyReport(), {
    format: "csv",
    timeFormat: "12h",
    hideEmptyPeriods: true,
    generatedAt: new Date("2026-12-17T15:00:00Z"),
  });
  const dailyCsv = dailyCsvRes.buffer.toString("utf8");
  assert.ok(dailyCsv.includes("\nMH02AB1234,Test Truck 01,Trip #1,"));
  assert.ok(dailyCsv.includes("\nMH02AB1234,Test Truck 01,P1,"));
  assert.ok(dailyCsv.includes("\nSubtotal - MH02AB1234,Test Truck 01,"));
  assert.ok(dailyCsv.includes("\nSubtotal - MH02CD5678,Spare Van 02,"));
  assert.ok(dailyCsv.includes("\nFLEET GRAND TOTAL,2 Vehicles (1 Active),"));
}

function mockQueryChain<T>(data: T) {
  return {
    select: () => mockQueryChain(data),
    sort: () => mockQueryChain(data),
    lean: async () => data,
  };
}

async function verifyHttpExportEndpoint(): Promise<void> {
  // Stub Mongoose read queries so HTTP /api/reports/export runs without live MongoDB
  const origVehicleFind = Vehicle.find;
  const origDeviceFind = Device.find;
  const origLatestFind = LatestLocation.find;
  const origGeofenceFind = Geofence.find;
  const origTelemetryFind = GpsTelemetry.find;
  const origFuelAgg = FuelLog.aggregate;
  const origMaintAgg = MaintenanceLog.aggregate;

  (Vehicle.find as unknown) = () =>
    mockQueryChain([
      {
        _id: "507f1f77bcf86cd799439011",
        vehicleNumber: "MH02AB1234",
        vehicleName: "Test Truck 01",
      },
    ]);
  (Device.find as unknown) = () => mockQueryChain([]);
  (LatestLocation.find as unknown) = () => mockQueryChain([]);
  (Geofence.find as unknown) = () => mockQueryChain([]);
  (GpsTelemetry.find as unknown) = () => mockQueryChain([]);
  (FuelLog.aggregate as unknown) = async () => [
    { _id: "507f1f77bcf86cd799439011", liters: 15, cost: 1425 },
  ];
  (MaintenanceLog.aggregate as unknown) = async () => [
    { _id: "507f1f77bcf86cd799439011", cost: 350, count: 1 },
  ];

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}/api/reports/export`;

    const badBool = await fetch(`${base}?hideEmptyPeriods=maybe`);
    assert.equal(badBool.status, 400);

    const xlsxResp = await fetch(
      `${base}?mode=daily&date=2026-12-17&format=xlsx&perVehicleSheets=true`,
    );
    assert.equal(xlsxResp.status, 200);
    assert.equal(
      xlsxResp.headers.get("content-type"),
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    assert.ok(
      (xlsxResp.headers.get("content-disposition") ?? "").includes(
        "fleet-daily-report-2026-12-17.xlsx",
      ),
    );
    const arrBuf = await xlsxResp.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(arrBuf);
    assert.deepEqual(
      wb.worksheets.map((w) => w.name),
      ["Executive Summary", "Vehicle Breakdown", "Trips & Stops", "MH02AB1234"],
    );

    const execText = wb
      .getWorksheet("Executive Summary")!
      .getSheetValues()
      .flat()
      .join(" ");
    assert.ok(execText.includes("1425"));
    assert.ok(execText.includes("350"));
    assert.ok(execText.includes("1775"));
  } finally {
    Vehicle.find = origVehicleFind;
    Device.find = origDeviceFind;
    LatestLocation.find = origLatestFind;
    Geofence.find = origGeofenceFind;
    GpsTelemetry.find = origTelemetryFind;
    FuelLog.aggregate = origFuelAgg;
    MaintenanceLog.aggregate = origMaintAgg;
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

async function run(): Promise<void> {
  await verifyExcelDailyAndPerVehicleSheets();
  await verifyExcelDistanceComparison();
  await verifyCsvHideEmptyPeriods();
  await verifyHttpExportEndpoint();
  console.log(
    "[PASS] Report export (.xlsx + .csv + HTTP /api/reports/export) checks passed.",
  );
}

run().catch((err) => {
  console.error("[FAIL] Report export verification failed:", err);
  process.exit(1);
});
