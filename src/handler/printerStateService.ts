import type { Logger } from 'homebridge';
import { MoonrakerClient, WebsocketEvent } from 'moonraker-client';
import { PrinterConfig } from '../model/config/printerConfig';
import { PLUGIN_NAME, PLUGIN_VERSION } from '../settings';
import {
  initialPrinterState,
  normalizePrintState,
  PrinterStateSnapshot,
  PrintState,
} from '../model/printerState';
import {
  getPrinterObject,
  getPrinterObjectStatus,
  PrinterObjectNotification,
} from '../model/printerObjectNotification';

export type PrinterStateListener = (state: PrinterStateSnapshot) => void;

export function filamentSwitchObjectName(sensorName: string): string {
  const trimmed = sensorName.trim();
  return trimmed.startsWith('filament_switch_sensor ')
    ? trimmed
    : `filament_switch_sensor ${trimmed}`;
}

export function temperatureSensorObjectName(sensorName: string): string {
  const trimmed = sensorName.trim();
  return trimmed.startsWith('temperature_sensor ')
    ? trimmed
    : `temperature_sensor ${trimmed}`;
}

/**
 * Owns the single websocket subscription for a printer and shares an immutable
 * snapshot with every HomeKit service.  Keeping this in one place avoids five
 * independent subscriptions per printer and makes state transitions consistent.
 */
export class PrinterStateService {
  private readonly listeners = new Set<PrinterStateListener>();
  private readonly subscriptions: Record<string, string[]>;
  private readonly unsubscribe: () => void;
  private state = initialPrinterState();

  constructor(
    private readonly log: Logger,
    private readonly device: MoonrakerClient,
    private readonly config: PrinterConfig,
  ) {
    this.subscriptions = {
      print_stats: ['state', 'filename', 'total_duration', 'print_duration', 'filament_used'],
      display_status: ['progress', 'message'],
      heater_bed: ['temperature', 'target'],
      extruder: ['temperature', 'target'],
    };

    for (const sensor of config.temperatureSensors) {
      this.subscriptions[temperatureSensorObjectName(sensor.moonrakerName)] = ['temperature'];
    }

    for (const sensor of config.humiditySensors) {
      const fields = this.subscriptions[sensor.moonrakerName] ?? [];
      if (!fields.includes(sensor.field)) {
        fields.push(sensor.field);
      }
      this.subscriptions[sensor.moonrakerName] = fields;
    }

    for (const sensorName of config.filamentSwitchSensors) {
      this.subscriptions[filamentSwitchObjectName(sensorName)] = ['filament_detected'];
    }

    if (config.chamberHeaterName) {
      this.subscriptions[config.chamberHeaterName] = ['temperature', 'target'];
    }

    for (const sensor of config.contactSensors) {
      const fields = this.subscriptions[sensor.moonrakerObject] ?? [];
      if (!fields.includes(sensor.field)) {
        fields.push(sensor.field);
      }
      this.subscriptions[sensor.moonrakerObject] = fields;
    }

    this.unsubscribe = device.subscribeToPrinterObjectStatusWithListener(
      this.subscriptions,
      this.handleNotification.bind(this),
    );

    device.websocketClient?.addEventListener?.(WebsocketEvent.open, this.handleOpen.bind(this));
    device.websocketClient?.addEventListener?.(WebsocketEvent.close, this.handleClose.bind(this));
  }

  get snapshot(): PrinterStateSnapshot {
    return this.state;
  }

  subscribe(listener: PrinterStateListener): () => void {
    this.listeners.add(listener);
    try {
      listener(this.state);
    } catch (error) {
      this.log.debug('Printer state listener failed: %O', error);
    }

    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    this.unsubscribe();
    this.listeners.clear();
  }

  private handleOpen(): void {
    this.update({
      ...this.state,
      online: true,
    });

    if (this.config.apiKey) {
      this.identifyConnection();
      // The client may have sent its subscriptions before authentication was
      // established.  Re-send them after identify so each reconnect can query
      // protected Moonraker objects.
      this.device.subscribeToPrinterObjectStatus?.(this.subscriptions);
    }
  }

  private identifyConnection(): void {
    this.device.sendWebsocketMessage?.('server.connection.identify', {
      client_name: PLUGIN_NAME,
      version: PLUGIN_VERSION,
      type: 'web',
      api_key: this.config.apiKey,
    });
  }

  private handleClose(): void {
    this.update({
      ...this.state,
      online: false,
    });
  }

  private handleNotification(event: PrinterObjectNotification): void {
    const status = getPrinterObjectStatus(event);
    if (!status) {
      return;
    }

    const patch: Partial<PrinterStateSnapshot> = {
      online: true,
    };

    if (status.print_stats) {
      if (status.print_stats.state !== undefined) {
        patch.printState = normalizePrintState(status.print_stats.state);
      }
      if (status.print_stats.filename !== undefined) {
        patch.filename = status.print_stats.filename;
      }
      if (typeof status.print_stats.total_duration === 'number') {
        patch.totalDuration = status.print_stats.total_duration;
      }
      if (typeof status.print_stats.print_duration === 'number') {
        patch.printDuration = status.print_stats.print_duration;
      }
      if (typeof status.print_stats.filament_used === 'number') {
        patch.filamentUsed = status.print_stats.filament_used;
      }
      if (status.print_stats.message !== undefined) {
        patch.message = status.print_stats.message;
      }
    }

    if (status.display_status) {
      if (typeof status.display_status.progress === 'number') {
        patch.progress = clampProgress(status.display_status.progress);
      }
      if (status.display_status.message !== undefined) {
        patch.message = status.display_status.message;
      }
    }

    const bed = status.heater_bed;
    if (bed && (typeof bed.temperature === 'number' || typeof bed.target === 'number')) {
      patch.bedHeater = {
        ...this.state.bedHeater,
        currentTemperature: typeof bed.temperature === 'number'
          ? bed.temperature : this.state.bedHeater.currentTemperature,
        targetTemperature: typeof bed.target === 'number'
          ? bed.target : this.state.bedHeater.targetTemperature,
      };
    }

    const extruder = status.extruder;
    if (extruder && (typeof extruder.temperature === 'number' || typeof extruder.target === 'number')) {
      patch.extruder = {
        ...this.state.extruder,
        currentTemperature: typeof extruder.temperature === 'number'
          ? extruder.temperature : this.state.extruder.currentTemperature,
        targetTemperature: typeof extruder.target === 'number'
          ? extruder.target : this.state.extruder.targetTemperature,
      };
    }

    if (this.config.temperatureSensors.length > 0) {
      const temperatures = { ...this.state.temperatureSensors };
      let updated = false;
      for (const sensor of this.config.temperatureSensors) {
        const value = getPrinterObject(
          status,
          temperatureSensorObjectName(sensor.moonrakerName),
        )?.temperature;
        if (typeof value === 'number') {
          temperatures[sensor.moonrakerName] = value;
          updated = true;
        }
      }
      if (updated) {
        patch.temperatureSensors = temperatures;
      }
    }

    if (this.config.humiditySensors.length > 0) {
      const humidities = { ...this.state.humiditySensors };
      let updated = false;
      for (const sensor of this.config.humiditySensors) {
        const value = getPrinterObject(status, sensor.moonrakerName)?.[sensor.field];
        if (typeof value === 'number') {
          humidities[sensor.moonrakerName] = value;
          updated = true;
        }
      }
      if (updated) {
        patch.humiditySensors = humidities;
      }
    }

    if (this.config.filamentSwitchSensors.length > 0) {
      const filamentSensors = { ...this.state.filamentSwitchSensors };
      let updated = false;
      for (const sensorName of this.config.filamentSwitchSensors) {
        const value = getPrinterObject(
          status,
          filamentSwitchObjectName(sensorName),
        )?.filament_detected;
        if (typeof value === 'boolean') {
          filamentSensors[sensorName] = value;
          updated = true;
        }
      }

      if (updated) {
        patch.filamentSwitchSensors = filamentSensors;
        patch.filamentOut = Object.values(filamentSensors).some(detected => !detected);
      }
    }

    if (this.config.chamberHeaterName) {
      const chamber = getPrinterObject(status, this.config.chamberHeaterName);
      if (chamber && (typeof chamber.temperature === 'number' || typeof chamber.target === 'number')) {
        patch.chamberHeater = {
          ...this.state.chamberHeater,
          currentTemperature: typeof chamber.temperature === 'number'
            ? chamber.temperature : this.state.chamberHeater.currentTemperature,
          targetTemperature: typeof chamber.target === 'number'
            ? chamber.target : this.state.chamberHeater.targetTemperature,
        };
      }
    }

    if (this.config.contactSensors.length > 0) {
      const contactSensors = { ...this.state.contactSensors };
      let updated = false;
      for (const sensor of this.config.contactSensors) {
        const value = getPrinterObject(status, sensor.moonrakerObject)?.[sensor.field];
        if (typeof value === 'boolean') {
          contactSensors[sensor.name] = value === sensor.activeWhenTrue;
          updated = true;
        } else if (typeof value === 'number') {
          contactSensors[sensor.name] = (value !== 0) === sensor.activeWhenTrue;
          updated = true;
        }
      }

      if (updated) {
        patch.contactSensors = contactSensors;
      }
    }

    this.update({
      ...this.state,
      ...patch,
    });
  }

  private update(nextState: PrinterStateSnapshot): void {
    this.state = nextState;
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(this.state);
      } catch (error) {
        this.log.debug('Printer state listener failed: %O', error);
      }
    }
  }
}

function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) {
    return 0;
  }

  return Math.min(1, Math.max(0, progress));
}

export function isPrintStateActive(state: PrintState): boolean {
  return state === 'printing' || state === 'paused';
}
