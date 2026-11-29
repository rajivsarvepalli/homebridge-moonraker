import { Logger, PlatformAccessory } from 'homebridge';
import { MoonrakerClient } from 'moonraker-client';
import { PrinterConfig } from '../model/config/printerConfig';
import { Feature } from '../model/config/config';
import { MoonrakerThermostatService, ThermostatType } from '../handler/moonrakerThermostatService';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from '../handler/moonrakerPluginService';
import { HomebridgeMoonrakerPlatform } from '../platform';
import { MoonrakerProgressService } from '../handler/moonrakerProgressSensor';
import { MoonrakerPrintControlsService } from '../handler/moonrakerPrintControls';
import { MoonrakerNotificationService } from '../handler/moonrakerNotificationService';
import { MoonrakerTemperatureService } from '../handler/moonrakerTemperatureService';
import { PrinterStateService } from '../handler/printerStateService';
import { MoonrakerPreheatPresetService } from '../handler/moonrakerPreheatPresetService';
import { MoonrakerPrintJobService } from '../handler/moonrakerPrintJobService';
import { MoonrakerEmergencyStopService } from '../handler/moonrakerEmergencyStopService';

export class MoonrakerPrinterAccessory {
  services: MoonrakerPluginService[] = [];

  constructor(
    private readonly platform: HomebridgeMoonrakerPlatform,
    private readonly accessory: PlatformAccessory,
    private readonly log: Logger,
    private readonly config: PrinterConfig,
    private readonly features: Feature[],
    private readonly device: MoonrakerClient) {

    const accessoryInfoService = this.accessory.getService(this.platform.Service.AccessoryInformation)
    || this.accessory.addService(this.platform.Service.AccessoryInformation);

    accessoryInfoService
      .setCharacteristic(this.platform.Characteristic.Manufacturer, config.manufacturer ?? 'Moonraker')
      .setCharacteristic(this.platform.Characteristic.Model, config.model ?? '3d Printer')
      .setCharacteristic(this.platform.Characteristic.SerialNumber, config.serialNumber ?? 'Unknown');

    this.removeLegacyServices();

    const printerState = new PrinterStateService(this.log, this.device, this.config);

    const context: MoonrakerPluginServiceContext = {
      log: this.log,
      accessory: this.accessory,
      config: this.config,
      features: this.features,
      device: this.device,
      platform: this.platform,
      printerState,
    };

    if (this.hasFeature(Feature.BedThermostat)) {
      this.services.push(new MoonrakerThermostatService(ThermostatType.BedHeater, Feature.BedThermostat, context));
    }

    if (this.hasFeature(Feature.ExtruderThermostat)) {
      this.services.push(new MoonrakerThermostatService(ThermostatType.Extruder, Feature.ExtruderThermostat, context));
    }

    if (this.hasFeature(Feature.PrintProgress)) {
      this.services.push(new MoonrakerProgressService(Feature.PrintProgress, context));
    }

    if (this.hasFeature(Feature.PrintingControls)) {
      this.services.push(new MoonrakerPrintControlsService(Feature.PrintingControls, context));
    }

    if (this.hasFeature(Feature.PreheatPresets)) {
      this.services.push(new MoonrakerPreheatPresetService(context));
    }

    if (this.hasFeature(Feature.PrintJobs)) {
      this.services.push(new MoonrakerPrintJobService(context));
    }

    if (this.config.enableEmergencyStop) {
      this.services.push(new MoonrakerEmergencyStopService(context));
    }

    if (this.hasFeature(Feature.Notifications)) {
      this.services.push(new MoonrakerNotificationService(Feature.Notifications, context));
    }

    if (this.hasFeature(Feature.TemperatureSensors)) {
      this.services.push(new MoonrakerTemperatureService(context));
    }
  }

  private hasFeature(feature: Feature) {
    return this.features.includes(feature);
  }

  /**
   * Removes services from older plugin versions that were replaced by the
   * split progress/control model.  Accessories are cached by Homebridge, so
   * without this cleanup users would keep seeing stale, unmanaged services.
   */
  private removeLegacyServices() {
    const legacyLight = this.accessory.getService('Print Controls');
    if (legacyLight?.testCharacteristic(this.platform.Characteristic.Brightness)) {
      this.accessory.removeService(legacyLight);
    }

    const legacyHumidity = this.accessory.getService('Print Progress Humidity Sensor');
    if (legacyHumidity?.testCharacteristic(this.platform.Characteristic.CurrentRelativeHumidity)) {
      this.accessory.removeService(legacyHumidity);
    }
  }
}