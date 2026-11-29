import { Service, Characteristic } from 'homebridge';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from './moonrakerPluginService';
import { clamp } from '../util/math';

/**
 * Exposes print progress as a read-only HomeKit battery percentage.
 *
 * A Battery service is used because HomeKit has no generic 0-100 percentage
 * characteristic.  The name clearly identifies it as print progress, and the
 * service has no writable "cancel" or "pause" semantics.  Progress arrives
 * through the shared websocket state service, so no extra polling or duplicate
 * subscriptions are needed.
 */
export class MoonrakerProgressService extends MoonrakerPluginService {
  public service: Service;
  Characteristic: typeof Characteristic;

  constructor(private readonly name: string, context: MoonrakerPluginServiceContext) {
    super(context);

    const { accessory, platform, printerState } = context;
    this.Characteristic = platform.Characteristic;

    const batteryService = accessory.getService(name)
      || accessory.addService(platform.Service.Battery, name, name);

    batteryService.getCharacteristic(this.Characteristic.Name)
      .onGet(this.handleNameGet.bind(this));
    batteryService.getCharacteristic(this.Characteristic.BatteryLevel)
      .onGet(this.handleCurrentPrintProgressGet.bind(this));
    batteryService.getCharacteristic(this.Characteristic.StatusLowBattery)
      .onGet(() => this.Characteristic.StatusLowBattery.BATTERY_LEVEL_NORMAL);

    this.service = batteryService;

    printerState.subscribe(state => {
      this.service.updateCharacteristic(
        this.Characteristic.BatteryLevel,
        this.toPercentage(state.progress),
      );
    });
  }

  async handleNameGet() {
    return this.name;
  }

  /**
   * Returns the current print progress as a 0-100 percentage.
   */
  async handleCurrentPrintProgressGet(): Promise<number> {
    return this.toPercentage(this.context.printerState.snapshot.progress);
  }

  private toPercentage(progress: number | undefined): number {
    if (progress === undefined || !Number.isFinite(progress)) {
      return 0;
    }

    return clamp(Math.round(progress * 100), 0, 100);
  }
}
