import express, { type Express, type NextFunction, type Request, type Response } from "express";
import type { Db } from "./db.js";
import { Repository } from "./lib/repository.js";
import { devicesRouter } from "./routes/devices.js";
import { sessionsRouter } from "./routes/sessions.js";
import { syncRouter } from "./routes/sync.js";
import { ApiError } from "./errors.js";

interface ExposedHttpError extends Error {
  status: number;
  expose: true;
}

function isExposedHttpError(err: unknown): err is ExposedHttpError {
  return (
    err instanceof Error &&
    "status" in err &&
    typeof (err as { status: unknown }).status === "number" &&
    (err as { expose?: unknown }).expose === true
  );
}

export function createApp(db: Db): Express {
  const repo = new Repository(db);
  const app = express();

  app.use(express.json({ limit: "5mb" }));

  app.get("/health", (_req, res) => res.json({ status: "ok" }));

  app.use("/devices", devicesRouter(repo));
  app.use("/sessions", sessionsRouter(repo));
  app.use("/sync", syncRouter(repo));

  app.use((req, res) => {
    res.status(404).json({ code: "NOT_FOUND", message: `No route for ${req.method} ${req.path}` });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      return res.status(err.status).json({ code: err.code, message: err.message, details: err.details });
    }
    if (err instanceof SyntaxError && "body" in err) {
      return res.status(422).json({ code: "INVALID_JSON", message: "Request body is not valid JSON" });
    }
    if (isExposedHttpError(err)) {
      return res.status(err.status).json({ code: "REQUEST_ERROR", message: err.message });
    }
    console.error(err);
    res.status(500).json({ code: "INTERNAL_ERROR", message: "Unexpected server error" });
  });

  return app;
}
