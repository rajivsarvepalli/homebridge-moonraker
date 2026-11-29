import { z } from 'zod';
import { Feature } from './feature';

const TemperatureSensorSchema = z.object({
  name: z.string().min(1).max(255),
  moonrakerName: z.string().min(1).max(255),
  minTemp: z.number().gt(-1000).lt(1000).int(),
  maxTemp: z.number().gt(-1000).lt(1000).int(),
}).refine(sensor => sensor.maxTemp > sensor.minTemp, {
  message: 'maxTemp must be greater than minTemp',
});

const HumiditySensorSchema = z.object({
  name: z.string().min(1).max(255),
  moonrakerName: z.string().min(1).max(255),
  field: z.string().min(1).max(255).default('humidity'),
});

const FileNameSchema = z.string().min(1).max(255).refine((value) => {
  return !value.startsWith('/') && !value.split('/').includes('..');
}, {
  message: 'filename must be relative and must not contain path traversal segments',
});

export const PreheatPresetSchema = z.object({
  name: z.string().min(1).max(255),
  bedTemperature: z.number().gt(0).lt(500).optional(),
  extruderTemperature: z.number().gt(0).lt(1000).optional(),
  chamberTemperature: z.number().gt(0).lt(1000).optional(),
}).refine(preset => {
  return preset.bedTemperature !== undefined
    || preset.extruderTemperature !== undefined
    || preset.chamberTemperature !== undefined;
}, {
  message: 'preheat preset must specify at least one temperature',
});

export const PrintJobSchema = z.object({
  name: z.string().min(1).max(255),
  filename: FileNameSchema,
});

export const ContactSensorSchema = z.object({
  name: z.string().min(1).max(255),
  moonrakerObject: z.string().min(1).max(255),
  field: z.string().min(1).max(255).default('filament_detected'),
  activeWhenTrue: z.boolean().default(true),
});

export const PrinterObjectSchema = z.object({
  moonrakerUrl: z.string().url(),
  name: z.string().min(1).max(255),
  id: z.string().min(1).max(255).optional(),
  features: z.array(z.nativeEnum(Feature)).optional(),
  notifyCameraToRecordUrl:  z.string().url().optional(),
  apiKey: z.string().min(1).max(2048).optional(),
  caCertificatePem: z.string().min(1).max(16384).optional(),
  autoDetectFeatures: z.boolean().default(true),
  // Features are opt-in, so every feature-specific setting is optional and
  // falls back to a sensible default when the feature is disabled.
  temperatureSensors: z.array(TemperatureSensorSchema).default([]),
  humiditySensors: z.array(HumiditySensorSchema).default([]),
  manufacturer: z.string().min(1).max(255).optional(),
  model: z.string().min(1).max(255).optional(),
  serialNumber: z.string().min(1).max(255).optional(),
  maxBedHeaterTemp: z.number().gt(1).lt(500).int().default(120),
  maxExtruderHeaterTemp: z.number().gt(1).lt(1000).int().default(300),
  allowCancelPrint: z.boolean().default(true),
  enableEmergencyStop: z.boolean().default(false),
  filamentSwitchSensors: z.array(z.string().min(1).max(255)).default([]),
  contactSensors: z.array(ContactSensorSchema).default([]),
  preheatPresets: z.array(PreheatPresetSchema).default([]),
  printJobs: z.array(PrintJobSchema).default([]),
  chamberHeaterName: z.string().min(1).max(255).optional(),
  maxChamberHeaterTemp: z.number().gt(1).lt(1000).int().default(100),
  nozzleLifetimeHours: z.number().gt(0).max(100000).optional(),
  filamentSpoolLengthMm: z.number().gt(0).max(1000000).optional(),
});

export type PrinterConfig = z.infer<typeof PrinterObjectSchema>;
export type TemperatureSensor = z.infer<typeof TemperatureSensorSchema>;export type PreheatPreset = z.infer<typeof PreheatPresetSchema>;
export type PrintJob = z.infer<typeof PrintJobSchema>;
export type ContactSensorConfig = z.infer<typeof ContactSensorSchema>;
export type HumiditySensorConfig = z.infer<typeof HumiditySensorSchema>;
