import { Logger, PlatformAccessory, Service } from 'homebridge';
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
import { MoonrakerMaintenanceService } from '../handler/moonrakerMaintenanceService';
import { MoonrakerHumidityService } from '../handler/moonrakerHumidityService';
import { MoonrakerFilamentService } from '../handler/moonrakerFilamentService';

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

    void this.updateDeviceInfo(accessoryInfoService);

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

    if (this.hasFeature(Feature.ChamberThermostat)) {
      if (this.config.chamberHeaterName) {
        this.services.push(new MoonrakerThermostatService(
          ThermostatType.ChamberHeater, Feature.ChamberThermostat, context));
      } else {
        this.log.warn('Chamber Thermostat is enabled but chamberHeaterName is not configured for %s',
          this.config.name);
      }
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

    if (this.config.nozzleLifetimeHours) {
      this.services.push(new MoonrakerMaintenanceService(context));
    }

    if (this.config.filamentSpoolLengthMm) {
      this.services.push(new MoonrakerFilamentService(context));
    }

    if (this.hasFeature(Feature.Notifications)) {
      this.services.push(new MoonrakerNotificationService(Feature.Notifications, context));
    }

    if (this.hasFeature(Feature.TemperatureSensors)) {
      this.services.push(new MoonrakerTemperatureService(context));
    }

    if (this.hasFeature(Feature.HumiditySensors)) {
      this.services.push(new MoonrakerHumidityService(context));
    }
  }

  private hasFeature(feature: Feature) {
    return this.features.includes(feature);
  }

  /**
   * Populates firmware metadata when Moonraker and Klipper expose it.  This is
   * best-effort and never blocks accessory registration.
   */
  private async updateDeviceInfo(service: Service | undefined) {
    try {
      const [serverInfo, printerInfo] = await Promise.all([
        this.device.httpRequest({ method: 'get', url: '/server/info' }),
        this.device.httpRequest({ method: 'get', url: '/printer/info' }),
      ]);

      const moonrakerVersion = serverInfo?.data?.result?.moonraker_version
        ?? serverInfo?.data?.moonraker_version;
      const klipperVersion = printerInfo?.data?.result?.klipper_version
        ?? printerInfo?.data?.klipper_version;

      const parts: string[] = [];
      if (typeof moonrakerVersion === 'string') {
        parts.push(`Moonraker ${moonrakerVersion}`);
      }
      if (typeof klipperVersion === 'string') {
        parts.push(`Klipper ${klipperVersion}`);
      }

      if (parts.length > 0 && service) {
        service.setCharacteristic(
          this.platform.Characteristic.FirmwareRevision, parts.join(' / '));
      }
    } catch (error) {
      this.log.debug('Unable to retrieve printer firmware information: %O', error);
    }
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