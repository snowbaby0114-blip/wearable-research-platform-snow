export const SENSOR_TYPES = ["imu", "ppg", "temperature", "eda", "spo2"] as const;

export type SensorType = (typeof SENSOR_TYPES)[number];

export type DeviceStatus = "registered" | "active" | "error";

export interface Device {
  id: string;
  firmwareVersion: string;
  hardwareRevision: string;
  supportedSensors: SensorType[];
  status: DeviceStatus;
  createdAt: string;
}

export interface Session {
  id: string;
  studyId: string;
  participantId: string;
  deviceId: string;
  enabledSensors: SensorType[];
  status: "active" | "completed";
  createdAt: string;
}

export interface SensorReadingInput {
  timestamp: string;
  sensorType: SensorType;
  values: Record<string, number>;
  qualityFlag?: string | null;
}

export interface SensorReading extends SensorReadingInput {
  id: number;
  batchId: string;
  sessionId: string;
  deviceId: string;
  createdAt: string;
}

export interface Batch {
  id: string;
  deviceId: string;
  sessionId: string;
  readingCount: number;
  receivedAt: string;
}
