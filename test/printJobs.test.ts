import type { MoonrakerClient } from 'moonraker-client';

import { PrinterConfig } from '../src/model/config/printerConfig';
import { MoonrakerPluginServiceContext } from '../src/model/serviceContext';
import { MoonrakerPrintJobService } from '../src/handler/moonrakerPrintJobService';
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
  preheatPresets: [],
  humiditySensors: [],
  printJobs: [
    { name: 'Benchy', filename: 'benchy.gcode' },
    { name: 'Calibration', filename: 'calibration/cube.gcode' },
  ],
};

function createTestContext(
  initialPrintState: 'printing' | 'paused' | 'idle' | 'complete' = 'idle',
  config: PrinterConfig = printerConfig,
): {
  context: MoonrakerPluginServiceContext;
  state: MockPrinterState;
  services: ReturnType<typeof createMockAccessory>['services'];
  device: { printFile: jest.Mock };
} {
  const { accessory, services } = createMockAccessory();
  const state = createMockPrinterState({ printState: initialPrintState, online: true });
  const device = { printFile: jest.fn().mockResolvedValue(true) };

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

describe('MoonrakerPrintJobService', () => {
  it('creates a switch for each configured job', () => {
    const { context, services } = createTestContext();
    new MoonrakerPrintJobService(context);

    expect(services.map(service => service.serviceClass)).toEqual([
      Service.Switch,
      Service.Switch,
    ]);
    expect(services.map(service => service.name)).toEqual([
      'Start Benchy',
      'Start Calibration',
    ]);
  });

  it('starts the configured file and resets the switch', async () => {
    const { context, services, device } = createTestContext();
    const service = new MoonrakerPrintJobService(context);

    await service.handleSet(
      { name: 'Benchy', filename: 'benchy.gcode' },
      services[0] as never,
      true,
    );

    expect(device.printFile).toHaveBeenCalledWith('benchy.gcode');
    expect(characteristicValue(services[0], Characteristic.On)).toBe(false);
  });

  it('allows starting after a completed print', async () => {
    const { context, services, device } = createTestContext('complete');
    const service = new MoonrakerPrintJobService(context);

    await service.handleSet(
      { name: 'Benchy', filename: 'benchy.gcode' },
      services[0] as never,
      true,
    );

    expect(device.printFile).toHaveBeenCalledWith('benchy.gcode');
  });

  it('refuses to start while a print is active', async () => {
    const { context, services, device } = createTestContext('printing');
    const service = new MoonrakerPrintJobService(context);

    await service.handleSet(
      { name: 'Benchy', filename: 'benchy.gcode' },
      services[0] as never,
      true,
    );

    expect(device.printFile).not.toHaveBeenCalled();
    expect(characteristicValue(services[0], Characteristic.On)).toBe(false);
  });

  it('does nothing when no print jobs are configured', () => {
    const { context, services } = createTestContext('idle', {
      ...printerConfig,
      printJobs: [],
    });
    new MoonrakerPrintJobService(context);

    expect(services).toHaveLength(0);
  });
});
