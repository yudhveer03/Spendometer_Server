import type { NextFunction, Request, Response } from "express";

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ ok: false, error: "Endpoint not found." });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  void _next;
  void err;
  console.error("Unhandled API error");
  if (res.headersSent) return;
  res.status(500).json({ ok: false, error: "Internal server error." });
}
