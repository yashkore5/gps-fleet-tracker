import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import app from "../src/app";
import {
  computeTripAnalytics,
  detectStops,
  downsamplePoints,
  getTodayIstDateString,
  haversineMeters,
  istDateToUtcRange,
  normalizeTelemetryPoints,
  type HistoryPoint,
} from "../src/services/history.service";

function ts(iso: string): Date {
  return new Date(iso);
}

async function verifyIstDateBoundaries(): Promise<void> {
  const { from, to } = istDateToUtcRange("2026-12-13");
  assert.equal(from.toISOString(), "2026-12-12T18:30:00.000Z");
  assert.equal(to.toISOString(), "2026-12-13T18:29:59.999Z");

  assert.throws(() => istDateToUtcRange("2026-02-30"));
  assert.throws(() => istDateToUtcRange("2026-13-01"));
  assert.throws(() => istDateToUtcRange("13-12-2026"));

  // 18:29 UTC on Dec 12 is 23:59 IST on Dec 12; 18:30 UTC is 00:00 IST on Dec 13.
  assert.equal(getTodayIstDateString(ts("2026-12-12T18:29:59.999Z")), "2026-12-12");
  assert.equal(getTodayIstDateString(ts("2026-12-12T18:30:00.000Z")), "2026-12-13");
}

function verifyNormalizationAndDistance(): void {
  const normalized = normalizeTelemetryPoints([
    { location: { coordinates: [0, 0] }, speed: 0, deviceTimestamp: ts("2026-12-13T01:00:00Z") },
    { location: { coordinates: [72.8777, 91] }, speed: 10, deviceTimestamp: ts("2026-12-13T01:00:05Z") },
    { location: { coordinates: [72.8777, 19.076] }, speed: 30, deviceTimestamp: ts("2026-12-13T01:00:20Z") },
    { location: { coordinates: [72.8777, 19.076] }, speed: 0, deviceTimestamp: ts("2026-12-13T01:00:10Z") },
  ]);

  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].latitude, 19.076);
  assert.equal(normalized[0].longitude, 72.8777);
  assert.equal(normalized[0].deviceTimestamp.toISOString(), "2026-12-13T01:00:10.000Z");

  // ~1.11 km per 0.01 deg latitude
  const dist = haversineMeters(
    { latitude: 19.0, longitude: 72.8 },
    { latitude: 19.01, longitude: 72.8 },
  );
  assert.ok(dist > 1100 && dist < 1120, `Unexpected haversine meters: ${dist}`);

  // Stationary GPS drift < 10m with speed <= 2 km/h must be ignored; real move counted.
  const driftPoints: HistoryPoint[] = [
    { latitude: 19.076, longitude: 72.8777, speed: 0, deviceTimestamp: ts("2026-12-13T02:00:00Z") },
    { latitude: 19.07604, longitude: 72.8777, speed: 1.5, deviceTimestamp: ts("2026-12-13T02:00:30Z") }, // ~4.4m drift
    { latitude: 19.076, longitude: 72.8777, speed: 0.5, deviceTimestamp: ts("2026-12-13T02:01:00Z") }, // ~4.4m drift
    { latitude: 19.086, longitude: 72.8777, speed: 40, deviceTimestamp: ts("2026-12-13T02:02:40Z") }, // ~1.112 km
  ];
  const analytics = computeTripAnalytics(driftPoints);
  assert.ok(
    analytics.summary.totalDistanceKm > 1.1 && analytics.summary.totalDistanceKm < 1.13,
    `Expected ~1.112 km ignoring drift, got ${analytics.summary.totalDistanceKm}`,
  );
  assert.equal(analytics.summary.maxSpeedKmh, 40);
  assert.equal(analytics.summary.avgMovingSpeedKmh, 40);
  assert.equal(analytics.summary.stoppedDurationSec, 60);
  assert.equal(analytics.summary.movingDurationSec, 100);
  assert.equal(analytics.summary.totalPoints, 4);
  assert.equal(analytics.summary.returnedPoints, 4);
}

function verifyStopDetection(): void {
  const baseMs = ts("2026-12-13T03:00:00Z").getTime();
  const points: HistoryPoint[] = [
    // Moving at 36 km/h (10 m/s) -> 200m every 20s, so no false stop cluster
    { latitude: 19.0, longitude: 72.8, speed: 36, deviceTimestamp: new Date(baseMs) },
    { latitude: 19.002, longitude: 72.8, speed: 36, deviceTimestamp: new Date(baseMs + 20_000) },
    // Stop 1: 150s with speed <= 2 (and slight GPS drift within 5m)
    { latitude: 19.004, longitude: 72.8, speed: 0, deviceTimestamp: new Date(baseMs + 40_000) },
    { latitude: 19.00402, longitude: 72.80002, speed: 1, deviceTimestamp: new Date(baseMs + 100_000) },
    { latitude: 19.004, longitude: 72.8, speed: 0, deviceTimestamp: new Date(baseMs + 190_000) },
    // Short 60s pause (< 120s default): must not appear in default stops
    { latitude: 19.01, longitude: 72.8, speed: 0, deviceTimestamp: new Date(baseMs + 250_000) },
    { latitude: 19.01, longitude: 72.8, speed: 0, deviceTimestamp: new Date(baseMs + 310_000) },
    // Stop 2: displacement < 30m for 130s even with noisy speed = 3 km/h
    { latitude: 19.02, longitude: 72.8, speed: 3, deviceTimestamp: new Date(baseMs + 370_000) },
    { latitude: 19.02005, longitude: 72.80005, speed: 3, deviceTimestamp: new Date(baseMs + 500_000) },
  ];

  const defaultStops = detectStops(points, 120);
  assert.equal(defaultStops.length, 2);
  assert.equal(defaultStops[0].durationSec, 150);
  assert.equal(defaultStops[1].durationSec, 130);

  const customStops = detectStops(points, 50);
  assert.equal(customStops.length, 3);
  assert.equal(customStops[1].durationSec, 60);
}

function verifyDownsamplingAndEmpty(): void {
  const empty = computeTripAnalytics([]);
  assert.equal(empty.summary.totalPoints, 0);
  assert.equal(empty.summary.returnedPoints, 0);
  assert.equal(empty.summary.startTime, null);
  assert.equal(empty.summary.endTime, null);
  assert.deepEqual(empty.stops, []);
  assert.deepEqual(empty.points, []);

  const baseMs = ts("2026-12-13T04:00:00Z").getTime();
  const manyPoints: HistoryPoint[] = Array.from({ length: 5000 }, (_, i) => {
    const isStop = i >= 1200 && i <= 1220;
    const isMaxSpeed = i === 3333;
    return {
      latitude: 19.0 + (isStop ? 0.01 : i * 0.0001),
      longitude: 72.8,
      speed: isMaxSpeed ? 98.5 : isStop ? 0 : 40,
      deviceTimestamp: new Date(baseMs + i * 10_000),
    };
  });

  const analytics = computeTripAnalytics(manyPoints, { maxPoints: 200, minStopSec: 120 });
  assert.equal(analytics.summary.totalPoints, 5000);
  assert.equal(analytics.summary.returnedPoints, 200);
  assert.equal(analytics.points.length, 200);
  assert.equal(analytics.stops.length, 1);

  const returnedTimestamps = new Set(
    analytics.points.map((p) => p.deviceTimestamp.getTime()),
  );
  // Preserves first, last, max-speed, and stop boundary points
  assert.ok(returnedTimestamps.has(manyPoints[0].deviceTimestamp.getTime()));
  assert.ok(returnedTimestamps.has(manyPoints[4999].deviceTimestamp.getTime()));
  assert.ok(returnedTimestamps.has(manyPoints[3333].deviceTimestamp.getTime()));
  assert.ok(returnedTimestamps.has(manyPoints[1200].deviceTimestamp.getTime()));
  assert.ok(returnedTimestamps.has(manyPoints[1220].deviceTimestamp.getTime()));

  // Monotonic chronological order
  for (let i = 1; i < analytics.points.length; i++) {
    assert.ok(
      analytics.points[i].deviceTimestamp.getTime() >
        analytics.points[i - 1].deviceTimestamp.getTime(),
    );
  }

  // Direct downsample check when points <= maxPoints
  assert.equal(downsamplePoints(manyPoints.slice(0, 50), 2000).length, 50);
}

async function verifyHttpValidation(): Promise<void> {
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}/api/tracking`;

    const invalidIdRes = await fetch(`${baseUrl}/not-an-object-id/history`);
    assert.equal(invalidIdRes.status, 400);

    const validDummyId = "507f1f77bcf86cd799439011";
    const badQueries = [
      "date=2026-02-30",
      "date=2026-12-13&from=2026-12-13T00:00:00Z&to=2026-12-13T01:00:00Z",
      "from=2026-12-13T00:00:00Z",
      "from=2026-12-13T02:00:00Z&to=2026-12-13T01:00:00Z",
      "minStopSec=0",
      "maxPoints=abc",
    ];

    for (const q of badQueries) {
      const res = await fetch(`${baseUrl}/${validDummyId}/history?${q}`);
      assert.equal(res.status, 400, `Expected 400 for query "${q}", got ${res.status}`);
    }
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

async function run(): Promise<void> {
  await verifyIstDateBoundaries();
  verifyNormalizationAndDistance();
  verifyStopDetection();
  verifyDownsamplingAndEmpty();
  await verifyHttpValidation();
  console.log("[PASS] History analytics & route validation checks passed.");
}

run().catch((err) => {
  console.error("[FAIL] History verification failed:", err);
  process.exit(1);
});
