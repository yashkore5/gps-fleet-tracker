import cors from "cors";
import express from "express";
import healthRouter from "./routes/health.routes";

const app = express();

app.use(
  cors({
    origin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
    credentials: true,
  }),
);
app.use(express.json());

app.use("/api", healthRouter);

export default app;
