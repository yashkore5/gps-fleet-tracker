import { Schema, Types, model } from "mongoose";

export type MaintenanceServiceType =
  | "Oil Change"
  | "Tyres"
  | "Repair"
  | "Insurance/PUC"
  | "General";

export interface IMaintenanceLog {
  vehicleId: Types.ObjectId;
  serviceType: MaintenanceServiceType;
  serviceDate: Date;
  cost: number;
  odometerKm: number;
  nextDueDate: Date | null;
  nextDueOdometerKm: number | null;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const maintenanceLogSchema = new Schema<IMaintenanceLog>(
  {
    vehicleId: {
      type: Schema.Types.ObjectId,
      ref: "Vehicle",
      required: true,
    },
    serviceType: {
      type: String,
      enum: ["Oil Change", "Tyres", "Repair", "Insurance/PUC", "General"],
      required: true,
    },
    serviceDate: {
      type: Date,
      required: true,
    },
    cost: {
      type: Number,
      required: true,
      min: 0,
    },
    odometerKm: {
      type: Number,
      required: true,
      min: 0,
    },
    nextDueDate: {
      type: Date,
      default: null,
    },
    nextDueOdometerKm: {
      type: Number,
      default: null,
      min: 0,
    },
    notes: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { timestamps: true },
);

maintenanceLogSchema.index({ vehicleId: 1, serviceDate: -1 });

export const MaintenanceLog = model<IMaintenanceLog>(
  "MaintenanceLog",
  maintenanceLogSchema,
);
