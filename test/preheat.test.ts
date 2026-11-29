import type { MoonrakerClient } from 'moonraker-client';

import { PrinterConfig } from '../src/model/config/printerConfig';
import { MoonrakerPluginServiceContext } from '../src/model/serviceContext';
import { MoonrakerPreheatPresetService } from '../src/handler/moonrakerPreheatPresetService';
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
  maxBedHeaterTemp: 120,
  maxExtruderHeaterTemp: 300,
  allowCancelPrint: true,
  enableEmergencyStop: false,
  filamentSwitchSensors: [],
  contactSensors: [],
  maxChamberHeaterTemp: 100,
  autoDetectFeatures: true,
  humiditySensors: [],
  printJobs: [],
  preheatPresets: [
    { name: 'PLA', bedTemperature: 65, extruderTemperature: 210 },
    { name: 'High', bedTemperature: 150, extruderTemperature: 250 },
  ],
};

function createTestContext(config: PrinterConfig = printerConfig): {
  context: MoonrakerPluginServiceContext;
  state: MockPrinterState;
  services: ReturnType<typeof createMockAccessory>['services'];
  device: {
    setBedTemperature: jest.Mock;
    setExtruderTemperature: jest.Mock;
    sendGcode: jest.Mock;
  };
} {
  const { accessory, services } = createMockAccessory();
  const state = createMockPrinterState({ printState: 'idle', online: true });
  const device = {
    setBedTemperature: jest.fn().mockResolvedValue(true),
    setExtruderTemperature: jest.fn().mockResolvedValue(true),
    sendGcode: jest.fn().mockResolvedValue(true),
  };

  const context = {
    log: createLogger(),
    config,
    accessory,
    features: [],
    device: device as unknown as MoonrakerClient,
    printerState: state as never,
    platform: { Service, Characteristic },
  } as unknown as MoonrakerPluginServiceContext;

  return { context, state, services, device };
}

describe('MoonrakerPreheatPresetService', () => {
  it('creates a switch for each configured preset', () => {
    const { context, services } = createTestContext();
    new MoonrakerPreheatPresetService(context);

    expect(services.map(service => service.serviceClass)).toEqual([
      Service.Switch,
      Service.Switch,
    ]);
    expect(services.map(service => service.name)).toEqual(['Preheat PLA', 'Preheat High']);
  });

  it('applies bed and extruder targets and resets the switch', async () => {
    const { context, services, device } = createTestContext();
    const service = new MoonrakerPreheatPresetService(context);

    await service.handleSet(
      { name: 'PLA', bedTemperature: 65, extruderTemperature: 210 },
      services[0] as never,
      true,
    );

    expect(device.setBedTemperature).toHaveBeenCalledWith(65);
    expect(device.setExtruderTemperature).toHaveBeenCalledWith(210);
    expect(characteristicValue(services[0], Characteristic.On)).toBe(false);
  });

  it('clamps targets to the configured heater limits', async () => {
    const { context, services, device } = createTestContext();
    const service = new MoonrakerPreheatPresetService(context);

    await service.handleSet(
      { name: 'High', bedTemperature: 150, extruderTemperature: 250 },
      services[1] as never,
      true,
    );

    expect(device.setBedTemperature).toHaveBeenCalledWith(120);
    expect(device.setExtruderTemperature).toHaveBeenCalledWith(250);
  });

  it('applies chamber preheat when a chamber heater is configured', async () => {
    const config = {
      ...printerConfig,
      chamberHeaterName: 'heater_generic chamber',
      preheatPresets: [{ name: 'Chamber', chamberTemperature: 55 }],
    };
    const { context, services, device } = createTestContext(config);
    const service = new MoonrakerPreheatPresetService(context);

    await service.handleSet(
      { name: 'Chamber', chamberTemperature: 55 },
      services[0] as never,
      true,
    );

    expect(device.sendGcode).toHaveBeenCalledWith(
      'SET_HEATER_TEMPERATURE HEATER=heater_generic chamber TARGET=55',
    );
  });

  it('refuses to preheat while a print is active', async () => {
    const { context, state, services, device } = createTestContext();
    const service = new MoonrakerPreheatPresetService(context);
    state.update({ printState: 'printing' });

    await service.handleSet(
      { name: 'PLA', bedTemperature: 65 },
      services[0] as never,
      true,
    );

    expect(device.setBedTemperature).not.toHaveBeenCalled();
    expect(characteristicValue(services[0], Characteristic.On)).toBe(false);
  });

  it('does nothing when preheat presets are not configured', () => {
    const { context, services } = createTestContext({
      ...printerConfig,
      preheatPresets: [],
      humiditySensors: [],
    });
    new MoonrakerPreheatPresetService(context);

    expect(services).toHaveLength(0);
  });
});
