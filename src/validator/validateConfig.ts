import { PrinterConfig } from '../model/config/printerConfig';

export function isUniquePrinterNames(printerConfigs: PrinterConfig[]) {
  const printerNames = printerConfigs.map(printerConfig => {
    return printerConfig.name;
  });

  return new Set(printerNames).size === printerConfigs.length;
}

/**
 * Accessories are keyed by UUID, which is derived from the printer's stable
 * `id` when provided, otherwise from the display name.  Both the names shown in
 * Apple Home and the effective identifiers must be unique.
 */
export function isUniquePrinterIdentifiers(printerConfigs: PrinterConfig[]) {
  const identifiers = printerConfigs.map(printerConfig => {
    return printerConfig.id ?? printerConfig.name;
  });

  return new Set(identifiers).size === printerConfigs.length;
}
