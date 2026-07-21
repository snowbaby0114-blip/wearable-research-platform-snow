import { describe, expect, it } from "vitest";
import request from "supertest";
import { buildTestApp } from "./helpers.js";

describe("cross-cutting request handling", () => {
  it("returns a structured 404 for an unknown route", async () => {
    const { app } = buildTestApp();

    const res = await request(app).get("/not-a-real-route");

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("NOT_FOUND");
  });

  it("returns 422 for a syntactically invalid JSON body", async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post("/devices")
      .set("Content-Type", "application/json")
      .send("{not valid json");

    expect(res.status).toBe(422);
    expect(res.body.code).toBe("INVALID_JSON");
  });

  it("returns 413, not a generic 500, when the request body exceeds the size limit", async () => {
    const { app } = buildTestApp();
    const oversized = "x".repeat(6 * 1024 * 1024);

    const res = await request(app)
      .post("/sync/batches")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ batchId: oversized }));

    expect(res.status).toBe(413);
  });
});
