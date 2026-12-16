import cors from "cors";
import express from "express";
import helmet from "helmet";
import { getAllowedCorsOrigin, isProduction } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { contactRouter } from "./routes/contact";
import { healthRouter } from "./routes/health";
import { newsletterRouter } from "./routes/newsletter";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  // Strict single-origin CORS: fail closed on unauthorized `Origin` headers (or missing ALLOWED_ORIGIN in prod).
  app.use((req, res, next) => {
    const requestOrigin = req.headers.origin;
    if (!requestOrigin) {
      next();
      return;
    }

    const allowedOrigin = getAllowedCorsOrigin();
    if (!allowedOrigin || requestOrigin !== allowedOrigin) {
      if (isProduction() && !allowedOrigin) {
        console.error("CORS misconfigured: ALLOWED_ORIGIN is required in production.");
      }
      res.status(403).json({ ok: false, error: "Origin not allowed." });
      return;
    }

    next();
  });

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, false);
          return;
        }
        const allowedOrigin = getAllowedCorsOrigin();
        callback(null, Boolean(allowedOrigin && origin === allowedOrigin));
      },
      methods: ["GET", "POST", "OPTIONS"],
      allowedHeaders: ["Content-Type"],
      maxAge: 600,
    })
  );

  app.use("/api", healthRouter);
  app.use("/api", contactRouter);
  app.use("/api", newsletterRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
