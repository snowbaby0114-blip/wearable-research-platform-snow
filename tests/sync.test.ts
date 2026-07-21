import { describe, expect, it } from "vitest";
import request from "supertest";
import { buildTestApp, setupDeviceAndSession, validReading } from "./helpers.js";

describe("sensor batch ingestion", () => {
  it("ingests a valid batch of readings", async () => {
    const { app } = buildTestApp();
    const { device, session } = await setupDeviceAndSession(app);

    const res = await request(app)
      .post("/sync/batches")
      .send({
        batchId: "batch-001",
        deviceId: device.id,
        sessionId: session.id,
        readings: [validReading(), validReading({ sensorType: "ppg", values: { bpm: 62 } })],
      });

    expect(res.status).toBe(201);
    expect(res.body.duplicate).toBe(false);
    expect(res.body.readingCount).toBe(2);
  });

  it("rejects a batch for an unknown device", async () => {
    const { app } = buildTestApp();
    const { session } = await setupDeviceAndSession(app);

    const res = await request(app)
      .post("/sync/batches")
      .send({
        batchId: "batch-002",
        deviceId: "ghost-device",
        sessionId: session.id,
        readings: [validReading()],
      });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("DEVICE_NOT_FOUND");
  });

  it("rejects a batch for an unknown session", async () => {
    const { app } = buildTestApp();
    const { device } = await setupDeviceAndSession(app);

    const res = await request(app)
      .post("/sync/batches")
      .send({
        batchId: "batch-003",
        deviceId: device.id,
        sessionId: "ghost-session",
        readings: [validReading()],
      });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("SESSION_NOT_FOUND");
  });

  it("rejects readings for a sensor type not enabled on the session", async () => {
    const { app } = buildTestApp();
    const { device, session } = await setupDeviceAndSession(
      app,
      { supportedSensors: ["imu", "ppg", "temperature"] },
      { enabledSensors: ["imu"] },
    );

    const res = await request(app)
      .post("/sync/batches")
      .send({
        batchId: "batch-004",
        deviceId: device.id,
        sessionId: session.id,
        readings: [validReading({ sensorType: "temperature", values: { celsius: 36.5 } })],
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("SENSOR_NOT_ENABLED");
  });

  it("treats a repeated batch_id as an idempotent duplicate, not a re-insert", async () => {
    const { app } = buildTestApp();
    const { device, session } = await setupDeviceAndSession(app);
    const payload = {
      batchId: "batch-005",
      deviceId: device.id,
      sessionId: session.id,
      readings: [validReading()],
    };

    const first = await request(app).post("/sync/batches").send(payload);
    const second = await request(app).post("/sync/batches").send(payload);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);

    const readings = await request(app).get(`/sessions/${session.id}/readings`);
    expect(readings.body.count).toBe(1);
  });

  it("rejects malformed reading payloads", async () => {
    const { app } = buildTestApp();
    const { device, session } = await setupDeviceAndSession(app);

    const res = await request(app)
      .post("/sync/batches")
      .send({
        batchId: "batch-006",
        deviceId: device.id,
        sessionId: session.id,
        readings: [{ timestamp: "not-a-date", sensorType: "imu", values: {} }],
      });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe("INVALID_BATCH_PAYLOAD");
  });

  it("rejects a batch whose device is not assigned to the session", async () => {
    const { app } = buildTestApp();
    const { session } = await setupDeviceAndSession(app);
    const otherDeviceRes = await request(app)
      .post("/devices")
      .send({
        firmwareVersion: "1.0.0",
        hardwareRevision: "rev-a",
        supportedSensors: ["imu"],
      });

    const res = await request(app)
      .post("/sync/batches")
      .send({
        batchId: "batch-007",
        deviceId: otherDeviceRes.body.id,
        sessionId: session.id,
        readings: [validReading()],
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("DEVICE_SESSION_MISMATCH");
  });
});

describe("readings retrieval and export", () => {
  it("retrieves ingested readings for a session as JSON", async () => {
    const { app } = buildTestApp();
    const { device, session } = await setupDeviceAndSession(app);
    await request(app)
      .post("/sync/batches")
      .send({
        batchId: "batch-100",
        deviceId: device.id,
        sessionId: session.id,
        readings: [validReading(), validReading({ timestamp: "2026-01-01T12:00:01Z" })],
      });

    const res = await request(app).get(`/sessions/${session.id}/readings`);

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.readings[0].values).toEqual({ x: 0.01, y: 0.02, z: 0.98 });
  });

  it("filters readings by sensor_type", async () => {
    const { app } = buildTestApp();
    const { device, session } = await setupDeviceAndSession(app);
    await request(app)
      .post("/sync/batches")
      .send({
        batchId: "batch-101",
        deviceId: device.id,
        sessionId: session.id,
        readings: [validReading(), validReading({ sensorType: "ppg", values: { bpm: 60 } })],
      });

    const res = await request(app).get(`/sessions/${session.id}/readings?sensor_type=ppg`);

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.readings[0].sensorType).toBe("ppg");
  });

  it("returns 404 when retrieving readings for an unknown session", async () => {
    const { app } = buildTestApp();

    const res = await request(app).get("/sessions/ghost-session/readings");

    expect(res.status).toBe(404);
  });

  it("exports readings for a session as CSV", async () => {
    const { app } = buildTestApp();
    const { device, session } = await setupDeviceAndSession(app);
    await request(app)
      .post("/sync/batches")
      .send({
        batchId: "batch-102",
        deviceId: device.id,
        sessionId: session.id,
        readings: [validReading()],
      });

    const res = await request(app).get(`/sessions/${session.id}/export`);

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.text.split("\n")[0]).toBe(
      "id,batch_id,session_id,device_id,sensor_type,timestamp,quality_flag,values",
    );
    expect(res.text).toContain("batch-102");
  });

  it("neutralizes a quality_flag that looks like a spreadsheet formula in CSV export", async () => {
    const { app } = buildTestApp();
    const { device, session } = await setupDeviceAndSession(app);
    await request(app)
      .post("/sync/batches")
      .send({
        batchId: "batch-103",
        deviceId: device.id,
        sessionId: session.id,
        readings: [validReading({ qualityFlag: "=cmd|'/c calc'!A1" })],
      });

    const res = await request(app).get(`/sessions/${session.id}/export`);
    const dataRow = res.text.split("\n")[1];

    expect(dataRow).not.toMatch(/,=cmd/);
    expect(dataRow).toContain("'=cmd");
  });
});
