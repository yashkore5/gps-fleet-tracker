import cors from "cors";
import express from "express";
import alertsRouter from "./routes/alerts.routes";
import devicesRouter from "./routes/devices.routes";
import fuelRouter from "./routes/fuel.routes";
import geofencesRouter from "./routes/geofences.routes";
import healthRouter from "./routes/health.routes";
import maintenanceRouter from "./routes/maintenance.routes";
import reportsRouter from "./routes/reports.routes";
import trackingRouter from "./routes/tracking.routes";
import tripsRouter from "./routes/trips.routes";
import vehiclesRouter from "./routes/vehicles.routes";

const app = express();

app.use(
  cors({
    origin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
    credentials: true,
    exposedHeaders: ["Content-Disposition"],
  }),
);
app.use(express.json({ limit: "10mb" }));

app.use("/api", healthRouter);
app.use("/api/vehicles", vehiclesRouter);
app.use("/api/devices", devicesRouter);
app.use("/api/tracking", trackingRouter);
app.use("/api/reports", reportsRouter);
app.use("/api/geofences", geofencesRouter);
app.use("/api/alerts", alertsRouter);
app.use("/api/trips", tripsRouter);
app.use("/api/fuel", fuelRouter);
app.use("/api/maintenance", maintenanceRouter);

export default app;
