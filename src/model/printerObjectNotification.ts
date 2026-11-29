/**
 * Minimal shape of a Moonraker / Klipper `notify_status_update` event.
 *
 * The moonraker-client library does not re-export this type from its package
 * entrypoint, so the plugin keeps a local copy. `objectNotification` is
 * intentionally typed as `unknown` because its shape depends on the objects
 * that were subscribed to.
 */
export interface PrinterObjectNotification {
  eventTime?: number;
  objectNotification?: unknown;
}

/**
 * A partial view of the printer objects used by this plugin.
 *
 * Klipper object names may contain spaces (for example
 * `temperature_sensor chamber`), so arbitrary objects are accessed through
 * the index signature and narrowed at the point of use.
 */
export interface PrinterObjectStatus {
  print_stats?: {
    state?: string;
    filename?: string;
    total_duration?: number;
    print_duration?: number;
    filament_used?: number;
    message?: string;
    info?: {
      total_layer?: number | null;
      current_layer?: number | null;
    };
  };
  display_status?: {
    progress?: number;
    message?: string;
  };
  extruder?: {
    target?: number;
    temperature?: number;
  };
  heater_bed?: {
    target?: number;
    temperature?: number;
  };
  [objectName: string]: unknown;
}

export function getPrinterObjectStatus(event: PrinterObjectNotification | undefined): PrinterObjectStatus | undefined {
  return event?.objectNotification as PrinterObjectStatus | undefined;
}

export function getPrinterObject(
  status: PrinterObjectStatus | undefined,
  objectName: string,
): Record<string, unknown> | undefined {
  const value = status?.[objectName];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }

  return value as Record<string, unknown>;
}
