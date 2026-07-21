import { describe, expect, it } from "vitest";
import request from "supertest";
import { buildTestApp, validDevicePayload, validSessionPayload } from "./helpers.js";

async function registerDevice(app: import("express").Express, overrides = {}) {
  const res = await request(app).post("/devices").send(validDevicePayload(overrides));
  return res.body as { id: string };
}

describe("study session management", () => {
  it("creates a session assigned to a registered device", async () => {
    const { app } = buildTestApp();
    const device = await registerDevice(app);

    const res = await request(app).post("/sessions").send(validSessionPayload(device.id));

    expect(res.status).toBe(201);
    expect(res.body.deviceId).toBe(device.id);
    expect(res.body.status).toBe("active");
    expect(res.body.enabledSensors).toEqual(["imu", "ppg"]);
  });

  it("rejects a session for an unknown device", async () => {
    const { app } = buildTestApp();

    const res = await request(app).post("/sessions").send(validSessionPayload("ghost-device"));

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("DEVICE_NOT_FOUND");
  });

  it("rejects enabling a sensor the device does not support", async () => {
    const { app } = buildTestApp();
    const device = await registerDevice(app, { supportedSensors: ["imu"] });

    const res = await request(app)
      .post("/sessions")
      .send(validSessionPayload(device.id, { enabledSensors: ["imu", "ppg"] }));

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("SENSOR_NOT_SUPPORTED");
  });

  it("retrieves a session by id", async () => {
    const { app } = buildTestApp();
    const device = await registerDevice(app);
    const created = await request(app).post("/sessions").send(validSessionPayload(device.id));

    const res = await request(app).get(`/sessions/${created.body.id}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(created.body.id);
  });

  it("returns 404 for an unknown session", async () => {
    const { app } = buildTestApp();

    const res = await request(app).get("/sessions/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("SESSION_NOT_FOUND");
  });

  it("rejects creating a session with an id that already exists as a conflict", async () => {
    const { app } = buildTestApp();
    const device = await registerDevice(app);
    await request(app).post("/sessions").send(validSessionPayload(device.id, { id: "ses-dup" }));

    const res = await request(app)
      .post("/sessions")
      .send(validSessionPayload(device.id, { id: "ses-dup" }));

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("SESSION_EXISTS");
  });
});
