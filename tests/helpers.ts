import type { Express } from "express";
import request from "supertest";
import { createDb } from "../src/db.js";
import { createApp } from "../src/app.js";

export function buildTestApp() {
  const db = createDb();
  const app = createApp(db);
  return { app, db };
}

export function validDevicePayload(overrides: Record<string, unknown> = {}) {
  return {
    firmwareVersion: "1.2.0",
    hardwareRevision: "rev-b",
    supportedSensors: ["imu", "ppg", "temperature"],
    ...overrides,
  };
}

export function validSessionPayload(deviceId: string, overrides: Record<string, unknown> = {}) {
  return {
    studyId: "study-sleep-001",
    participantId: "participant-anon-42",
    deviceId,
    enabledSensors: ["imu", "ppg"],
    ...overrides,
  };
}

export function validReading(overrides: Record<string, unknown> = {}) {
  return {
    timestamp: "2026-01-01T12:00:00Z",
    sensorType: "imu",
    values: { x: 0.01, y: 0.02, z: 0.98 },
    ...overrides,
  };
}

export async function setupDeviceAndSession(
  app: Express,
  deviceOverrides: Record<string, unknown> = {},
  sessionOverrides: Record<string, unknown> = {},
) {
  const deviceRes = await request(app).post("/devices").send(validDevicePayload(deviceOverrides));
  const device = deviceRes.body as { id: string };

  const sessionRes = await request(app)
    .post("/sessions")
    .send(validSessionPayload(device.id, sessionOverrides));
  const session = sessionRes.body as { id: string };

  return { device, session };
}
