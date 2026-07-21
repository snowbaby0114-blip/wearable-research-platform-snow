import type { Batch, Device, Session, SensorReading } from "./types.js";

export interface Db {
  devices: Map<string, Device>;
  sessions: Map<string, Session>;
  batches: Map<string, Batch>;
  readingsBySession: Map<string, SensorReading[]>;
  nextReadingId: number;
}

export function createDb(): Db {
  return {
    devices: new Map(),
    sessions: new Map(),
    batches: new Map(),
    readingsBySession: new Map(),
    nextReadingId: 1,
  };
}
