import type { MoonrakerClient } from 'moonraker-client';

import { PrinterConfig } from '../src/model/config/printerConfig';
import { MoonrakerPluginServiceContext } from '../src/model/serviceContext';
import { MoonrakerProgressService } from '../src/handler/moonrakerProgressSensor';
import {
  Characteristic,
  Service,
  createLogger,
  createMockAccessory,
  createMockPrinterState,
  characteristicValue,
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
  preheatPresets: [],
  humiditySensors: [],
  printJobs: [],
  maxChamberHeaterTemp: 100,
  autoDetectFeatures: true,
};

function createTestContext(): {
  context: MoonrakerPluginServiceContext;
  state: ReturnType<typeof createMockPrinterState>;
  services: ReturnType<typeof createMockAccessory>['services'];
} {
  const { accessory, services } = createMockAccessory();
  const state = createMockPrinterState({ progress: 0.5 });

  const context = {
    log: createLogger(),
    config: printerConfig,
    accessory,
    features: [],
    device: {} as unknown as MoonrakerClient,
    printerState: state as never,
    platform: { Service, Characteristic },
  } as unknown as MoonrakerPluginServiceContext;

  return { context, state, services };
}

describe('MoonrakerProgressService', () => {
  it('creates a single read-only battery service', () => {
    const { context, state, services } = createTestContext();
    new MoonrakerProgressService('Print Progress', context);

    expect(services).toHaveLength(1);
    expect(services[0].serviceClass).toBe(Service.Battery);
    expect(services[0].name).toBe('Print Progress');
    expect(state.subscribe).toHaveBeenCalledWith(expect.any(Function));
  });

  it('reports progress as a percentage', async () => {
    const { context } = createTestContext();
    const service = new MoonrakerProgressService('Print Progress', context);

    expect(await service.handleCurrentPrintProgressGet()).toBe(50);
  });

  it('clamps progress to the 0-100 range', async () => {
    const { context, state } = createTestContext();
    state.update({ progress: 1.5 });
    const service = new MoonrakerProgressService('Print Progress', context);

    expect(await service.handleCurrentPrintProgressGet()).toBe(100);
  });

  it('returns zero when progress is unavailable', async () => {
    const { context, state } = createTestContext();
    state.update({ progress: Number.NaN });
    const service = new MoonrakerProgressService('Print Progress', context);

    expect(await service.handleCurrentPrintProgressGet()).toBe(0);
  });

  it('updates the battery level from state notifications', () => {
    const { context, state, services } = createTestContext();
    new MoonrakerProgressService('Print Progress', context);

    state.update({ progress: 0.75 });

    expect(characteristicValue(services[0], Characteristic.BatteryLevel)).toBe(75);
  });
});
