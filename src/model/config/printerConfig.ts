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
  manufacturer: z.string().min(1).max(255).optional(),
  model: z.string().min(1).max(255).optional(),
  serialNumber: z.string().min(1).max(255).optional(),
  maxBedHeaterTemp: z.number().gt(1).lt(500).int().default(120),
  maxExtruderHeaterTemp: z.number().gt(1).lt(1000).int().default(300),
  allowCancelPrint: z.boolean().default(true),
  filamentSwitchSensors: z.array(z.string().min(1).max(255)).default([]),
});

export type PrinterConfig = z.infer<typeof PrinterObjectSchema>;
export type TemperatureSensor = z.infer<typeof TemperatureSensorSchema>;