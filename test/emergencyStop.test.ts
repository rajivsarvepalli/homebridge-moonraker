import type { MoonrakerClient } from 'moonraker-client';

import { PrinterConfig } from '../src/model/config/printerConfig';
import { MoonrakerPluginServiceContext } from '../src/model/serviceContext';
import { MoonrakerEmergencyStopService } from '../src/handler/moonrakerEmergencyStopService';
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
  enableEmergencyStop: true,
  filamentSwitchSensors: [],
  contactSensors: [],
  maxChamberHeaterTemp: 100,
  autoDetectFeatures: true,
  preheatPresets: [],
  humiditySensors: [],
  printJobs: [],
};

function createTestContext(): {
  context: MoonrakerPluginServiceContext;
  services: ReturnType<typeof createMockAccessory>['services'];
  device: { sendGcode: jest.Mock };
} {
  const { accessory, services } = createMockAccessory();
  const state = createMockPrinterState({ printState: 'printing', online: true });
  const device = { sendGcode: jest.fn().mockResolvedValue(true) };

  const context = {
    log: createLogger(),
    config: printerConfig,
    accessory,
    features: [],
    device: device as unknown as MoonrakerClient,
    printerState: state as never,
    platform: { Service, Characteristic },
  } as unknown as MoonrakerPluginServiceContext;

  return { context, services, device };
}

describe('MoonrakerEmergencyStopService', () => {
  it('creates an emergency stop switch', () => {
    const { context, services } = createTestContext();
    new MoonrakerEmergencyStopService(context);

    expect(services).toHaveLength(1);
    expect(services[0].serviceClass).toBe(Service.Switch);
    expect(services[0].name).toBe('Emergency Stop');
  });

  it('sends M112 and resets the switch', async () => {
    const { context, services, device } = createTestContext();
    const service = new MoonrakerEmergencyStopService(context);

    await service.handleSet(true);

    expect(device.sendGcode).toHaveBeenCalledWith('M112');
    expect(characteristicValue(services[0], Characteristic.On)).toBe(false);
  });

  it('does nothing when the switch is turned off', async () => {
    const { context, device } = createTestContext();
    const service = new MoonrakerEmergencyStopService(context);

    await service.handleSet(false);

    expect(device.sendGcode).not.toHaveBeenCalled();
  });
});
