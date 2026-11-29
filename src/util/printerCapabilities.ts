import type { MoonrakerClient } from 'moonraker-client';
import { Feature } from '../model/config/feature';

interface MoonrakerObjectsResponse {
  result?: {
    objects?: unknown;
  };
  objects?: unknown;
}

/**
 * Fetches the list of Klipper objects exposed by Moonraker.  Detection is
 * best-effort: offline printers, older Moonraker versions, and auth errors
 * simply fall back to the configured feature list.
 */
export async function getPrinterObjects(
  device: MoonrakerClient,
  timeoutMs = 2000,
): Promise<string[] | undefined> {
  let timeout: ReturnType<typeof setTimeout> | undefined;

  try {
    const response = await Promise.race([
      device.httpRequest({
        method: 'get',
        url: '/printer/objects/list',
      }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Printer object list request timed out')), timeoutMs);
      }),
    ]);

    const body = response?.data as MoonrakerObjectsResponse | undefined;
    const objects = body?.result?.objects ?? body?.objects;
    if (!Array.isArray(objects)) {
      return undefined;
    }

    return objects.filter((object): object is string => typeof object === 'string');
  } catch {
    return undefined;
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

const FEATURE_OBJECTS: Partial<Record<Feature, readonly string[]>> = {
  [Feature.BedThermostat]: ['heater_bed'],
  [Feature.ExtruderThermostat]: ['extruder'],
  [Feature.PrintProgress]: ['display_status'],
  [Feature.PrintingControls]: ['print_stats'],
  [Feature.Notifications]: ['print_stats'],
};

/**
 * Removes features that cannot work because Moonraker reports no matching
 * printer object.  If detection failed, the configured features are preserved.
 */
export function filterAvailableFeatures(
  features: readonly Feature[],
  objects: readonly string[] | undefined,
): Feature[] {
  if (!objects) {
    return Array.from(features);
  }

  return features.filter(feature => {
    const required = FEATURE_OBJECTS[feature] ?? [];
    return required.every(objectName => objects.includes(objectName));
  });
}
