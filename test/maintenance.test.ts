import type { MoonrakerClient } from 'moonraker-client';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { PrinterConfig } from '../src/model/config/printerConfig';
import { MoonrakerPluginServiceContext } from '../src/model/serviceContext';
import { MoonrakerMaintenanceService } from '../src/handler/moonrakerMaintenanceService';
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
  printJobs: [],
  nozzleLifetimeHours: 1,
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

describe('MoonrakerMaintenanceService', () => {
  let storagePath: string;

  beforeEach(() => {
    storagePath = mkdtempSync(join(tmpdir(), 'homebridge-moonraker-maintenance-'));
  });

  afterEach(() => {
    rmSync(storagePath, { recursive: true, force: true });
  });

  it('creates a FilterMaintenance service when a lifetime is configured', () => {
    const { context, services } = createTestContext(storagePath);
    new MoonrakerMaintenanceService(context);

    expect(services).toHaveLength(1);
    expect(services[0].serviceClass).toBe(Service.FilterMaintenance);
    expect(services[0].name).toBe('Nozzle Maintenance');
  });

  it('does not create a service without a configured lifetime', () => {
    const { context, services } = createTestContext(storagePath, {
      ...printerConfig,
      nozzleLifetimeHours: undefined,
    });
    new MoonrakerMaintenanceService(context);

    expect(services).toHaveLength(0);
  });

  it('accumulates completed print time and updates nozzle life', () => {
    const { context, state, services } = createTestContext(storagePath);
    new MoonrakerMaintenanceService(context);
    state.update({ printState: 'printing', printDuration: 0 });
    state.update({ printState: 'complete', printDuration: 1800 });
    expect(characteristicValue(services[0], Characteristic.FilterLifeLevel)).toBe(50);
    expect(characteristicValue(services[0], Characteristic.FilterChangeIndication))
      .toBe(Characteristic.FilterChangeIndication.FILTER_OK);
  });

  it('does not count the same completed job twice', () => {
    const { context, state, services } = createTestContext(storagePath);
    new MoonrakerMaintenanceService(context);

    state.update({ printState: 'printing', printDuration: 0 });
    state.update({ printState: 'complete', printDuration: 1800 });
    state.update({ printState: 'complete', printDuration: 1800 });

    expect(characteristicValue(services[0], Characteristic.FilterLifeLevel)).toBe(50);
  });

  it('marks maintenance due and persists totals across instances', async () => {
    const first = createTestContext(storagePath);
    const service = new MoonrakerMaintenanceService(first.context);
    first.state.update({ printState: 'printing', printDuration: 0 });
    first.state.update({ printState: 'complete', printDuration: 3600 });

    expect(characteristicValue(first.services[0], Characteristic.FilterChangeIndication))
      .toBe(Characteristic.FilterChangeIndication.CHANGE_FILTER);

    const second = createTestContext(storagePath);
    new MoonrakerMaintenanceService(second.context);
    expect(characteristicValue(second.services[0], Characteristic.FilterLifeLevel)).toBe(0);

    await service.handleResetFilter(true);
    expect(characteristicValue(first.services[0], Characteristic.FilterLifeLevel)).toBe(100);
  });

  it('ignores non-terminal and externally initialized states', () => {
    const { context, state, services } = createTestContext(storagePath);
    new MoonrakerMaintenanceService(context);

    state.update({ printState: 'printing', printDuration: 1000 });
    state.update({ printState: 'paused', printDuration: 1000 });
    expect(characteristicValue(services[0], Characteristic.FilterLifeLevel)).toBe(100);
  });
});
