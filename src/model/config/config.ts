import { PrinterObjectSchema } from './printerConfig';
import { z } from 'zod';
import { Feature } from './feature';

export { Feature };

export const ControlWebhookSchema = z.object({
  enabled: z.boolean().default(false),
  port: z.number().int().min(1024).max(65535).default(8585),
  bindAddress: z.string().min(1).max(255).default('127.0.0.1'),
  token: z.string().min(1).max(4096).optional(),
});

export const HomebridgeMoonrakerConfigSchema = z.object({
  features: z.array(z.nativeEnum(Feature)).nonempty(),
  printers: z.array(PrinterObjectSchema).nonempty(),
  controlWebhook: ControlWebhookSchema.optional(),
});

export type HomebridgeMoonrakerConfig = z.infer<typeof HomebridgeMoonrakerConfigSchema>;
export type ControlWebhookConfig = z.infer<typeof ControlWebhookSchema>;
