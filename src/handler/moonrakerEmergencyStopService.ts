import { Service, Characteristic } from 'homebridge';
import type { CharacteristicValue } from 'homebridge';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from './moonrakerPluginService';
import { handleError } from '../util/exceptionHandler';

/**
 * Optional emergency stop switch.  It sends Klipper's M112 command and resets
 * immediately so it cannot be left in an ambiguous armed state.
 *
 * This is deliberately opt-in because M112 stops the printer abruptly.
 */
export class MoonrakerEmergencyStopService extends MoonrakerPluginService {
  public service: Service;
  Characteristic: typeof Characteristic;

  constructor(context: MoonrakerPluginServiceContext) {
    super(context);

    const { accessory, platform } = context;
    this.Characteristic = platform.Characteristic;
    const serviceName = 'Emergency Stop';
    const service = accessory.getService(serviceName)
      || accessory.addService(platform.Service.Switch, serviceName, serviceName);

    service.getCharacteristic(this.Characteristic.Name)
      .onGet(() => serviceName);
    service.getCharacteristic(this.Characteristic.On)
      .onGet(() => false)
      .onSet(this.handleSet.bind(this));

    this.service = service;
  }

  async handleSet(value: CharacteristicValue): Promise<boolean> {
    if (value) {
      await this.context.device.sendGcode('M112')
        .catch(handleError(this.context.log, this.context.config.moonrakerUrl, false));
    }

    this.service.updateCharacteristic(this.Characteristic.On, false);
    return false;
  }
}
