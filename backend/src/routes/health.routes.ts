import { Router, type Request, type Response } from "express";

const healthRouter = Router();

healthRouter.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({
    ok: true,
    service: "gps-fleet-tracker-backend",
    timestamp: new Date().toISOString(),
  });
});

export default healthRouter;
