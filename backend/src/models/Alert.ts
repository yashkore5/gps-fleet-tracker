import { Schema, Types, model } from "mongoose";

export type AlertType = "zone_enter" | "zone_exit" | "long_stop" | "overspeed";

export interface IAlert {
  vehicleId: Types.ObjectId;
  geofenceId: Types.ObjectId | null;
  type: AlertType;
  message: string;
  triggeredAt: Date;
  isRead: boolean;
}

const alertSchema = new Schema<IAlert>({
  vehicleId: {
    type: Schema.Types.ObjectId,
    ref: "Vehicle",
    required: true,
  },
  geofenceId: {
    type: Schema.Types.ObjectId,
    ref: "Geofence",
    default: null,
  },
  type: {
    type: String,
    enum: ["zone_enter", "zone_exit", "long_stop", "overspeed"],
    required: true,
  },
  message: {
    type: String,
    required: true,
    trim: true,
  },
  triggeredAt: {
    type: Date,
    required: true,
    default: Date.now,
  },
  isRead: {
    type: Boolean,
    required: true,
    default: false,
  },
});

alertSchema.index({ triggeredAt: -1 });
alertSchema.index({ vehicleId: 1, geofenceId: 1, triggeredAt: -1 });
alertSchema.index({ isRead: 1, triggeredAt: -1 });

export const Alert = model<IAlert>("Alert", alertSchema);
