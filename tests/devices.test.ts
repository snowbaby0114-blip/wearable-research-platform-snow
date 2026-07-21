import { describe, expect, it } from "vitest";
import request from "supertest";
import { buildTestApp, validDevicePayload } from "./helpers.js";

describe("device registration", () => {
  it("registers a device and returns it with a generated id", async () => {
    const { app } = buildTestApp();

    const res = await request(app).post("/devices").send(validDevicePayload());

    expect(res.status).toBe(201);
    expect(res.body.id).toMatch(/^dev_/);
    expect(res.body.status).toBe("registered");
    expect(res.body.supportedSensors).toEqual(["imu", "ppg", "temperature"]);
  });

  it("accepts a caller-supplied device id (serial number)", async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post("/devices")
      .send(validDevicePayload({ id: "ring-serial-0001" }));

    expect(res.status).toBe(201);
    expect(res.body.id).toBe("ring-serial-0001");
  });

  it("rejects malformed device payloads", async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post("/devices")
      .send({ firmwareVersion: "1.0.0" });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe("INVALID_DEVICE_PAYLOAD");
  });

  it("rejects an unsupported sensor module", async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post("/devices")
      .send(validDevicePayload({ supportedSensors: ["imu", "not-a-sensor"] }));

    expect(res.status).toBe(422);
  });

  it("retrieves a registered device by id", async () => {
    const { app } = buildTestApp();
    const created = await request(app).post("/devices").send(validDevicePayload({ id: "dev-abc" }));

    const res = await request(app).get(`/devices/${created.body.id}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe("dev-abc");
  });

  it("returns 404 for an unknown device", async () => {
    const { app } = buildTestApp();

    const res = await request(app).get("/devices/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("DEVICE_NOT_FOUND");
  });

  it("rejects re-registering the same device id as a conflict, not a validation error", async () => {
    const { app } = buildTestApp();
    await request(app).post("/devices").send(validDevicePayload({ id: "dev-dup" }));

    const res = await request(app).post("/devices").send(validDevicePayload({ id: "dev-dup" }));

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("DEVICE_EXISTS");
  });

  it("rejects a device id containing characters unsafe for identifiers", async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post("/devices")
      .send(validDevicePayload({ id: 'bad id"; drop table' }));

    expect(res.status).toBe(422);
    expect(res.body.code).toBe("INVALID_DEVICE_PAYLOAD");
  });

  it("rejects a supportedSensors list with duplicate entries", async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post("/devices")
      .send(validDevicePayload({ supportedSensors: ["imu", "ppg", "imu"] }));

    expect(res.status).toBe(422);
    expect(res.body.code).toBe("INVALID_DEVICE_PAYLOAD");
  });
});
