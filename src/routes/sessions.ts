import { Router, type Request } from "express";
import type { Repository } from "../lib/repository.js";
import { createSessionSchema, sensorTypeSchema } from "../schemas.js";
import { newId } from "../lib/ids.js";
import { badRequest, conflict, notFound, unprocessable } from "../errors.js";
import type { Session, SensorType } from "../types.js";
import { readingsToCsv } from "../lib/csv.js";

function parseSensorTypeFilter(req: Request): SensorType | undefined {
  if (req.query.sensor_type === undefined) {
    return undefined;
  }
  const parsed = sensorTypeSchema.safeParse(req.query.sensor_type);
  if (!parsed.success) {
    throw badRequest("INVALID_SENSOR_TYPE", `Unknown sensor_type '${req.query.sensor_type}'`);
  }
  return parsed.data;
}

export function sessionsRouter(repo: Repository): Router {
  const router = Router();

  router.post("/", (req, res, next) => {
    const parsed = createSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(unprocessable("INVALID_SESSION_PAYLOAD", "Malformed session payload", parsed.error.flatten()));
    }

    const input = parsed.data;
    const device = repo.getDevice(input.deviceId);
    if (!device) {
      return next(notFound("DEVICE_NOT_FOUND", `Device '${input.deviceId}' was not found`));
    }

    const unsupported = input.enabledSensors.filter((s) => !device.supportedSensors.includes(s));
    if (unsupported.length > 0) {
      return next(
        badRequest(
          "SENSOR_NOT_SUPPORTED",
          `Device '${device.id}' does not support: ${unsupported.join(", ")}`,
          { unsupported },
        ),
      );
    }

    const sessionId = input.id ?? newId("ses");
    if (repo.getSession(sessionId)) {
      return next(conflict("SESSION_EXISTS", `Session '${sessionId}' already exists`));
    }

    const session: Session = {
      id: sessionId,
      studyId: input.studyId,
      participantId: input.participantId,
      deviceId: input.deviceId,
      enabledSensors: input.enabledSensors,
      status: "active",
      createdAt: new Date().toISOString(),
    };

    repo.insertSession(session);
    res.status(201).json(session);
  });

  router.get("/:sessionId", (req, res, next) => {
    const session = repo.getSession(req.params.sessionId);
    if (!session) {
      return next(notFound("SESSION_NOT_FOUND", `Session '${req.params.sessionId}' was not found`));
    }
    res.json(session);
  });

  router.get("/:sessionId/readings", (req, res, next) => {
    const session = repo.getSession(req.params.sessionId);
    if (!session) {
      return next(notFound("SESSION_NOT_FOUND", `Session '${req.params.sessionId}' was not found`));
    }

    try {
      const sensorType = parseSensorTypeFilter(req);
      const readings = repo.getReadingsForSession(session.id, sensorType);
      res.json({ sessionId: session.id, count: readings.length, readings });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:sessionId/export", (req, res, next) => {
    const session = repo.getSession(req.params.sessionId);
    if (!session) {
      return next(notFound("SESSION_NOT_FOUND", `Session '${req.params.sessionId}' was not found`));
    }

    try {
      const sensorType = parseSensorTypeFilter(req);
      const readings = repo.getReadingsForSession(session.id, sensorType);
      const csv = readingsToCsv(readings);

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${session.id}-readings.csv"`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
