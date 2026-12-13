import cors from "cors";
import express from "express";
import devicesRouter from "./routes/devices.routes";
import healthRouter from "./routes/health.routes";
import trackingRouter from "./routes/tracking.routes";

const app = express();

app.use(
  cors({
    origin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
    credentials: true,
  }),
);
app.use(express.json());

app.use("/api", healthRouter);
app.use("/api/devices", devicesRouter);
app.use("/api/tracking", trackingRouter);

export default app;
