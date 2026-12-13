import { Schema, Types, model } from "mongoose";
import type { DeviceStatus } from "./Device";

export interface ILatestLocation {
  vehicleId: Types.ObjectId;
  deviceId: string;
  latitude: number;
  longitude: number;
  speed: number;
  deviceTimestamp: Date;
  receivedAt: Date;
  status: DeviceStatus;
}

const latestLocationSchema = new Schema<ILatestLocation>(
  {
    vehicleId: {
      type: Schema.Types.ObjectId,
      ref: "Vehicle",
      required: true,
      unique: true,
    },
    deviceId: {
      type: String,
      required: true,
      trim: true,
    },
    latitude: {
      type: Number,
      required: true,
    },
    longitude: {
      type: Number,
      required: true,
    },
    speed: {
      type: Number,
      required: true,
      min: 0,
    },
    deviceTimestamp: {
      type: Date,
      required: true,
    },
    receivedAt: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ["online", "delayed", "offline"],
      required: true,
    },
  },
  { collection: "latestLocations" },
);

export const LatestLocation = model<ILatestLocation>(
  "LatestLocation",
  latestLocationSchema,
);
