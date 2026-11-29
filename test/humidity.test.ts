import type { MoonrakerClient } from 'moonraker-client';

import { PrinterConfig } from '../src/model/config/printerConfig';
import { MoonrakerPluginServiceContext } from '../src/model/serviceContext';
import { MoonrakerHumidityService } from '../src/handler/moonrakerHumidityService';
import {
  Characteristic,
  Service,
  createLogger,
  createMockAccessory,
  createMockPrinterState,
  characteristicValue,
  MockPrinterState,
} from './mocks';

const printerConfig: PrinterConfig = {
  moonrakerUrl: 'http://printer.local',
  name: 'Test Printer',
  temperatureSensors: [],
  humiditySensors: [
    { name: 'Chamber Humidity', moonrakerName: 'bme280 chamber', field: 'humidity' },
  ],
  maxBedHeaterTemp: 120,
  maxExtruderHeaterTemp: 300,
  allowCancelPrint: true,
  enableEmergencyStop: false,
  filamentSwitchSensors: [],
  contactSensors: [],
  preheatPresets: [],
  printJobs: [],
  maxChamberHeaterTemp: 100,
  autoDetectFeatures: true,
};

function createTestContext(config: PrinterConfig = printerConfig): {
  context: MoonrakerPluginServiceContext;
  state: MockPrinterState;
  services: ReturnType<typeof createMockAccessory>['services'];
} {
  const { accessory, services } = createMockAccessory();
  const state = createMockPrinterState({ online: true });

  const context = {
    log: createLogger(),
    config,
    accessory,
    features: [],
    device: {} as unknown as MoonrakerClient,
    printerState: state as never,
    platform: { Service, Characteristic },
  } as unknown as MoonrakerPluginServiceContext;

  return { context, state, services };
}

describe('MoonrakerHumidityService', () => {
  it('creates a humidity sensor for each configured sensor', () => {
    const { context, state, services } = createTestContext();
    new MoonrakerHumidityService(context);

    expect(services).toHaveLength(1);
    expect(services[0].serviceClass).toBe(Service.HumiditySensor);
    expect(services[0].name).toBe('Chamber Humidity');
    expect(state.subscribe).toHaveBeenCalledWith(expect.any(Function));
  });

  it('updates humidity from shared state', () => {
    const { context, state, services } = createTestContext();
    new MoonrakerHumidityService(context);

    state.update({ humiditySensors: { 'bme280 chamber': 45 } });

    expect(characteristicValue(services[0], Characteristic.CurrentRelativeHumidity)).toBe(45);
  });

  it('clamps humidity to the HomeKit 0-100 range', () => {
    const { context, state, services } = createTestContext();
    new MoonrakerHumidityService(context);

    state.update({ humiditySensors: { 'bme280 chamber': 150 } });
    expect(characteristicValue(services[0], Characteristic.CurrentRelativeHumidity)).toBe(100);
  });

  it('does nothing when no humidity sensors are configured', () => {
    const { context, services } = createTestContext({
      ...printerConfig,
      humiditySensors: [],
    });
    new MoonrakerHumidityService(context);

    expect(services).toHaveLength(0);
  });
});
