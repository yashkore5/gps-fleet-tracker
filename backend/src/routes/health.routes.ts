import { Router, type Request, type Response } from "express";
import { getDatabaseState } from "../config/database";

const healthRouter = Router();

healthRouter.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({
    ok: true,
    service: "gps-fleet-tracker-backend",
    database: getDatabaseState(),
    timestamp: new Date().toISOString(),
  });
});

export default healthRouter;
