import { Service, Characteristic } from 'homebridge';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from './moonrakerPluginService';
import { clamp } from '../util/math';

/**
 * Exposes configured Klipper humidity sensors (for example a BME280 in an
 * enclosure) as HomeKit HumiditySensors.
 */
export class MoonrakerHumidityService extends MoonrakerPluginService {
  public service: Service | undefined;
  Characteristic: typeof Characteristic;

  constructor(context: MoonrakerPluginServiceContext) {
    super(context);

    const { accessory, platform, config, printerState } = context;
    this.Characteristic = platform.Characteristic;

    if (config.humiditySensors.length === 0) {
      this.service = undefined;
      return;
    }

    const services = config.humiditySensors.map(({ name, moonrakerName }) => {
      const service = accessory.getService(name)
        || accessory.addService(platform.Service.HumiditySensor, name, name);

      service.getCharacteristic(this.Characteristic.Name)
        .onGet(() => name);
      service.getCharacteristic(this.Characteristic.CurrentRelativeHumidity)
        .onGet(() => clamp(
          printerState.snapshot.humiditySensors[moonrakerName] ?? 0, 0, 100));

      return { service, moonrakerName };
    });

    printerState.subscribe(state => {
      for (const { service, moonrakerName } of services) {
        const humidity = state.humiditySensors[moonrakerName];
        if (typeof humidity === 'number') {
          service.updateCharacteristic(
            this.Characteristic.CurrentRelativeHumidity,
            clamp(humidity, 0, 100),
          );
        }
      }
    });

    this.service = services[0]?.service;
  }
}
