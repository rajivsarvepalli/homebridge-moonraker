import type { API, Logger, PlatformConfig } from 'homebridge';
import { MoonrakerClient } from 'moonraker-client';

import { HomebridgeMoonrakerPlatform } from '../src/platform';
import { PLATFORM_NAME, PLUGIN_NAME } from '../src/settings';
import { Feature } from '../src/model/config/config';
import { verifyDeviceConnection } from '../src/util/verifyDevice';
import {
  Characteristic,
  Service,
  createLogger,
  createMockAccessory,
  type MockAccessory,
} from './mocks';

jest.mock('moonraker-client', () => ({
  WebsocketEvent: { open: 'open', close: 'close' },
  MoonrakerClient: jest.fn((config: { moonrakerUrl: string }) => ({
    config,
    subscribeToPrinterObjectStatusWithListener: jest.fn(),
    httpRequest: jest.fn().mockResolvedValue({
      data: {
        result: {
          objects: ['print_stats', 'display_status', 'heater_bed', 'extruder'],
        },
      },
    }),
    close: jest.fn(),
    websocketClient: { close: jest.fn(), addEventListener: jest.fn() },
  })),
}));

const MockMoonrakerClient = MoonrakerClient as unknown as jest.Mock;

jest.mock('../src/util/verifyDevice', () => ({
  verifyDeviceConnection: jest.fn().mockResolvedValue(true),
}));

const mockVerifyDeviceConnection = verifyDeviceConnection as jest.Mock;

interface TestPlatform {
  api: {
    hap: {
      Service: typeof Service;
      Characteristic: typeof Characteristic;
      uuid: { generate: jest.Mock };
    };
    platformAccessory: jest.Mock;
    registerPlatformAccessories: jest.Mock;
    unregisterPlatformAccessories: jest.Mock;
    on: jest.Mock;
  };
  log: Logger;
  createdAccessories: MockAccessory[];
}

function createTestApi(): TestPlatform {
  const createdAccessories: MockAccessory[] = [];
  const api: TestPlatform['api'] = {
    hap: {
      Service,
      Characteristic,
      uuid: {
        generate: jest.fn((name: string) => `uuid-${name}`),
      },
    },
    platformAccessory: jest.fn((displayName: string, uuid: string) => {
      const created = createMockAccessory(displayName, uuid);
      createdAccessories.push(created);
      return created.accessory;
    }),
    registerPlatformAccessories: jest.fn(),
    unregisterPlatformAccessories: jest.fn(),
    on: jest.fn(),
  };

  return {
    api,
    log: createLogger(),
    createdAccessories,
  };
}

function createConfig(
  printers: PrinterConfigInput[],
  features: Feature[] = [Feature.TemperatureSensors],
  controlWebhook?: Record<string, unknown>,
): PlatformConfig {
  return {
    platform: 'homebridge-moonraker',
    features,
    printers,
    controlWebhook,
  } as unknown as PlatformConfig;
}

interface PrinterConfigInput {
  moonrakerUrl: string;
  name: string;
  id?: string;
  features?: Feature[];
  apiKey?: string;
  caCertificatePem?: string;
  autoDetectFeatures?: boolean;
}

function didFinishLaunching(api: TestPlatform['api']): () => void {
  const handler = api.on.mock.calls.find(([event]) => event === 'didFinishLaunching')?.[1];
  if (!handler) {
    throw new Error('didFinishLaunching handler was not registered');
  }
  return handler;
}

function shutdown(api: TestPlatform['api']): () => void {
  const handler = api.on.mock.calls.find(([event]) => event === 'shutdown')?.[1];
  if (!handler) {
    throw new Error('shutdown handler was not registered');
  }
  return handler;
}

async function flush(): Promise<void> {
  await new Promise(resolve => setImmediate(resolve));
}

describe('HomebridgeMoonrakerPlatform', () => {
  afterEach(() => {
    jest.clearAllMocks();
    mockVerifyDeviceConnection.mockResolvedValue(true);
  });

  it('registers configured printers even when they are offline', async () => {
    const testApi = createTestApi();
    const platform = new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([{ moonrakerUrl: 'http://printer.local', name: 'Test Printer' }]),
      testApi.api as unknown as API,
    );

    mockVerifyDeviceConnection.mockResolvedValue(false);
    didFinishLaunching(testApi.api)();
    await flush();

    expect(testApi.createdAccessories).toHaveLength(1);
    expect(testApi.createdAccessories[0].accessory.displayName).toBe('Test Printer');
    expect(testApi.api.registerPlatformAccessories).toHaveBeenCalledWith(
      PLUGIN_NAME,
      PLATFORM_NAME,
      [testApi.createdAccessories[0].accessory],
    );

    expect(testApi.log.warn).toHaveBeenCalledWith(
      expect.stringContaining('is not reachable yet'),
      'http://printer.local',
    );
  });

  it('logs when a printer is reachable', async () => {
    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([{ moonrakerUrl: 'http://printer.local', name: 'Test Printer' }]),
      testApi.api as unknown as API,
    );

    didFinishLaunching(testApi.api)();
    await flush();

    expect(testApi.log.info).toHaveBeenCalledWith(
      'Successfully connected to printer with url: %s',
      'http://printer.local',
    );
  });

  it('closes all printer clients on shutdown exactly once', async () => {
    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([
        { moonrakerUrl: 'http://printer.local', name: 'Test Printer' },
        { moonrakerUrl: 'http://other.local', name: 'Other Printer' },
      ]),
      testApi.api as unknown as API,
    );

    didFinishLaunching(testApi.api)();
    await flush();
    const handler = shutdown(testApi.api);
    handler();

    const clients = MockMoonrakerClient.mock.results.map(result => result.value);
    expect(clients).toHaveLength(2);
    for (const client of clients) {
      expect(client.close).toHaveBeenCalledTimes(1);
      expect(client.websocketClient.close).not.toHaveBeenCalled();
    }

    handler();
    for (const client of clients) {
      expect(client.close).toHaveBeenCalledTimes(1);
    }
  });

  it('falls back to closing the websocket for older client versions', async () => {
    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([{ moonrakerUrl: 'http://printer.local', name: 'Test Printer' }]),
      testApi.api as unknown as API,
    );

    didFinishLaunching(testApi.api)();
    await flush();
    const client = MockMoonrakerClient.mock.results[0].value as {
      close?: jest.Mock;
      websocketClient: { close: jest.Mock };
    };
    delete client.close;

    shutdown(testApi.api)();

    expect(client.websocketClient.close).toHaveBeenCalledTimes(1);
  });

  it('reuses a cached accessory instead of registering it again', async () => {
    const testApi = createTestApi();
    const cached = createMockAccessory('Test Printer', 'uuid-Test Printer');
    const platform = new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([{ moonrakerUrl: 'http://printer.local', name: 'Test Printer' }]),
      testApi.api as unknown as API,
    );
    platform.configureAccessory(cached.accessory);

    didFinishLaunching(testApi.api)();
    await flush();

    expect(testApi.api.platformAccessory).not.toHaveBeenCalled();
    expect(testApi.api.registerPlatformAccessories).not.toHaveBeenCalled();
    expect(testApi.log.info).toHaveBeenCalledWith(
      'Restoring existing accessory from cache: %s',
      'Test Printer',
    );
  });

  it('removes cached accessories for printers no longer in the config', async () => {
    const testApi = createTestApi();
    const current = createMockAccessory('Test Printer', 'uuid-Test Printer');
    const stale = createMockAccessory('Old Printer', 'uuid-Old Printer');
    const platform = new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([{ moonrakerUrl: 'http://printer.local', name: 'Test Printer' }]),
      testApi.api as unknown as API,
    );
    platform.configureAccessory(current.accessory);
    platform.configureAccessory(stale.accessory);

    didFinishLaunching(testApi.api)();
    await flush();

    expect(testApi.api.unregisterPlatformAccessories).toHaveBeenCalledWith(
      PLUGIN_NAME,
      PLATFORM_NAME,
      [stale.accessory],
    );
  });

  it('does not register printers when names are not unique', async () => {
    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([
        { moonrakerUrl: 'http://printer.local', name: 'Printer' },
        { moonrakerUrl: 'http://other.local', name: 'Printer' },
      ]),
      testApi.api as unknown as API,
    );

    didFinishLaunching(testApi.api)();
    await flush();

    expect(testApi.api.registerPlatformAccessories).not.toHaveBeenCalled();
    expect(testApi.log.error).toHaveBeenCalledWith(
      expect.stringContaining('Printer names and identifiers must be unique'),
      [
        { name: 'Printer', id: 'Printer' },
        { name: 'Printer', id: 'Printer' },
      ],
    );
  });

  it('uses a stable printer id for the accessory UUID', async () => {
    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([{
        moonrakerUrl: 'http://printer.local',
        name: 'Display Name',
        id: 'stable-id',
      }]),
      testApi.api as unknown as API,
    );

    didFinishLaunching(testApi.api)();
    await flush();

    expect(testApi.api.hap.uuid.generate).toHaveBeenCalledWith('stable-id');
    expect(testApi.createdAccessories[0].accessory.UUID).toBe('uuid-stable-id');
  });

  it('allows per-printer feature overrides', async () => {
    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([
        {
          moonrakerUrl: 'http://printer.local',
          name: 'Test Printer',
          features: [Feature.PrintProgress],
        },
      ], [Feature.BedThermostat]),
      testApi.api as unknown as API,
    );

    didFinishLaunching(testApi.api)();
    await flush();
    expect(testApi.createdAccessories[0].services.map(service => service.serviceClass)).toEqual([
      Service.AccessoryInformation,
      Service.Battery,
    ]);
  });

  it('skips features whose objects are not reported by Moonraker', async () => {
    MockMoonrakerClient.mockImplementationOnce((config: { moonrakerUrl: string }) => ({
      config,
      subscribeToPrinterObjectStatusWithListener: jest.fn(),
      httpRequest: jest.fn().mockResolvedValue({
        data: {
          result: {
            objects: ['display_status', 'print_stats'],
          },
        },
      }),
      close: jest.fn(),
      websocketClient: { close: jest.fn(), addEventListener: jest.fn() },
    }));

    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([{
        moonrakerUrl: 'http://printer.local',
        name: 'Test Printer',
      }], [Feature.BedThermostat, Feature.PrintProgress]),
      testApi.api as unknown as API,
    );

    didFinishLaunching(testApi.api)();
    await flush();

    expect(testApi.createdAccessories[0].services.map(service => service.serviceClass)).toEqual([
      Service.AccessoryInformation,
      Service.Battery,
    ]);
    expect(testApi.log.warn).toHaveBeenCalledWith(
      'Skipping unsupported features for %s: %O',
      'Test Printer',
      [Feature.BedThermostat],
    );
  });

  it('passes API key and TLS settings to the Moonraker client', async () => {
    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([{
        moonrakerUrl: 'https://printer.local',
        name: 'Test Printer',
        apiKey: 'secret-key',
        caCertificatePem: 'test-ca-pem',
        autoDetectFeatures: false,
      }]),
      testApi.api as unknown as API,
    );

    didFinishLaunching(testApi.api)();
    await flush();

    const [clientConfig, httpClientConfig] = MockMoonrakerClient.mock.calls[0];
    expect(clientConfig.websocketConnectionOptions).toMatchObject({
      headers: { 'X-Api-Key': 'secret-key' },
      ca: 'test-ca-pem',
    });
    expect(httpClientConfig.headers).toEqual({ 'X-Api-Key': 'secret-key' });
    expect(httpClientConfig.httpsAgent).toBeDefined();
  });

  it('updates the cached display name when a stable id is used', async () => {
    const testApi = createTestApi();
    const cached = createMockAccessory('Old Name', 'uuid-stable-id');
    const platform = new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([{
        moonrakerUrl: 'http://printer.local',
        name: 'New Name',
        id: 'stable-id',
      }]),
      testApi.api as unknown as API,
    );
    platform.configureAccessory(cached.accessory);

    didFinishLaunching(testApi.api)();
    await flush();

    expect(cached.accessory.displayName).toBe('New Name');
  });

  it('rejects duplicate printer ids before registering accessories', async () => {
    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig([
        { moonrakerUrl: 'http://printer.local', name: 'Printer A', id: 'same' },
        { moonrakerUrl: 'http://other.local', name: 'Printer B', id: 'same' },
      ]),
      testApi.api as unknown as API,
    );

    didFinishLaunching(testApi.api)();
    await flush();

    expect(testApi.api.registerPlatformAccessories).not.toHaveBeenCalled();
    expect(testApi.log.error).toHaveBeenCalledWith(
      expect.stringContaining('Printer names and identifiers must be unique'),
      expect.any(Array),
    );
  });

  it('refuses to start the webhook when no token is configured', async () => {
    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      createConfig(
        [{ moonrakerUrl: 'http://printer.local', name: 'Test Printer' }],
        [Feature.TemperatureSensors],
        { enabled: true, port: 8585, bindAddress: '127.0.0.1' },
      ),
      testApi.api as unknown as API,
    );

    didFinishLaunching(testApi.api)();
    await flush();

    expect(testApi.log.error).toHaveBeenCalledWith(
      expect.stringContaining('controlWebhook is enabled but no token is configured'),
    );
  });

  it('rejects an invalid config and never registers the launch handler', () => {
    const testApi = createTestApi();
    new HomebridgeMoonrakerPlatform(
      testApi.log,
      {
        platform: 'homebridge-moonraker',
        features: [],
        printers: [],
      } as unknown as PlatformConfig,
      testApi.api as unknown as API,
    );

    expect(testApi.log.error).toHaveBeenCalledWith(
      expect.stringContaining('Config is invalid'),
    );
    expect(testApi.api.on).not.toHaveBeenCalled();
  });
});
