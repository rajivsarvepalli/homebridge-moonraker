import { Service, Characteristic } from 'homebridge';
import type { CharacteristicValue } from 'homebridge';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from './moonrakerPluginService';
import { handleError } from '../util/exceptionHandler';
import { isPrintJobActive } from '../model/printerState';

/**
 * Print controls are deliberately split from print progress:
 *
 * - The "Print Controls" switch toggles pause/resume. Turning it on resumes a
 *   paused print, and turning it off pauses a running print.
 * - The "Cancel Print" switch is a momentary, explicit action. It is never
 *   triggered by changing a light's brightness, so ordinary HomeKit scenes
 *   cannot accidentally cancel a print.
 *
 * Both actions are guarded by the cached print state.  A failed or no-op
 * action restores the switch to the actual printer state.
 */
export class MoonrakerPrintControlsService extends MoonrakerPluginService {
  public service: Service;
  Characteristic: typeof Characteristic;

  private readonly cancelService?: Service;

  constructor(private readonly name: string, context: MoonrakerPluginServiceContext) {
    super(context);

    const { accessory, platform, printerState, config } = context;
    this.Characteristic = platform.Characteristic;

    const service = accessory.getService(name)
      || accessory.addService(platform.Service.Switch, name, name);

    service.getCharacteristic(this.Characteristic.Name)
      .onGet(this.handleNameGet.bind(this));
    service.getCharacteristic(this.Characteristic.On)
      .onGet(this.handleOnGet.bind(this))
      .onSet(this.handleOnSet.bind(this));

    this.service = service;

    if (config.allowCancelPrint) {
      const cancelName = `${name} Cancel`;
      const cancelService = accessory.getService(cancelName)
        || accessory.addService(platform.Service.Switch, cancelName, cancelName);

      cancelService.getCharacteristic(this.Characteristic.Name)
        .onGet(() => cancelName);
      cancelService.getCharacteristic(this.Characteristic.On)
        .onGet(() => false)
        .onSet(this.handleCancelSet.bind(this));

      this.cancelService = cancelService;
    }

    // Seed HomeKit with the current state and update it on every printer
    // notification.  Only printing and paused represent an active print job.
    printerState.subscribe(state => {
      this.service.updateCharacteristic(
        this.Characteristic.On, isPrintJobActive(state.printState));
    });
  }

  async handleNameGet() {
    return this.name;
  }

  async handleOnGet(): Promise<boolean> {
    return isPrintJobActive(this.context.printerState.snapshot.printState);
  }

  async handleOnSet(value: CharacteristicValue): Promise<boolean> {
    const desired = Boolean(value);
    const current = this.context.printerState.snapshot.printState;

    if (desired) {
      if (current === 'paused') {
        await this.context.device.resumePrint()
          .catch(handleError(this.context.log, this.context.config.moonrakerUrl, false));
      } else if (current !== 'printing') {
        this.context.log.debug('Ignoring resume request because printer is in state: %s', current);
      }
    } else if (current === 'printing') {
      await this.context.device.pausePrint()
        .catch(handleError(this.context.log, this.context.config.moonrakerUrl, false));
    } else if (current !== 'paused') {
      this.context.log.debug('Ignoring pause request because printer is in state: %s', current);
    }

    const actual = isPrintJobActive(this.context.printerState.snapshot.printState);
    this.service.updateCharacteristic(this.Characteristic.On, actual);
    return actual;
  }

  async handleCancelSet(value: CharacteristicValue): Promise<boolean> {
    if (value) {
      const current = this.context.printerState.snapshot.printState;
      if (isPrintJobActive(current)) {
        await this.context.device.cancelPrint()
          .catch(handleError(this.context.log, this.context.config.moonrakerUrl, false));
      } else {
        this.context.log.debug('Ignoring cancel request because printer is in state: %s', current);
      }
    }

    // This is a momentary action; it must always return to Off so it can be
    // pressed again and so it cannot be left in an ambiguous "cancel is on"
    // state after the command has been sent.
    this.cancelService?.updateCharacteristic(this.Characteristic.On, false);
    return false;
  }
}
