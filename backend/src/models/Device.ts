import { Schema, Types, model } from "mongoose";

export type DeviceStatus = "online" | "delayed" | "offline";

export interface IDevice {
  deviceId: string;
  deviceName: string;
  vehicleId: Types.ObjectId | null;
  status: DeviceStatus;
  lastSeenAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const deviceSchema = new Schema<IDevice>(
  {
    deviceId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    deviceName: {
      type: String,
      required: true,
      trim: true,
    },
    vehicleId: {
      type: Schema.Types.ObjectId,
      ref: "Vehicle",
      default: null,
    },
    status: {
      type: String,
      enum: ["online", "delayed", "offline"],
      required: true,
      default: "offline",
    },
    lastSeenAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

export const Device = model<IDevice>("Device", deviceSchema);
