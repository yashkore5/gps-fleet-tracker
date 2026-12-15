import { Schema, Types, model } from "mongoose";

export interface IFuelLog {
  vehicleId: Types.ObjectId;
  date: Date;
  liters: number;
  costPerLiter: number;
  totalCost: number;
  odometerKm: number;
  stationName: string;
  calculatedMileageKmpl: number | null;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const fuelLogSchema = new Schema<IFuelLog>(
  {
    vehicleId: {
      type: Schema.Types.ObjectId,
      ref: "Vehicle",
      required: true,
    },
    date: {
      type: Date,
      required: true,
    },
    liters: {
      type: Number,
      required: true,
      min: 0.01,
    },
    costPerLiter: {
      type: Number,
      required: true,
      min: 0,
    },
    totalCost: {
      type: Number,
      required: true,
      min: 0,
    },
    odometerKm: {
      type: Number,
      required: true,
      min: 0,
    },
    stationName: {
      type: String,
      default: "",
      trim: true,
    },
    calculatedMileageKmpl: {
      type: Number,
      default: null,
    },
    notes: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { timestamps: true },
);

fuelLogSchema.index({ vehicleId: 1, date: -1 });

export const FuelLog = model<IFuelLog>("FuelLog", fuelLogSchema);
