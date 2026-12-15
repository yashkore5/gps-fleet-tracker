import { Schema, model } from "mongoose";

export type GeofenceCategory = "home" | "customer" | "fuel" | "other";

export interface IGeofenceCenter {
  type: "Point";
  coordinates: [number, number]; // [longitude, latitude]
}

export interface IGeofence {
  name: string;
  category: GeofenceCategory;
  center: IGeofenceCenter;
  radiusMeters: number;
  alertOnEnter: boolean;
  alertOnExit: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const geofenceCenterSchema = new Schema<IGeofenceCenter>(
  {
    type: {
      type: String,
      enum: ["Point"],
      required: true,
      default: "Point",
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (coords: number[]) =>
          coords.length === 2 &&
          Number.isFinite(coords[0]) &&
          Number.isFinite(coords[1]) &&
          coords[0] >= -180 &&
          coords[0] <= 180 &&
          coords[1] >= -90 &&
          coords[1] <= 90,
        message: "Center coordinates must be [longitude, latitude]",
      },
    },
  },
  { _id: false },
);

const geofenceSchema = new Schema<IGeofence>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: ["home", "customer", "fuel", "other"],
      required: true,
      default: "other",
    },
    center: {
      type: geofenceCenterSchema,
      required: true,
    },
    radiusMeters: {
      type: Number,
      required: true,
      min: 50,
      max: 10000,
    },
    alertOnEnter: {
      type: Boolean,
      required: true,
      default: true,
    },
    alertOnExit: {
      type: Boolean,
      required: true,
      default: true,
    },
  },
  { timestamps: true },
);

geofenceSchema.index({ center: "2dsphere" });

export const Geofence = model<IGeofence>("Geofence", geofenceSchema);
