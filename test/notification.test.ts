import axios from 'axios';
import type { MoonrakerClient } from 'moonraker-client';

import { PrinterConfig } from '../src/model/config/printerConfig';
import { MoonrakerPluginServiceContext } from '../src/model/serviceContext';
import { MoonrakerNotificationService } from '../src/handler/moonrakerNotificationService';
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
  notifyCameraToRecordUrl: 'http://camera.local/motion',
  allowCancelPrint: true,
  enableEmergencyStop: false,
  filamentSwitchSensors: ['filament_sensor'],
  contactSensors: [],
  preheatPresets: [],
  humiditySensors: [],
  printJobs: [],
  maxChamberHeaterTemp: 100,
  autoDetectFeatures: true,
};

function createTestContext(config: PrinterConfig = printerConfig): {
  context: MoonrakerPluginServiceContext;
  printerState: MockPrinterState;
  services: ReturnType<typeof createMockAccessory>['services'];
} {
  const { accessory, services } = createMockAccessory();
  const printerState = createMockPrinterState({ online: true });

  const context = {
    log: createLogger(),
    config,
    accessory,
    features: [],
    device: {} as unknown as MoonrakerClient,
    printerState: printerState as never,
    platform: { Service, Characteristic },
  } as unknown as MoonrakerPluginServiceContext;

  return {
    context,
    printerState,
    services,
  };
}

describe('MoonrakerNotificationService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('subscribes to the shared printer state', () => {
    const { context, printerState } = createTestContext();
    new MoonrakerNotificationService('Notifications', context);

    expect(printerState.subscribe).toHaveBeenCalledWith(expect.any(Function));
  });

  it('creates sensors for completion, pause, cancel, error, offline, and filament', () => {
    const { context, services } = createTestContext();
    new MoonrakerNotificationService('Notifications', context);

    expect(services.map(service => service.serviceClass)).toEqual([
      Service.ContactSensor,
      Service.ContactSensor,
      Service.ContactSensor,
      Service.ContactSensor,
      Service.ContactSensor,
      Service.ContactSensor,
    ]);
    expect(services.map(service => service.name)).toEqual([
      'Print Complete',
      'Print Paused',
      'Print Canceled',
      'Print Error',
      'Printer Offline',
      'Filament Out',
    ]);
  });

  it('marks the cancel sensor when a print is cancelled and notifies the camera', () => {
    const { context, printerState, services } = createTestContext();
    const requestSpy = jest.spyOn(axios, 'request').mockResolvedValue({ data: {} });
    new MoonrakerNotificationService('Notifications', context);

    printerState.update({ printState: 'cancelled', online: true });

    expect(characteristicValue(services[2], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_DETECTED);
    expect(characteristicValue(services[0], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_NOT_DETECTED);
    expect(requestSpy).toHaveBeenCalledWith({
      method: 'GET',
      url: 'http://camera.local/motion',
    });
  });

  it('never notifies the camera twice for the same cancelled state', () => {
    const { context, printerState } = createTestContext();
    const requestSpy = jest.spyOn(axios, 'request').mockResolvedValue({ data: {} });
    new MoonrakerNotificationService('Notifications', context);

    printerState.update({ printState: 'cancelled' });
    printerState.update({ printState: 'cancelled' });

    expect(requestSpy).toHaveBeenCalledTimes(1);
  });

  it('notifies the camera when a print completes successfully', () => {
    const { context, printerState, services } = createTestContext();
    const requestSpy = jest.spyOn(axios, 'request').mockResolvedValue({ data: {} });
    new MoonrakerNotificationService('Notifications', context);

    printerState.update({ printState: 'complete', online: true });

    expect(characteristicValue(services[0], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_DETECTED);
    expect(requestSpy).toHaveBeenCalledTimes(1);
  });

  it('marks the error sensor when a print errors and notifies the camera', () => {
    const { context, printerState, services } = createTestContext();
    const requestSpy = jest.spyOn(axios, 'request').mockResolvedValue({ data: {} });
    new MoonrakerNotificationService('Notifications', context);

    printerState.update({ printState: 'error', online: true });

    expect(characteristicValue(services[3], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_DETECTED);
    expect(requestSpy).toHaveBeenCalledWith({
      method: 'GET',
      url: 'http://camera.local/motion',
    });
  });

  it('marks the paused sensor when the print is paused', () => {
    const { context, printerState, services } = createTestContext();
    const requestSpy = jest.spyOn(axios, 'request');
    new MoonrakerNotificationService('Notifications', context);

    printerState.update({ printState: 'paused', online: true });

    expect(characteristicValue(services[1], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_DETECTED);
    expect(requestSpy).not.toHaveBeenCalled();
  });

  it('marks the offline sensor when websocket connectivity is lost', () => {
    const { context, printerState, services } = createTestContext();
    new MoonrakerNotificationService('Notifications', context);

    printerState.update({ online: false });

    expect(characteristicValue(services[4], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_DETECTED);
  });

  it('marks the filament sensor when filament runs out', () => {
    const { context, printerState, services } = createTestContext();
    new MoonrakerNotificationService('Notifications', context);

    printerState.update({ filamentOut: true });

    expect(characteristicValue(services[5], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_DETECTED);

    printerState.update({ filamentOut: false });
    expect(characteristicValue(services[5], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_NOT_DETECTED);
  });

  it('does not notify the camera for normal print states', () => {
    const { context, printerState } = createTestContext();
    const requestSpy = jest.spyOn(axios, 'request');
    new MoonrakerNotificationService('Notifications', context);

    printerState.update({ printState: 'printing', online: true });

    expect(requestSpy).not.toHaveBeenCalled();
  });

  it('clears sensors when the printer returns to a normal state', () => {
    const { context, printerState, services } = createTestContext();
    new MoonrakerNotificationService('Notifications', context);

    printerState.update({ printState: 'cancelled', online: true });
    printerState.update({ printState: 'printing', online: true });

    expect(characteristicValue(services[0], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_NOT_DETECTED);
    expect(characteristicValue(services[2], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_NOT_DETECTED);
    expect(characteristicValue(services[3], Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_NOT_DETECTED);
  });

  it('creates and updates custom contact sensors', () => {
    const { context, printerState, services } = createTestContext({
      ...printerConfig,
      contactSensors: [{
        name: 'Enclosure Door',
        moonrakerObject: 'filament_switch_sensor door',
        field: 'filament_detected',
        activeWhenTrue: false,
      }],
    });
    new MoonrakerNotificationService('Notifications', context);

    expect(services.map(service => service.name)).toContain('Enclosure Door');

    printerState.update({ contactSensors: { 'Enclosure Door': true } });

    const doorService = services.find(service => service.name === 'Enclosure Door');
    expect(characteristicValue(doorService!, Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_DETECTED);

    printerState.update({ contactSensors: { 'Enclosure Door': false } });
    expect(characteristicValue(doorService!, Characteristic.ContactSensorState))
      .toBe(Characteristic.ContactSensorState.CONTACT_NOT_DETECTED);
  });

  it('does not create a filament sensor when none are configured', () => {
    const { context, services } = createTestContext({
      ...printerConfig,
      filamentSwitchSensors: [],
      contactSensors: [],
    });
    new MoonrakerNotificationService('Notifications', context);

    expect(services.map(service => service.name)).toEqual([
      'Print Complete',
      'Print Paused',
      'Print Canceled',
      'Print Error',
      'Printer Offline',
    ]);
  });
});
