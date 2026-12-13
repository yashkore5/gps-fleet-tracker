import { Schema, Types, model } from "mongoose";

export interface IDeviceAssignment {
  deviceId: string;
  vehicleId: Types.ObjectId;
  assignedAt: Date;
  unassignedAt: Date | null;
}

const deviceAssignmentSchema = new Schema<IDeviceAssignment>({
  deviceId: {
    type: String,
    required: true,
    trim: true,
    index: true,
  },
  vehicleId: {
    type: Schema.Types.ObjectId,
    ref: "Vehicle",
    required: true,
    index: true,
  },
  assignedAt: {
    type: Date,
    required: true,
    default: Date.now,
  },
  unassignedAt: {
    type: Date,
    default: null,
  },
});

export const DeviceAssignment = model<IDeviceAssignment>(
  "DeviceAssignment",
  deviceAssignmentSchema,
);
