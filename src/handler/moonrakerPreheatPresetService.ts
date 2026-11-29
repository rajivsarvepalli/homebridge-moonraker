import { Service, Characteristic } from 'homebridge';
import type { CharacteristicValue } from 'homebridge';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from './moonrakerPluginService';
import { PreheatPreset } from '../model/config/printerConfig';
import { handleError } from '../util/exceptionHandler';
import { clamp } from '../util/math';

/**
 * HomeKit switches for configured preheat profiles (PLA, PETG, etc.).
 *
 * Each switch is momentary: turning it on applies the configured heater
 * targets and then resets to Off.  Preheat is ignored while a print is active
 * so an automation cannot accidentally change temperatures mid-print.
 */
export class MoonrakerPreheatPresetService extends MoonrakerPluginService {
  public service: Service | undefined;
  Characteristic: typeof Characteristic;

  private readonly switches: Service[] = [];

  constructor(context: MoonrakerPluginServiceContext) {
    super(context);

    const { accessory, platform, config, log } = context;
    this.Characteristic = platform.Characteristic;

    if (config.preheatPresets.length === 0) {
      log.warn('Preheat Presets is enabled but no preheatPresets are configured for %s',
        config.name);
      this.service = undefined;
      return;
    }

    for (const preset of config.preheatPresets) {
      const serviceName = `Preheat ${preset.name}`;
      const service = accessory.getService(serviceName)
        || accessory.addService(platform.Service.Switch, serviceName, serviceName);

      service.getCharacteristic(this.Characteristic.Name)
        .onGet(() => serviceName);
      service.getCharacteristic(this.Characteristic.On)
        .onGet(() => false)
        .onSet(value => this.handleSet(preset, service, value));

      this.switches.push(service);
    }

    this.service = this.switches[0];
  }

  async handleSet(
    preset: PreheatPreset,
    service: Service,
    value: CharacteristicValue,
  ): Promise<boolean> {
    if (value) {
      const printState = this.context.printerState.snapshot.printState;
      if (printState === 'printing' || printState === 'paused') {
        this.context.log.warn('Ignoring preheat preset %s while printer is %s',
          preset.name, printState);
      } else {
        await this.applyPreset(preset);
      }
    }

    // A momentary action should never remain On.
    service.updateCharacteristic(this.Characteristic.On, false);
    return false;
  }

  private async applyPreset(preset: PreheatPreset) {
    const { device, config, log, printerState } = this.context;
    const results: boolean[] = [];

    if (preset.bedTemperature !== undefined) {
      const bedTemperature = clamp(preset.bedTemperature, 1, config.maxBedHeaterTemp);
      results.push(await device.setBedTemperature(bedTemperature)
        .catch(handleError(log, config.moonrakerUrl, false)));
    }

    if (preset.extruderTemperature !== undefined) {
      const extruderTemperature = clamp(preset.extruderTemperature, 1, config.maxExtruderHeaterTemp);
      results.push(await device.setExtruderTemperature(extruderTemperature)
        .catch(handleError(log, config.moonrakerUrl, false)));
    }

    if (preset.chamberTemperature !== undefined) {
      if (!config.chamberHeaterName) {
        log.warn('Skipping chamber preheat for preset %s: chamberHeaterName is not configured',
          preset.name);
      } else {
        const chamberTemperature = clamp(preset.chamberTemperature, 1, config.maxChamberHeaterTemp);
        results.push(await device.sendGcode(
          `SET_HEATER_TEMPERATURE HEATER=${config.chamberHeaterName} TARGET=${chamberTemperature}`)
          .catch(handleError(log, config.moonrakerUrl, false)));
      }
    }

    if (results.some(result => !result)) {
      log.warn('One or more heater commands failed for preheat preset %s (state: %s)',
        preset.name, printerState.snapshot.printState);
    }
  }
}
