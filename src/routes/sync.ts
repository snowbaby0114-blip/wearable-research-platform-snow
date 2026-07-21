import { Router } from "express";
import type { Repository } from "../lib/repository.js";
import { ingestBatchSchema } from "../schemas.js";
import { badRequest, conflict, notFound, unprocessable } from "../errors.js";
import type { Batch } from "../types.js";

export function syncRouter(repo: Repository): Router {
  const router = Router();

  router.post("/batches", (req, res, next) => {
    const parsed = ingestBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(unprocessable("INVALID_BATCH_PAYLOAD", "Malformed sensor batch payload", parsed.error.flatten()));
    }

    const input = parsed.data;

    const device = repo.getDevice(input.deviceId);
    if (!device) {
      return next(notFound("DEVICE_NOT_FOUND", `Device '${input.deviceId}' was not found`));
    }

    const session = repo.getSession(input.sessionId);
    if (!session) {
      return next(notFound("SESSION_NOT_FOUND", `Session '${input.sessionId}' was not found`));
    }

    if (session.deviceId !== input.deviceId) {
      return next(
        badRequest(
          "DEVICE_SESSION_MISMATCH",
          `Device '${input.deviceId}' is not assigned to session '${input.sessionId}'`,
        ),
      );
    }

    const existingBatch = repo.getBatch(input.batchId);
    if (existingBatch) {
      if (existingBatch.deviceId !== input.deviceId || existingBatch.sessionId !== input.sessionId) {
        return next(
          conflict("BATCH_ID_CONFLICT", `Batch '${input.batchId}' was already used by a different device/session`),
        );
      }
      return res.status(200).json({
        batchId: existingBatch.id,
        duplicate: true,
        readingCount: existingBatch.readingCount,
        receivedAt: existingBatch.receivedAt,
      });
    }

    const disallowed = [...new Set(input.readings.map((r) => r.sensorType))].filter(
      (type) => !session.enabledSensors.includes(type),
    );
    if (disallowed.length > 0) {
      return next(
        badRequest(
          "SENSOR_NOT_ENABLED",
          `Session '${session.id}' does not have these sensors enabled: ${disallowed.join(", ")}`,
          { disallowed, enabledSensors: session.enabledSensors },
        ),
      );
    }

    const batch: Batch = {
      id: input.batchId,
      deviceId: input.deviceId,
      sessionId: input.sessionId,
      readingCount: input.readings.length,
      receivedAt: new Date().toISOString(),
    };

    repo.insertBatchWithReadings(batch, input.readings);

    res.status(201).json({
      batchId: batch.id,
      duplicate: false,
      readingCount: batch.readingCount,
      receivedAt: batch.receivedAt,
    });
  });

  return router;
}
