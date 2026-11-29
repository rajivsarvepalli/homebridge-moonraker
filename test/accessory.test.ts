import type { MoonrakerClient } from 'moonraker-client';

import { PrinterConfig } from '../src/model/config/printerConfig';
import { Feature } from '../src/model/config/config';
import { MoonrakerPrinterAccessory } from '../src/accessories/printerAccessory';
import { HomebridgeMoonrakerPlatform } from '../src/platform';
import type { MockService } from './mocks';
import {
  Characteristic,
  Service,
  createLogger,
  createMockAccessory,
  characteristicValue,
} from './mocks';

function createPrinterConfig(overrides: Partial<PrinterConfig> = {}): PrinterConfig {
  return {
    moonrakerUrl: 'http://printer.local',
    name: 'Test Printer',
    temperatureSensors: [],
    maxBedHeaterTemp: 120,
    maxExtruderHeaterTemp: 300,
    allowCancelPrint: true,
    enableEmergencyStop: false,
    filamentSwitchSensors: [],
    contactSensors: [],
    preheatPresets: [],
    humiditySensors: [],
    printJobs: [],
    maxChamberHeaterTemp: 100,
    autoDetectFeatures: true,
    ...overrides,
  };
}

function createDevice(): MoonrakerClient {
  return {
    subscribeToPrinterObjectStatusWithListener: jest.fn(),
    getPrintProgress: jest.fn().mockResolvedValue(0),
    cancelPrint: jest.fn().mockResolvedValue(true),
    pausePrint: jest.fn().mockResolvedValue(true),
    resumePrint: jest.fn().mockResolvedValue(true),
    httpRequest: jest.fn().mockResolvedValue({ data: {} }),
    websocketClient: { addEventListener: jest.fn() },
  } as unknown as MoonrakerClient;
}

function createPlatform(accessory: ReturnType<typeof createMockAccessory>['accessory']): HomebridgeMoonrakerPlatform {
  return {
    Service,
    Characteristic,
    accessories: [],
    config: {},
    log: createLogger(),
    api: {
      hap: { Service, Characteristic },
      platformAccessory: jest.fn(() => accessory),
      registerPlatformAccessories: jest.fn(),
      unregisterPlatformAccessories: jest.fn(),
    },
  } as unknown as HomebridgeMoonrakerPlatform;
}

describe('MoonrakerPrinterAccessory', () => {
  it('sets default accessory information characteristics', () => {
    const { accessory, services } = createMockAccessory();
    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      createLogger(),
      createPrinterConfig(),
      [],
      createDevice(),
    );

    expect(services[0].serviceClass).toBe(Service.AccessoryInformation);
    expect(characteristicValue(services[0], Characteristic.Manufacturer)).toBe('Moonraker');
    expect(characteristicValue(services[0], Characteristic.Model)).toBe('3d Printer');
    expect(characteristicValue(services[0], Characteristic.SerialNumber)).toBe('Unknown');
  });

  it('uses configured accessory information characteristics', () => {
    const { accessory, services } = createMockAccessory();
    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      createLogger(),
      createPrinterConfig({
        manufacturer: 'Voron',
        model: '2.4',
        serialNumber: 'V2.4-1234',
      }),
      [],
      createDevice(),
    );

    expect(characteristicValue(services[0], Characteristic.Manufacturer)).toBe('Voron');
    expect(characteristicValue(services[0], Characteristic.Model)).toBe('2.4');
    expect(characteristicValue(services[0], Characteristic.SerialNumber)).toBe('V2.4-1234');
  });

  it('creates a service for every enabled feature', () => {
    const { accessory, services } = createMockAccessory();
    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      createLogger(),
      createPrinterConfig({
        temperatureSensors: [
          { name: 'Chamber', moonrakerName: 'chamber', minTemp: 0, maxTemp: 100 },
        ],
      }),
      [
        Feature.BedThermostat,
        Feature.ExtruderThermostat,
        Feature.PrintProgress,
        Feature.PrintingControls,
        Feature.Notifications,
        Feature.TemperatureSensors,
      ],
      createDevice(),
    );

    expect(services.map(service => service.serviceClass)).toEqual([
      Service.AccessoryInformation,
      Service.Thermostat,
      Service.Thermostat,
      Service.Battery,
      Service.Switch,
      Service.Switch,
      Service.ContactSensor,
      Service.ContactSensor,
      Service.ContactSensor,
      Service.ContactSensor,
      Service.ContactSensor,
      Service.TemperatureSensor,
    ]);
    expect(services.slice(1).map(service => service.name)).toEqual([
      'Bed Thermostat',
      'Extruder Thermostat',
      'Print Progress',
      'Print Controls',
      'Print Controls Cancel',
      'Print Complete',
      'Print Paused',
      'Print Canceled',
      'Print Error',
      'Printer Offline',
      'Chamber',
    ]);
  });

  it('removes replaced services left in the Homebridge accessory cache', () => {
    const { accessory, services } = createMockAccessory();
    (accessory as unknown as { addService: (serviceClass: unknown, name: string) => unknown })
      .addService(Service.Lightbulb, 'Print Controls');
    (accessory as unknown as { addService: (serviceClass: unknown, name: string) => unknown })
      .addService(Service.HumiditySensor, 'Print Progress Humidity Sensor');

    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      createLogger(),
      createPrinterConfig(),
      [],
      createDevice(),
    );

    expect(services.map(service => service.name)).not.toContain('Print Controls');
    expect(services.map(service => service.name)).not.toContain('Print Progress Humidity Sensor');
  });

  it('creates humidity sensors when configured', () => {
    const { accessory, services } = createMockAccessory();
    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      createLogger(),
      createPrinterConfig({
        humiditySensors: [{
          name: 'Chamber Humidity',
          moonrakerName: 'bme280 chamber',
          field: 'humidity',
        }],
      }),
      [Feature.HumiditySensors],
      createDevice(),
    );

    expect(services.map(service => service.serviceClass)).toEqual([
      Service.AccessoryInformation,
      Service.HumiditySensor,
    ]);
  });

  it('does not create feature services when no features are enabled', () => {
    const { accessory, services } = createMockAccessory();
    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      createLogger(),
      createPrinterConfig(),
      [],
      createDevice(),
    );

    expect(services.map(service => service.serviceClass)).toEqual([
      Service.AccessoryInformation,
    ]);
  });

  it('creates a chamber thermostat when configured', () => {
    const { accessory, services } = createMockAccessory();
    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      createLogger(),
      createPrinterConfig({
        chamberHeaterName: 'heater_generic chamber',
      }),
      [Feature.ChamberThermostat],
      createDevice(),
    );

    expect(services.map(service => service.serviceClass)).toEqual([
      Service.AccessoryInformation,
      Service.Thermostat,
    ]);
  });

  it('warns instead of creating a chamber thermostat without a heater name', () => {
    const { accessory, services } = createMockAccessory();
    const log = createLogger();
    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      log,
      createPrinterConfig(),
      [Feature.ChamberThermostat],
      createDevice(),
    );

    expect(services.map(service => service.serviceClass)).toEqual([
      Service.AccessoryInformation,
    ]);
    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining('chamberHeaterName is not configured'),
      'Test Printer',
    );
  });

  it('populates firmware metadata when printer info is available', async () => {
    const { accessory, services } = createMockAccessory();
    const device = createDevice();
    const httpRequest = (device as unknown as { httpRequest: jest.Mock }).httpRequest;
    httpRequest.mockImplementation((request: { url: string }) => {
      if (request.url === '/server/info') {
        return Promise.resolve({ data: { result: { moonraker_version: '0.9.0' } } });
      }
      return Promise.resolve({ data: { result: { klipper_version: '0.12.0' } } });
    });

    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      createLogger(),
      createPrinterConfig(),
      [],
      device,
    );
    await new Promise(resolve => setImmediate(resolve));

    expect(characteristicValue(services[0], Characteristic.FirmwareRevision))
      .toBe('Moonraker 0.9.0 / Klipper 0.12.0');
  });

  it('creates action services for preheat presets, print jobs, and emergency stop', () => {
    const { accessory, services } = createMockAccessory();
    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      createLogger(),
      createPrinterConfig({
        enableEmergencyStop: true,
        preheatPresets: [
          { name: 'PLA', bedTemperature: 60, extruderTemperature: 210 },
        ],
        printJobs: [
          { name: 'Benchy', filename: 'benchy.gcode' },
        ],
      }),
      [Feature.PreheatPresets, Feature.PrintJobs],
      createDevice(),
    );

    expect(services.map(service => service.serviceClass)).toEqual([
      'AccessoryInformation',
      Service.Switch,
      Service.Switch,
      Service.Switch,
    ]);
    expect(services.slice(1).map(service => service.name)).toEqual([
      'Preheat PLA',
      'Start Benchy',
      'Emergency Stop',
    ]);
  });

  it('enables only the services for explicitly requested features', () => {
    const { accessory, services } = createMockAccessory();
    new MoonrakerPrinterAccessory(
      createPlatform(accessory),
      accessory,
      createLogger(),
      createPrinterConfig(),
      [Feature.PrintProgress],
      createDevice(),
    );

    expect(services.map(service => service.serviceClass)).toEqual([
      Service.AccessoryInformation,
      Service.Battery,
    ]);

    const progressService = services[1] as unknown as MockService;
    expect(progressService.name).toBe(Feature.PrintProgress);
  });
});
