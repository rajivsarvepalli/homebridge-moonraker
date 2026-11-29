/**
 * The print state values Klipper reports through the `print_stats` object.
 *
 * Klipper uses `standby` rather than `idle`, and accepts both `cancelled` and
 * the legacy `canceled` spelling.  Everything is normalized here so the rest
 * of the plugin can switch on a small, stable set of states.
 */
export type PrintState =
  | 'idle'
  | 'printing'
  | 'paused'
  | 'complete'
  | 'cancelled'
  | 'error'
  | 'unknown';

export interface HeaterState {
  currentTemperature: number;
  targetTemperature: number;
}

/**
 * Immutable snapshot of the printer state shared by all HomeKit services.
 */
export interface PrinterStateSnapshot {
  printState: PrintState;
  progress: number;
  filename?: string;
  message?: string;
  totalDuration?: number;
  printDuration?: number;
  filamentUsed?: number;
  bedHeater: HeaterState;
  extruder: HeaterState;
  chamberHeater: HeaterState;
  temperatureSensors: Record<string, number>;
  humiditySensors: Record<string, number>;
  filamentSwitchSensors: Record<string, boolean>;
  contactSensors: Record<string, boolean>;
  filamentOut: boolean;
  online: boolean;
}

export function initialPrinterState(): PrinterStateSnapshot {
  return {
    printState: 'unknown',
    progress: 0,
    bedHeater: {
      currentTemperature: 0,
      targetTemperature: 0,
    },
    extruder: {
      currentTemperature: 0,
      targetTemperature: 0,
    },
    chamberHeater: {
      currentTemperature: 0,
      targetTemperature: 0,
    },
    temperatureSensors: {},
    humiditySensors: {},
    filamentSwitchSensors: {},
    contactSensors: {},
    filamentOut: false,
    online: false,
  };
}

export function normalizePrintState(state: unknown): PrintState {
  if (typeof state !== 'string') {
    return 'unknown';
  }

  switch (state.toLowerCase()) {
    case 'standby':
    case 'idle':
      return 'idle';
    case 'printing':
      return 'printing';
    case 'paused':
      return 'paused';
    case 'complete':
    case 'completed':
      return 'complete';
    case 'cancelled':
    case 'canceled':
      return 'cancelled';
    case 'error':
      return 'error';
    default:
      return 'unknown';
  }
}

export function isPrintJobActive(state: PrintState): boolean {
  return state === 'printing' || state === 'paused';
}

export function isCompletedPrint(state: PrintState): boolean {
  return state === 'complete';
}

export function isTerminalPrintState(state: PrintState): boolean {
  return state === 'complete' || state === 'cancelled' || state === 'error';
}
