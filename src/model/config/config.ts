import { PrinterObjectSchema } from './printerConfig';
import { z } from 'zod';
import { Feature } from './feature';

export { Feature };

export const HomebridgeMoonrakerConfigSchema = z.object({
  features: z.array(z.nativeEnum(Feature)).nonempty(),
  printers: z.array(PrinterObjectSchema).nonempty(),
});

export type HomebridgeMoonrakerConfig = z.infer<typeof HomebridgeMoonrakerConfigSchema>;