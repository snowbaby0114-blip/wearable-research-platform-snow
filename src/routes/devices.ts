import { Router } from "express";
import type { Repository } from "../lib/repository.js";
import { createDeviceSchema } from "../schemas.js";
import { newId } from "../lib/ids.js";
import { conflict, notFound, unprocessable } from "../errors.js";
import type { Device } from "../types.js";

export function devicesRouter(repo: Repository): Router {
  const router = Router();

  router.post("/", (req, res, next) => {
    const parsed = createDeviceSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(unprocessable("INVALID_DEVICE_PAYLOAD", "Malformed device payload", parsed.error.flatten()));
    }

    const input = parsed.data;
    const deviceId = input.id ?? newId("dev");
    if (repo.getDevice(deviceId)) {
      return next(conflict("DEVICE_EXISTS", `Device '${deviceId}' is already registered`));
    }

    const device: Device = {
      id: deviceId,
      firmwareVersion: input.firmwareVersion,
      hardwareRevision: input.hardwareRevision,
      supportedSensors: input.supportedSensors,
      status: input.status ?? "registered",
      createdAt: new Date().toISOString(),
    };

    repo.insertDevice(device);
    res.status(201).json(device);
  });

  router.get("/:deviceId", (req, res, next) => {
    const device = repo.getDevice(req.params.deviceId);
    if (!device) {
      return next(notFound("DEVICE_NOT_FOUND", `Device '${req.params.deviceId}' was not found`));
    }
    res.json(device);
  });

  return router;
}
