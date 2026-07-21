import { z } from "zod";
import { SENSOR_TYPES } from "./types.js";

export const sensorTypeSchema = z.enum(SENSOR_TYPES);

const identifier = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/,
      "must start with a letter or digit and contain only letters, digits, '_', '.', ':' or '-'",
    );

const uniqueSensorTypeArray = () =>
  z
    .array(sensorTypeSchema)
    .min(1)
    .refine((types) => new Set(types).size === types.length, {
      message: "must not list the same sensor type more than once",
    });

export const createDeviceSchema = z.object({
  id: identifier(3, 64).optional(),
  firmwareVersion: z.string().min(1).max(32),
  hardwareRevision: z.string().min(1).max(32),
  supportedSensors: uniqueSensorTypeArray(),
  status: z.enum(["registered", "active", "error"]).optional(),
});

export const createSessionSchema = z.object({
  id: identifier(3, 64).optional(),
  studyId: z.string().min(1).max(128),
  participantId: z.string().min(1).max(128),
  deviceId: identifier(1, 64),
  enabledSensors: uniqueSensorTypeArray(),
});

export const sensorReadingSchema = z.object({
  timestamp: z.string().datetime({ offset: true }),
  sensorType: sensorTypeSchema,
  values: z.record(z.string(), z.number()).refine((v) => Object.keys(v).length > 0, {
    message: "values must contain at least one numeric field",
  }),
  qualityFlag: z.string().max(64).nullable().optional(),
});

export const ingestBatchSchema = z.object({
  batchId: identifier(3, 128),
  deviceId: identifier(1, 64),
  sessionId: identifier(1, 64),
  readings: z.array(sensorReadingSchema).min(1).max(5000),
});

export type CreateDeviceInput = z.infer<typeof createDeviceSchema>;
export type CreateSessionInput = z.infer<typeof createSessionSchema>;
export type IngestBatchInput = z.infer<typeof ingestBatchSchema>;
