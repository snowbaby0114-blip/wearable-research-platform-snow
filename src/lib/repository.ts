import type { Db } from "../db.js";
import type { Batch, Device, Session, SensorReading, SensorReadingInput, SensorType } from "../types.js";

export class Repository {
  constructor(private readonly db: Db) {}

  insertDevice(device: Device): void {
    this.db.devices.set(device.id, device);
  }

  getDevice(id: string): Device | undefined {
    return this.db.devices.get(id);
  }

  insertSession(session: Session): void {
    this.db.sessions.set(session.id, session);
  }

  getSession(id: string): Session | undefined {
    return this.db.sessions.get(id);
  }

  getBatch(id: string): Batch | undefined {
    return this.db.batches.get(id);
  }

  insertBatchWithReadings(batch: Batch, readings: SensorReadingInput[]): void {
    this.db.batches.set(batch.id, batch);

    let sessionReadings = this.db.readingsBySession.get(batch.sessionId);
    if (!sessionReadings) {
      sessionReadings = [];
      this.db.readingsBySession.set(batch.sessionId, sessionReadings);
    }

    const createdAt = new Date().toISOString();
    for (const reading of readings) {
      sessionReadings.push({
        id: this.db.nextReadingId++,
        batchId: batch.id,
        sessionId: batch.sessionId,
        deviceId: batch.deviceId,
        sensorType: reading.sensorType,
        timestamp: reading.timestamp,
        values: reading.values,
        qualityFlag: reading.qualityFlag ?? null,
        createdAt,
      });
    }
  }

  getReadingsForSession(sessionId: string, sensorType?: SensorType): SensorReading[] {
    const sessionReadings = this.db.readingsBySession.get(sessionId) ?? [];
    const scoped = sensorType ? sessionReadings.filter((r) => r.sensorType === sensorType) : sessionReadings.slice();
    return scoped.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }
}
