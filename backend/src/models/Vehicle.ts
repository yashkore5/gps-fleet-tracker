import { Schema, model } from "mongoose";

export type VehicleStatus = "active" | "inactive";

export interface IVehicle {
  vehicleNumber: string;
  vehicleName: string;
  vehicleType: string;
  status: VehicleStatus;
  createdAt: Date;
  updatedAt: Date;
}

const vehicleSchema = new Schema<IVehicle>(
  {
    vehicleNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    vehicleName: {
      type: String,
      required: true,
      trim: true,
    },
    vehicleType: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ["active", "inactive"],
      required: true,
      default: "active",
    },
  },
  { timestamps: true },
);

export const Vehicle = model<IVehicle>("Vehicle", vehicleSchema);
