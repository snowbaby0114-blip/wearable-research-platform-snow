import type { SensorReading } from "../types.js";

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
const NEEDS_QUOTING = /[",\r\n]/;

const escapeCsvField = (value: string): string => {
  const safe = FORMULA_TRIGGER.test(value) ? `'${value}` : value;
  return NEEDS_QUOTING.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function readingsToCsv(readings: SensorReading[]): string {
  const header = [
    "id",
    "batch_id",
    "session_id",
    "device_id",
    "sensor_type",
    "timestamp",
    "quality_flag",
    "values",
  ];

  const rows = readings.map((r) =>
    [
      String(r.id),
      r.batchId,
      r.sessionId,
      r.deviceId,
      r.sensorType,
      r.timestamp,
      r.qualityFlag ?? "",
      JSON.stringify(r.values),
    ]
      .map(escapeCsvField)
      .join(","),
  );

  return [header.join(","), ...rows].join("\n") + "\n";
}
