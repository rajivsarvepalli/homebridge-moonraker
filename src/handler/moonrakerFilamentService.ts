import { Service, Characteristic } from 'homebridge';
import type { CharacteristicValue } from 'homebridge';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from './moonrakerPluginService';
import { isPrintJobActive, isTerminalPrintState, PrintState, PrinterStateSnapshot } from '../model/printerState';
import { clamp } from '../util/math';

const STORAGE_FILE = 'moonraker-filament.json';

interface FilamentTotals {
  [printerId: string]: number;
}

/**
 * Optional filament-remaining metric.
 *
 * Moonraker reports the current job's filament usage in millimeters.  When
 * `filamentSpoolLengthMm` is configured, the plugin accumulates completed job
 * usage across restarts and exposes the remaining spool percentage as a
 * HomeKit Battery service.  A reset switch is provided for replacing a spool.
 */
export class MoonrakerFilamentService extends MoonrakerPluginService {
  public service: Service | undefined;
  Characteristic: typeof Characteristic;

  private readonly printerId!: string;
  private readonly spoolLengthMm!: number;
  private readonly storagePath!: string;
  private totalUsedMm!: number;
  private previousPrintState: PrintState = 'unknown';

  constructor(context: MoonrakerPluginServiceContext) {
    super(context);

    const { accessory, platform, config } = context;
    this.Characteristic = platform.Characteristic;
    if (!config.filamentSpoolLengthMm) {
      this.service = undefined;
      return;
    }

    this.printerId = config.id ?? config.name;
    this.spoolLengthMm = config.filamentSpoolLengthMm;
    this.storagePath = join(context.platform.api.user.storagePath(), STORAGE_FILE);
    this.totalUsedMm = this.loadTotalUsedMm();
    this.previousPrintState = context.printerState.snapshot.printState;

    const serviceName = 'Filament Remaining';
    const service = accessory.getService(serviceName)
      || accessory.addService(platform.Service.Battery, serviceName, serviceName);

    service.getCharacteristic(this.Characteristic.Name)
      .onGet(() => serviceName);
    service.getCharacteristic(this.Characteristic.BatteryLevel)
      .onGet(this.remainingPercent.bind(this));
    service.getCharacteristic(this.Characteristic.StatusLowBattery)
      .onGet(() => this.remainingPercent() <= 10
        ? this.Characteristic.StatusLowBattery.BATTERY_LEVEL_LOW
        : this.Characteristic.StatusLowBattery.BATTERY_LEVEL_NORMAL);

    const resetName = 'Reset Filament Remaining';
    const resetService = accessory.getService(resetName)
      || accessory.addService(platform.Service.Switch, resetName, resetName);
    resetService.getCharacteristic(this.Characteristic.Name)
      .onGet(() => resetName);
    resetService.getCharacteristic(this.Characteristic.On)
      .onGet(() => false)
      .onSet(this.handleReset.bind(this));

    this.service = service;
    this.updateCharacteristic();

    context.printerState.subscribe(state => this.handleStateUpdate(state));
  }

  async handleReset(value: CharacteristicValue): Promise<boolean> {
    if (value) {
      this.totalUsedMm = 0;
      this.saveTotalUsedMm();
      this.updateCharacteristic();
    }

    return false;
  }

  handleStateUpdate(state: PrinterStateSnapshot) {
    const previous = this.previousPrintState;
    this.previousPrintState = state.printState;

    if (isPrintJobActive(previous) && isTerminalPrintState(state.printState)) {
      const used = state.filamentUsed;
      if (typeof used === 'number' && used > 0) {
        this.totalUsedMm += used;
        this.saveTotalUsedMm();
        this.updateCharacteristic();
      }
    }
  }

  remainingPercent(): number {
    return clamp(
      Math.round((1 - (this.totalUsedMm / this.spoolLengthMm)) * 100),
      0,
      100,
    );
  }

  private updateCharacteristic() {
    if (!this.service) {
      return;
    }

    this.service.updateCharacteristic(
      this.Characteristic.BatteryLevel, this.remainingPercent());
    this.service.updateCharacteristic(
      this.Characteristic.StatusLowBattery,
      this.remainingPercent() <= 10
        ? this.Characteristic.StatusLowBattery.BATTERY_LEVEL_LOW
        : this.Characteristic.StatusLowBattery.BATTERY_LEVEL_NORMAL,
    );
  }

  private loadTotalUsedMm(): number {
    try {
      if (!existsSync(this.storagePath)) {
        return 0;
      }
      const totals = JSON.parse(readFileSync(this.storagePath, 'utf8')) as FilamentTotals;
      const total = totals[this.printerId];
      return typeof total === 'number' ? total : 0;
    } catch {
      return 0;
    }
  }

  private saveTotalUsedMm() {
    try {
      const totals: FilamentTotals = {};
      if (existsSync(this.storagePath)) {
        try {
          Object.assign(totals, JSON.parse(readFileSync(this.storagePath, 'utf8')));
        } catch {
          // Start fresh if the persisted data is corrupt.
        }
      }
      totals[this.printerId] = this.totalUsedMm;
      writeFileSync(this.storagePath, JSON.stringify(totals, null, 2));
    } catch (error) {
      this.context.log.debug('Unable to persist filament usage: %O', error);
    }
  }
}
