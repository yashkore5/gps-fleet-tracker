import { z } from "zod";

const KNOTS_TO_KMH = 1.852;

const timestampInputSchema = z.union([
  z.string().trim().min(1),
  z.number().finite(),
  z.date(),
]);

function parseUtcDate(value: string | number | Date): Date | null {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const rawTelemetrySchema = z
  .object({
    deviceId: z.string().trim().min(1, "deviceId is required"),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    speed: z.number().finite().min(0),
    speedUnit: z.enum(["kmh", "knots"]).optional().default("kmh"),
    heading: z.number().finite().min(0).max(360).optional(),
    altitude: z.number().finite().optional(),
    satellites: z.number().int().min(0).optional(),
    batteryVoltage: z.number().finite().min(0).optional(),
    deviceTimestamp: timestampInputSchema.optional(),
    timestamp: timestampInputSchema.optional(),
  })
  .refine(
    (data) => !(data.latitude === 0 && data.longitude === 0),
    {
      message: "Coordinates (0, 0) null island are rejected",
      path: ["latitude"],
    },
  )
  .refine(
    (data) => data.deviceTimestamp !== undefined || data.timestamp !== undefined,
    {
      message: "Either deviceTimestamp or timestamp is required",
      path: ["deviceTimestamp"],
    },
  )
  .transform((data, ctx) => {
    const rawTs = data.deviceTimestamp ?? data.timestamp;
    const parsedDate = rawTs !== undefined ? parseUtcDate(rawTs) : null;
    if (!parsedDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Invalid timestamp",
        path: ["deviceTimestamp"],
      });
      return z.NEVER;
    }

    const speedKmh =
      data.speedUnit === "knots" ? data.speed * KNOTS_TO_KMH : data.speed;

    return {
      deviceId: data.deviceId,
      latitude: data.latitude,
      longitude: data.longitude,
      speed: speedKmh,
      heading: data.heading,
      altitude: data.altitude,
      satellites: data.satellites,
      batteryVoltage: data.batteryVoltage,
      deviceTimestamp: parsedDate,
    };
  });

export type ValidatedTelemetry = z.infer<typeof rawTelemetrySchema>;

export function validateTelemetryPayload(rawPayload: unknown): ValidatedTelemetry {
  return rawTelemetrySchema.parse(rawPayload);
}
