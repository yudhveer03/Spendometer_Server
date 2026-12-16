import { Router } from "express";
import { methodNotAllowed } from "../middleware/body-limit";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ ok: true });
});

healthRouter.all("/health", methodNotAllowed("GET"));
