import { Service, Characteristic } from 'homebridge';
import type { CharacteristicValue } from 'homebridge';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from './moonrakerPluginService';
import { isPrintJobActive, isTerminalPrintState, PrintState, PrinterStateSnapshot } from '../model/printerState';
import { clamp } from '../util/math';

const STORAGE_FILE = 'moonraker-maintenance.json';

interface MaintenanceTotals {
  [printerId: string]: number;
}

/**
 * Optional nozzle maintenance metric.
 *
 * HomeKit has no generic "print hours" characteristic, so this service uses
 * FilterMaintenance to represent the remaining nozzle life when the user
 * configures `nozzleLifetimeHours`.  Total print time is persisted in
 * Homebridge's user storage and updated when a print reaches a terminal state.
 */
export class MoonrakerMaintenanceService extends MoonrakerPluginService {
  public service: Service | undefined;
  Characteristic: typeof Characteristic;

  private readonly printerId!: string;
  private readonly lifetimeHours!: number;
  private readonly storagePath!: string;
  private totalSeconds!: number;
  private previousPrintState: PrintState = 'unknown';

  constructor(context: MoonrakerPluginServiceContext) {
    super(context);

    const { accessory, platform, config } = context;
    this.Characteristic = platform.Characteristic;
    const lifetimeHours = config.nozzleLifetimeHours;
    if (!lifetimeHours) {
      this.service = undefined;
      return;
    }

    this.lifetimeHours = lifetimeHours;
    this.printerId = config.id ?? config.name;
    this.storagePath = join(
      context.platform.api.user.storagePath(),
      STORAGE_FILE,
    );
    this.totalSeconds = this.loadTotalSeconds();
    this.previousPrintState = context.printerState.snapshot.printState;

    const serviceName = 'Nozzle Maintenance';
    const service = accessory.getService(serviceName)
      || accessory.addService(platform.Service.FilterMaintenance, serviceName, serviceName);

    service.getCharacteristic(this.Characteristic.Name)
      .onGet(() => serviceName);
    service.getCharacteristic(this.Characteristic.FilterChangeIndication)
      .onGet(() => this.remainingPercent() <= 0
        ? this.Characteristic.FilterChangeIndication.CHANGE_FILTER
        : this.Characteristic.FilterChangeIndication.FILTER_OK);
    service.getCharacteristic(this.Characteristic.FilterLifeLevel)
      .onGet(() => this.remainingPercent());

    const resetFilter = service.getCharacteristic(this.Characteristic.ResetFilterIndication);
    resetFilter.onSet(this.handleResetFilter.bind(this));

    this.service = service;
    this.updateCharacteristics();

    context.printerState.subscribe(state => this.handleStateUpdate(state));
  }

  async handleResetFilter(value: CharacteristicValue): Promise<boolean> {
    if (value) {
      this.totalSeconds = 0;
      this.saveTotalSeconds();
      this.updateCharacteristics();
    }

    return false;
  }

  handleStateUpdate(state: PrinterStateSnapshot) {
    const previous = this.previousPrintState;
    this.previousPrintState = state.printState;

    if (isPrintJobActive(previous) && isTerminalPrintState(state.printState)) {
      const duration = state.printDuration;
      if (typeof duration === 'number' && duration > 0) {
        this.totalSeconds += duration;
        this.saveTotalSeconds();
        this.updateCharacteristics();
      }
    }
  }

  private remainingPercent(): number {
    if (this.lifetimeHours <= 0) {
      return 0;
    }

    const lifetimeSeconds = this.lifetimeHours * 3600;
    return clamp(Math.round((1 - (this.totalSeconds / lifetimeSeconds)) * 100), 0, 100);
  }

  private updateCharacteristics() {
    if (!this.service) {
      return;
    }

    this.service.updateCharacteristic(
      this.Characteristic.FilterLifeLevel, this.remainingPercent());
    this.service.updateCharacteristic(
      this.Characteristic.FilterChangeIndication,
      this.remainingPercent() <= 0
        ? this.Characteristic.FilterChangeIndication.CHANGE_FILTER
        : this.Characteristic.FilterChangeIndication.FILTER_OK,
    );
  }

  private loadTotalSeconds(): number {
    try {
      if (!existsSync(this.storagePath)) {
        return 0;
      }
      const totals = JSON.parse(readFileSync(this.storagePath, 'utf8')) as MaintenanceTotals;
      const total = totals[this.printerId];
      return typeof total === 'number' ? total : 0;
    } catch {
      return 0;
    }
  }

  private saveTotalSeconds() {
    try {
      const totals: MaintenanceTotals = {};
      if (existsSync(this.storagePath)) {
        try {
          Object.assign(totals, JSON.parse(readFileSync(this.storagePath, 'utf8')));
        } catch {
          // Corrupt storage should not prevent the plugin from starting fresh.
        }
      }
      totals[this.printerId] = this.totalSeconds;
      mkdirSync(join(this.storagePath, '..'), { recursive: true });
      writeFileSync(this.storagePath, JSON.stringify(totals, null, 2));
    } catch (error) {
      this.context.log.debug('Unable to persist nozzle maintenance time: %O', error);
    }
  }
}
