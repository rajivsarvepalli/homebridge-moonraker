import { Service, Characteristic } from 'homebridge';
import type { CharacteristicValue } from 'homebridge';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from './moonrakerPluginService';
import { handleError } from '../util/exceptionHandler';
import { clamp } from '../util/math';

export class MoonrakerTemperatureService extends MoonrakerPluginService {
  public service: Service | undefined;
  Characteristic: typeof Characteristic;

  constructor(context: MoonrakerPluginServiceContext) {
    super(context);

    const { accessory, platform, printerState } = context;
    this.Characteristic = platform.Characteristic;

    const services = context.config.temperatureSensors.map(({name, minTemp, maxTemp, moonrakerName}) => {
      const service = accessory.getService(name)
        || accessory.addService(platform.Service.TemperatureSensor, name, name);

      service.getCharacteristic(this.Characteristic.Name)
        .onGet(this.handleNameGet.bind(this, name));

      service.getCharacteristic(this.Characteristic.CurrentTemperature)
        .setProps({
          minValue: minTemp,
          maxValue: maxTemp,
        })
        .onGet(this.handleCurrentTemperatureGet.bind(this, moonrakerName, minTemp, maxTemp));

      return { service, minTemp, maxTemp, moonrakerName };
    });

    printerState.subscribe(state => {
      for (const { service, minTemp, maxTemp, moonrakerName } of services) {
        const temperature = state.temperatureSensors[moonrakerName];
        if (typeof temperature === 'number') {
          service.updateCharacteristic(
            this.Characteristic.CurrentTemperature,
            clamp(temperature, minTemp, maxTemp),
          );
        }
      }
    });

    this.service = undefined;
  }

  /**
   * Handle requests to get the current value of the "Current Temperature" characteristic
   */
  async handleCurrentTemperatureGet(sensorName: string, minTemp: number, maxTemp: number): Promise<CharacteristicValue> {
    this.context.log.debug('Triggered GET CurrentTemperature');

    const temperature = await this.context.device.getTemperatureForSensor(sensorName)
      .catch(handleError(this.context.log, this.context.config.moonrakerUrl, undefined));

    return clamp(temperature ?? 0, minTemp, maxTemp);
  }

  async handleNameGet(sensorName: string) {
    return sensorName;
  }
}
