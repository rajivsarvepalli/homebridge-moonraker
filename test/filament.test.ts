import type { MoonrakerClient } from 'moonraker-client';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { PrinterConfig } from '../src/model/config/printerConfig';
import { MoonrakerPluginServiceContext } from '../src/model/serviceContext';
import { MoonrakerFilamentService } from '../src/handler/moonrakerFilamentService';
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
  id: 'test-printer',
  temperatureSensors: [],
  humiditySensors: [],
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
  filamentSpoolLengthMm: 1000,
};

function createTestContext(storagePath: string, config: PrinterConfig = printerConfig): {
  context: MoonrakerPluginServiceContext;
  state: MockPrinterState;
  services: ReturnType<typeof createMockAccessory>['services'];
} {
  const { accessory, services } = createMockAccessory();
  const state = createMockPrinterState({ printState: 'idle', online: true });

  const context = {
    log: createLogger(),
    config,
    accessory,
    features: [],
    device: {} as unknown as MoonrakerClient,
    printerState: state as never,
    platform: {
      Service,
      Characteristic,
      api: {
        user: {
          storagePath: () => storagePath,
        },
      },
    },
  } as unknown as MoonrakerPluginServiceContext;

  return { context, state, services };
}

describe('MoonrakerFilamentService', () => {
  let storagePath: string;

  beforeEach(() => {
    storagePath = mkdtempSync(join(tmpdir(), 'homebridge-moonraker-filament-'));
  });

  afterEach(() => {
    rmSync(storagePath, { recursive: true, force: true });
  });

  it('creates filament-remaining and reset services when configured', () => {
    const { context, services } = createTestContext(storagePath);
    new MoonrakerFilamentService(context);

    expect(services.map(service => service.serviceClass)).toEqual([
      Service.Battery,
      Service.Switch,
    ]);
    expect(services[0].name).toBe('Filament Remaining');
    expect(services[1].name).toBe('Reset Filament Remaining');
  });

  it('does not create services without a configured spool length', () => {
    const { context, services } = createTestContext(storagePath, {
      ...printerConfig,
      filamentSpoolLengthMm: undefined,
    });
    new MoonrakerFilamentService(context);

    expect(services).toHaveLength(0);
  });

  it('accumulates filament used and exposes remaining percentage', () => {
    const { context, state, services } = createTestContext(storagePath);
    new MoonrakerFilamentService(context);

    state.update({ printState: 'printing', filamentUsed: 0 });
    state.update({ printState: 'complete', filamentUsed: 250 });

    expect(characteristicValue(services[0], Characteristic.BatteryLevel)).toBe(75);
    expect(characteristicValue(services[0], Characteristic.StatusLowBattery))
      .toBe(Characteristic.StatusLowBattery.BATTERY_LEVEL_NORMAL);
  });

  it('persists usage across instances and marks low filament', () => {
    const first = createTestContext(storagePath);
    new MoonrakerFilamentService(first.context);
    first.state.update({ printState: 'printing', filamentUsed: 0 });
    first.state.update({ printState: 'complete', filamentUsed: 950 });

    expect(characteristicValue(first.services[0], Characteristic.BatteryLevel)).toBe(5);
    expect(characteristicValue(first.services[0], Characteristic.StatusLowBattery))
      .toBe(Characteristic.StatusLowBattery.BATTERY_LEVEL_LOW);

    const second = createTestContext(storagePath);
    new MoonrakerFilamentService(second.context);
    expect(characteristicValue(second.services[0], Characteristic.BatteryLevel)).toBe(5);
  });

  it('resets the filament counter', async () => {
    const { context, state, services } = createTestContext(storagePath);
    const service = new MoonrakerFilamentService(context);
    state.update({ printState: 'printing', filamentUsed: 0 });
    state.update({ printState: 'complete', filamentUsed: 500 });

    await service.handleReset(true);

    expect(characteristicValue(services[0], Characteristic.BatteryLevel)).toBe(100);
  });

  it('clamps remaining filament to zero when over budget', () => {
    const { context, state, services } = createTestContext(storagePath);
    new MoonrakerFilamentService(context);

    state.update({ printState: 'printing', filamentUsed: 0 });
    state.update({ printState: 'complete', filamentUsed: 2000 });

    expect(characteristicValue(services[0], Characteristic.BatteryLevel)).toBe(0);
  });
});
