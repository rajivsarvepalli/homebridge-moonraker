import axios from 'axios';
import type { Server } from 'http';
import type { MoonrakerClient } from 'moonraker-client';

import { ControlWebhookConfig } from '../src/model/config/config';
import { PrinterConfig } from '../src/model/config/printerConfig';
import { MoonrakerControlWebhook } from '../src/webhook/controlWebhook';
import { createLogger } from './mocks';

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
  humiditySensors: [],
  preheatPresets: [
    { name: 'PLA', bedTemperature: 65, extruderTemperature: 210 },
  ],
  printJobs: [
    { name: 'Benchy', filename: 'benchy.gcode' },
  ],
};

const webhookConfig: ControlWebhookConfig = {
  enabled: true,
  port: 0,
  bindAddress: '127.0.0.1',
  token: 'test-token',
};

function createDevice(initialState = 'standby') {
  return {
    pausePrint: jest.fn().mockResolvedValue(true),
    resumePrint: jest.fn().mockResolvedValue(true),
    cancelPrint: jest.fn().mockResolvedValue(true),
    printFile: jest.fn().mockResolvedValue(true),
    setBedTemperature: jest.fn().mockResolvedValue(true),
    setExtruderTemperature: jest.fn().mockResolvedValue(true),
    sendGcode: jest.fn().mockResolvedValue(true),
    httpRequest: jest.fn().mockResolvedValue({
      data: { result: { status: { print_stats: { state: initialState } } } },
    }),
  };
}

function createWebhook(device: ReturnType<typeof createDevice>): MoonrakerControlWebhook {
  return new MoonrakerControlWebhook({
    log: createLogger(),
    config: webhookConfig,
    printers: new Map([
      ['test-printer', {
        config: printerConfig,
        device: device as unknown as MoonrakerClient,
      }],
    ]),
  });
}

async function post(
  port: number,
  body: Record<string, unknown>,
  token = webhookConfig.token,
): Promise<{ status: number; data: { ok?: boolean; error?: string } }> {
  const response = await axios.post(
    `http://127.0.0.1:${port}/api/command`,
    body,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      validateStatus: () => true,
    },
  );

  return { status: response.status, data: response.data };
}

describe('MoonrakerControlWebhook', () => {
  let webhook: MoonrakerControlWebhook;
  let port: number;
  let device: ReturnType<typeof createDevice>;

  beforeEach(async () => {
    device = createDevice();
    webhook = createWebhook(device);
    port = await webhook.start();
  });

  afterEach(async () => {
    await webhook.close();
  });

  it('serves an unauthenticated health endpoint', async () => {
    const response = await axios.get(`http://127.0.0.1:${port}/health`);

    expect(response.status).toBe(200);
    expect(response.data).toEqual({ ok: true });
  });

  it('rejects requests without a valid token', async () => {
    const result = await post(port, {
      printer: 'test-printer',
      command: 'pause',
    }, 'wrong-token');

    expect(result.status).toBe(401);
    expect(result.data.ok).toBe(false);
  });

  it('rejects unknown printers and commands', async () => {
    expect((await post(port, {
      printer: 'unknown',
      command: 'pause',
    })).status).toBe(404);

    expect((await post(port, {
      printer: 'test-printer',
      command: 'launch-rocket',
    })).status).toBe(400);
  });

  it('pauses, resumes, and cancels a print', async () => {
    expect((await post(port, {
      printer: 'test-printer',
      command: 'pause',
    })).status).toBe(200);
    expect(device.pausePrint).toHaveBeenCalledTimes(1);

    expect((await post(port, {
      printer: 'test-printer',
      command: 'resume',
    })).status).toBe(200);
    expect(device.resumePrint).toHaveBeenCalledTimes(1);

    expect((await post(port, {
      printer: 'test-printer',
      command: 'cancel',
    })).status).toBe(200);
    expect(device.cancelPrint).toHaveBeenCalledTimes(1);
  });

  it('applies a preheat preset', async () => {
    const result = await post(port, {
      printer: 'test-printer',
      command: 'preheat',
      preset: 'PLA',
    });

    expect(result.status).toBe(200);
    expect(device.setBedTemperature).toHaveBeenCalledWith(65);
    expect(device.setExtruderTemperature).toHaveBeenCalledWith(210);
  });

  it('refuses to preheat or start while busy', async () => {
    device.httpRequest.mockResolvedValue({
      data: { result: { status: { print_stats: { state: 'printing' } } } },
    });

    expect((await post(port, {
      printer: 'test-printer',
      command: 'preheat',
      preset: 'PLA',
    })).status).toBe(409);

    expect((await post(port, {
      printer: 'test-printer',
      command: 'start',
      job: 'Benchy',
    })).status).toBe(409);
    expect(device.printFile).not.toHaveBeenCalled();
  });

  it('starts a configured job', async () => {
    const result = await post(port, {
      printer: 'test-printer',
      command: 'start',
      job: 'Benchy',
    });

    expect(result.status).toBe(200);
    expect(device.printFile).toHaveBeenCalledWith('benchy.gcode');
  });

  it('sends emergency stop', async () => {
    const result = await post(port, {
      printer: 'test-printer',
      command: 'emergencyStop',
    });

    expect(result.status).toBe(200);
    expect(device.sendGcode).toHaveBeenCalledWith('M112');
  });

  it('handles malformed JSON and unknown presets or jobs', async () => {
    const response = await axios.post(
      `http://127.0.0.1:${port}/api/command`,
      'not-json',
      {
        headers: {
          Authorization: `Bearer ${webhookConfig.token}`,
          'Content-Type': 'application/json',
        },
        validateStatus: () => true,
      },
    );
    expect(response.status).toBe(400);

    expect((await post(port, {
      printer: 'test-printer',
      command: 'preheat',
      preset: 'Nope',
    })).status).toBe(404);

    expect((await post(port, {
      printer: 'test-printer',
      command: 'start',
      job: 'Nope',
    })).status).toBe(404);
  });
});
