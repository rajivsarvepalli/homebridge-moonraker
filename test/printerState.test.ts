import type { MoonrakerClient } from 'moonraker-client';
import { WebsocketEvent } from 'moonraker-client';
import { PrinterConfig } from '../src/model/config/printerConfig';
import { PrinterStateService } from '../src/handler/printerStateService';
import {
  isCompletedPrint,
  isPrintJobActive,
  isTerminalPrintState,
  normalizePrintState,
} from '../src/model/printerState';
import { createLogger } from './mocks';

const printerConfig: PrinterConfig = {
  moonrakerUrl: 'http://printer.local',
  name: 'Test Printer',
  temperatureSensors: [
    { name: 'Chamber', moonrakerName: 'chamber', minTemp: 0, maxTemp: 100 },
  ],
  filamentSwitchSensors: ['filament_sensor'],
  contactSensors: [],
  maxBedHeaterTemp: 120,
  maxExtruderHeaterTemp: 300,
  allowCancelPrint: true,
  enableEmergencyStop: false,
  preheatPresets: [],
  humiditySensors: [],
  printJobs: [],
  maxChamberHeaterTemp: 100,
  autoDetectFeatures: true,
};

function createDevice() {
  let handler: ((event: unknown) => void) | undefined;
  const unsubscribe = jest.fn();
  const addEventListener = jest.fn();
  const sendWebsocketMessage = jest.fn();
  const subscribeToPrinterObjectStatus = jest.fn();
  const device = {
    subscribeToPrinterObjectStatusWithListener: jest.fn((_objects, listener) => {
      handler = listener;
      return unsubscribe;
    }),
    subscribeToPrinterObjectStatus,
    sendWebsocketMessage,
    websocketClient: {
      addEventListener,
    },
  } as unknown as MoonrakerClient;

  return {
    device,
    addEventListener,
    subscribe: device.subscribeToPrinterObjectStatusWithListener as jest.Mock,
    subscribeToPrinterObjectStatus,
    sendWebsocketMessage,
    unsubscribe,
    notify: (event: unknown) => handler?.(event),
  };
}

describe('print state helpers', () => {
  it.each([
    ['standby', 'idle'],
    ['idle', 'idle'],
    ['printing', 'printing'],
    ['paused', 'paused'],
    ['complete', 'complete'],
    ['completed', 'complete'],
    ['cancelled', 'cancelled'],
    ['canceled', 'cancelled'],
    ['error', 'error'],
    [undefined, 'unknown'],
    ['something-else', 'unknown'],
  ])('normalizes %s to %s', (input, expected) => {
    expect(normalizePrintState(input)).toBe(expected);
  });

  it('recognizes active, completed, and terminal states', () => {
    expect(isPrintJobActive('printing')).toBe(true);
    expect(isPrintJobActive('paused')).toBe(true);
    expect(isPrintJobActive('idle')).toBe(false);
    expect(isCompletedPrint('complete')).toBe(true);
    expect(isCompletedPrint('error')).toBe(false);
    expect(isTerminalPrintState('complete')).toBe(true);
    expect(isTerminalPrintState('cancelled')).toBe(true);
    expect(isTerminalPrintState('error')).toBe(true);
    expect(isTerminalPrintState('printing')).toBe(false);
  });
});

describe('PrinterStateService', () => {
  it('subscribes once to print, heater, sensor, and filament objects', () => {
    const { device, subscribe } = createDevice();
    new PrinterStateService(createLogger(), device, printerConfig);

    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(subscribe.mock.calls[0][0]).toEqual({
      print_stats: ['state', 'filename', 'total_duration', 'print_duration', 'filament_used'],
      display_status: ['progress', 'message'],
      heater_bed: ['temperature', 'target'],
      extruder: ['temperature', 'target'],
      'temperature_sensor chamber': ['temperature'],
      'filament_switch_sensor filament_sensor': ['filament_detected'],
    });
  });

  it('publishes normalized print state, progress, heaters, and sensors', () => {
    const { device, notify } = createDevice();
    const service = new PrinterStateService(createLogger(), device, printerConfig);
    const listener = jest.fn();
    service.subscribe(listener);

    notify({
      objectNotification: {
        print_stats: {
          state: 'printing',
          filename: 'test.gcode',
          total_duration: 120,
          print_duration: 60,
          filament_used: 250.5,
          message: 'printing',
        },
        display_status: {
          progress: 0.5,
          message: '50 percent',
        },
        heater_bed: { temperature: 60, target: 65 },
        extruder: { temperature: 210, target: 215 },
        'temperature_sensor chamber': { temperature: 35 },
        'filament_switch_sensor filament_sensor': { filament_detected: false },
      },
    });

    expect(service.snapshot.printState).toBe('printing');
    expect(service.snapshot.progress).toBe(0.5);
    expect(service.snapshot.filename).toBe('test.gcode');
    expect(service.snapshot.totalDuration).toBe(120);
    expect(service.snapshot.printDuration).toBe(60);
    expect(service.snapshot.filamentUsed).toBe(250.5);
    expect(service.snapshot.bedHeater).toEqual({
      currentTemperature: 60,
      targetTemperature: 65,
    });
    expect(service.snapshot.extruder).toEqual({
      currentTemperature: 210,
      targetTemperature: 215,
    });
    expect(service.snapshot.temperatureSensors).toEqual({ chamber: 35 });
    expect(service.snapshot.filamentSwitchSensors).toEqual({ filament_sensor: false });
    expect(service.snapshot.filamentOut).toBe(true);
    expect(service.snapshot.online).toBe(true);
    expect(listener).toHaveBeenLastCalledWith(service.snapshot);
  });

  it('subscribes to chamber heater and custom contact sensor objects', () => {
    const { device, subscribe } = createDevice();
    new PrinterStateService(createLogger(), device, {
      ...printerConfig,
      chamberHeaterName: 'heater_generic chamber',
      contactSensors: [{
        name: 'Enclosure Door',
        moonrakerObject: 'filament_switch_sensor door',
        field: 'filament_detected',
        activeWhenTrue: false,
      }],
    });

    expect(subscribe.mock.calls[0][0]).toMatchObject({
      'heater_generic chamber': ['temperature', 'target'],
      'filament_switch_sensor door': ['filament_detected'],
    });
  });

  it('publishes chamber heater and custom contact sensor state', () => {
    const { device, notify } = createDevice();
    const service = new PrinterStateService(createLogger(), device, {
      ...printerConfig,
      chamberHeaterName: 'heater_generic chamber',
      contactSensors: [{
        name: 'Enclosure Door',
        moonrakerObject: 'filament_switch_sensor door',
        field: 'filament_detected',
        activeWhenTrue: false,
      }],
    });

    notify({
      objectNotification: {
        'heater_generic chamber': { temperature: 40, target: 50 },
        'filament_switch_sensor door': { filament_detected: false },
      },
    });

    expect(service.snapshot.chamberHeater).toEqual({
      currentTemperature: 40,
      targetTemperature: 50,
    });
    expect(service.snapshot.contactSensors).toEqual({ 'Enclosure Door': true });
  });

  it('subscribes to and publishes humidity sensors', () => {
    const { device, subscribe, notify } = createDevice();
    const config = {
      ...printerConfig,
      humiditySensors: [
        { name: 'Chamber Humidity', moonrakerName: 'bme280 chamber', field: 'humidity' },
      ],
    };
    const service = new PrinterStateService(createLogger(), device, config);

    expect(subscribe.mock.calls[0][0]).toMatchObject({
      'bme280 chamber': ['humidity'],
    });

    notify({
      objectNotification: {
        'bme280 chamber': { humidity: 45 },
      },
    });

    expect(service.snapshot.humiditySensors).toEqual({ 'bme280 chamber': 45 });
  });

  it('clamps invalid progress values', () => {
    const { device, notify } = createDevice();
    const service = new PrinterStateService(createLogger(), device, printerConfig);

    notify({ objectNotification: { display_status: { progress: 1.5 } } });
    expect(service.snapshot.progress).toBe(1);

    notify({ objectNotification: { display_status: { progress: -0.2 } } });
    expect(service.snapshot.progress).toBe(0);

    notify({ objectNotification: { display_status: { progress: Number.NaN } } });
    expect(service.snapshot.progress).toBe(0);
  });

  it('marks the printer online on websocket open and offline on close', () => {
    const { device, addEventListener } = createDevice();
    const service = new PrinterStateService(createLogger(), device, printerConfig);

    const open = addEventListener.mock.calls.find(
      ([event]) => event === 'open' as WebsocketEvent,
    )?.[1] as () => void;
    const close = addEventListener.mock.calls.find(
      ([event]) => event === 'close' as WebsocketEvent,
    )?.[1] as () => void;

    open();
    expect(service.snapshot.online).toBe(true);

    close();
    expect(service.snapshot.online).toBe(false);
  });

  it('cleans up listeners and the device subscription', () => {
    const { device, unsubscribe } = createDevice();
    const service = new PrinterStateService(createLogger(), device, printerConfig);
    const listener = jest.fn();
    service.subscribe(listener);
    service.close();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('identifies the websocket and resubscribes when an API key is configured', () => {
    const { device, addEventListener, subscribeToPrinterObjectStatus, sendWebsocketMessage } = createDevice();
    new PrinterStateService(createLogger(), device, {
      ...printerConfig,
      apiKey: 'secret-key',
    });

    const open = addEventListener.mock.calls.find(
      ([event]) => event === 'open' as WebsocketEvent,
    )?.[1] as () => void;
    open();

    expect(sendWebsocketMessage).toHaveBeenCalledWith(
      'server.connection.identify',
      expect.objectContaining({ api_key: 'secret-key' }),
    );
    expect(subscribeToPrinterObjectStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        print_stats: expect.arrayContaining(['state']),
      }),
    );
  });

  it('does not identify the websocket without an API key', () => {
    const { device, addEventListener, sendWebsocketMessage } = createDevice();
    new PrinterStateService(createLogger(), device, printerConfig);

    const open = addEventListener.mock.calls.find(
      ([event]) => event === 'open' as WebsocketEvent,
    )?.[1] as () => void;
    open();

    expect(sendWebsocketMessage).not.toHaveBeenCalled();
  });

  it('does not let listener failures break other listeners', () => {
    const { device, notify } = createDevice();
    const log = createLogger();
    const service = new PrinterStateService(log, device, printerConfig);
    const listener = jest.fn();

    service.subscribe(() => {
      throw new Error('listener failed');
    });
    service.subscribe(listener);
    notify({ objectNotification: { print_stats: { state: 'paused' } } });

    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ printState: 'paused' }));
    expect(log.debug).toHaveBeenCalledWith(
      'Printer state listener failed: %O',
      expect.any(Error),
    );
  });
});
