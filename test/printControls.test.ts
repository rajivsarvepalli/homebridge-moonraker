import type { MoonrakerClient } from 'moonraker-client';

import { PrinterConfig } from '../src/model/config/printerConfig';
import { PrinterStateSnapshot } from '../src/model/printerState';
import { MoonrakerPluginServiceContext } from '../src/model/serviceContext';
import { MoonrakerPrintControlsService } from '../src/handler/moonrakerPrintControls';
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
  preheatPresets: [],
  humiditySensors: [],
  printJobs: [],
  maxChamberHeaterTemp: 100,
  autoDetectFeatures: true,
};

function createTestContext(
  initialState: Partial<PrinterStateSnapshot> = {},
  config: PrinterConfig = printerConfig,
): {
  context: MoonrakerPluginServiceContext;
  state: MockPrinterState;
  device: {
    cancelPrint: jest.Mock;
    pausePrint: jest.Mock;
    resumePrint: jest.Mock;
  };
  services: ReturnType<typeof createMockAccessory>['services'];
} {
  const { accessory, services } = createMockAccessory();
  const state = createMockPrinterState({
    printState: 'printing',
    online: true,
    ...initialState,
  });
  const device = {
    cancelPrint: jest.fn().mockResolvedValue(true),
    pausePrint: jest.fn().mockResolvedValue(true),
    resumePrint: jest.fn().mockResolvedValue(true),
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

  return { context, state, device, services };
}

describe('MoonrakerPrintControlsService', () => {
  it('creates a print switch and an explicit cancel switch', () => {
    const { context, state, services } = createTestContext();
    new MoonrakerPrintControlsService('Print Controls', context);

    expect(services).toHaveLength(2);
    expect(services[0].serviceClass).toBe(Service.Switch);
    expect(services[0].name).toBe('Print Controls');
    expect(services[1].serviceClass).toBe(Service.Switch);
    expect(services[1].name).toBe('Print Controls Cancel');
    expect(state.subscribe).toHaveBeenCalledWith(expect.any(Function));
  });

  it('can disable remote cancellation', () => {
    const { context, services } = createTestContext({}, {
      ...printerConfig,
      allowCancelPrint: false,
    });
    new MoonrakerPrintControlsService('Print Controls', context);

    expect(services).toHaveLength(1);
    expect(services[0].serviceClass).toBe(Service.Switch);
  });

  it('reports On for printing and paused states', async () => {
    const { context, state } = createTestContext();
    const service = new MoonrakerPrintControlsService('Print Controls', context);

    expect(await service.handleOnGet()).toBe(true);

    state.update({ printState: 'paused' });
    expect(await service.handleOnGet()).toBe(true);

    state.update({ printState: 'idle' });
    expect(await service.handleOnGet()).toBe(false);
  });

  it('resumes a paused print when switched on', async () => {
    const { context, device } = createTestContext({ printState: 'paused' });
    const service = new MoonrakerPrintControlsService('Print Controls', context);

    await service.handleOnSet(true);

    expect(device.resumePrint).toHaveBeenCalledTimes(1);
    expect(device.pausePrint).not.toHaveBeenCalled();
  });

  it('pauses a printing job when switched off', async () => {
    const { context, device } = createTestContext({ printState: 'printing' });
    const service = new MoonrakerPrintControlsService('Print Controls', context);

    await service.handleOnSet(false);

    expect(device.pausePrint).toHaveBeenCalledTimes(1);
    expect(device.resumePrint).not.toHaveBeenCalled();
  });

  it('ignores resume and pause requests when no print is active', async () => {
    const { context, device } = createTestContext({ printState: 'idle' });
    const service = new MoonrakerPrintControlsService('Print Controls', context);

    expect(await service.handleOnSet(true)).toBe(false);
    expect(await service.handleOnSet(false)).toBe(false);
    expect(device.resumePrint).not.toHaveBeenCalled();
    expect(device.pausePrint).not.toHaveBeenCalled();
  });

  it('does not send duplicate pause or resume commands', async () => {
    const { context, device } = createTestContext({ printState: 'printing' });
    const service = new MoonrakerPrintControlsService('Print Controls', context);

    await service.handleOnSet(true);
    expect(device.resumePrint).not.toHaveBeenCalled();

    const paused = createTestContext({ printState: 'paused' });
    const pausedService = new MoonrakerPrintControlsService('Print Controls', paused.context);
    await pausedService.handleOnSet(false);
    expect(paused.device.pausePrint).not.toHaveBeenCalled();
  });

  it('cancels only through the explicit cancel switch and resets it', async () => {
    const { context, device, state, services } = createTestContext();
    const service = new MoonrakerPrintControlsService('Print Controls', context);

    expect(await service.handleCancelSet(true)).toBe(false);
    expect(device.cancelPrint).toHaveBeenCalledTimes(1);
    expect(characteristicValue(services[1], Characteristic.On)).toBe(false);

    state.update({ printState: 'idle' });
    await service.handleCancelSet(true);
    expect(device.cancelPrint).toHaveBeenCalledTimes(1);
  });

  it('updates the switch from printer state notifications', () => {
    const { context, state, services } = createTestContext({ printState: 'paused' });
    new MoonrakerPrintControlsService('Print Controls', context);

    state.update({ printState: 'printing' });
    expect(characteristicValue(services[0], Characteristic.On)).toBe(true);

    state.update({ printState: 'complete' });
    expect(characteristicValue(services[0], Characteristic.On)).toBe(false);
  });
});
