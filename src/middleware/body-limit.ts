import type { NextFunction, Request, Response } from "express";
import { parseAndSanitizeJsonString, RequestValidationError } from "../security/validation";

/**
 * Enforces `application/json`, strict raw byte size limit before parsing,
 * JSON object structure, nesting depth, and NoSQL unsafe key stripping.
 */
export function requireJsonBody(maxBytes: number) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const contentType = req.headers["content-type"] || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      res.status(415).json({ ok: false, error: "Content-Type must be application/json." });
      return;
    }

    const contentLengthHeader = req.headers["content-length"];
    if (contentLengthHeader) {
      const declaredLength = Number(contentLengthHeader);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        res.status(413).json({ ok: false, error: "Request payload exceeds size limit." });
        return;
      }
    }

    try {
      const chunks: Buffer[] = [];
      let totalBytes = 0;

      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        totalBytes += buf.length;
        if (totalBytes > maxBytes) {
          res.status(413).json({ ok: false, error: "Request payload exceeds size limit." });
          return;
        }
        chunks.push(buf);
      }

      const rawBody = Buffer.concat(chunks).toString("utf8");
      res.locals.sanitizedBody = parseAndSanitizeJsonString(rawBody, maxBytes);
      next();
    } catch (err) {
      if (err instanceof RequestValidationError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(400).json({ ok: false, error: "Invalid request payload." });
    }
  };
}

export function methodNotAllowed(allowed: string) {
  return (_req: Request, res: Response): void => {
    res.setHeader("Allow", allowed);
    res.status(405).json({ ok: false, error: "Method not allowed." });
  };
}
