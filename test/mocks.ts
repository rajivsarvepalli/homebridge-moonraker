import type { Logger, PlatformAccessory } from 'homebridge';
import { initialPrinterState, PrinterStateSnapshot } from '../src/model/printerState';

export const Characteristic = {
  Name: 'Name',
  CurrentTemperature: 'CurrentTemperature',
  TargetTemperature: 'TargetTemperature',
  CurrentHeatingCoolingState: {
    OFF: 0,
    HEAT: 1,
  },
  TargetHeatingCoolingState: {
    OFF: 0,
    HEAT: 1,
  },
  TemperatureDisplayUnits: {
    CELSIUS: 0,
    FAHRENHEIT: 1,
  },
  ContactSensorState: {
    CONTACT_DETECTED: 1,
    CONTACT_NOT_DETECTED: 0,
  },
  BatteryLevel: 'BatteryLevel',
  FilterChangeIndication: { FILTER_OK: 0, CHANGE_FILTER: 1 },
  FilterLifeLevel: 'FilterLifeLevel',
  ResetFilterIndication: 'ResetFilterIndication',
  StatusLowBattery: {
    BATTERY_LEVEL_LOW: 0,
    BATTERY_LEVEL_NORMAL: 1,
  },
  CurrentRelativeHumidity: 'CurrentRelativeHumidity',
  On: 'On',
  Brightness: 'Brightness',
  Manufacturer: 'Manufacturer',
  Model: 'Model',
  SerialNumber: 'SerialNumber',
  FirmwareRevision: 'FirmwareRevision',
};

export const Service = {
  Thermostat: 'Thermostat',
  ContactSensor: 'ContactSensor',
  Battery: 'Battery',
  FilterMaintenance: 'FilterMaintenance',
  HumiditySensor: 'HumiditySensor',
  Lightbulb: 'Lightbulb',
  Switch: 'Switch',
  TemperatureSensor: 'TemperatureSensor',
  AccessoryInformation: 'AccessoryInformation',
};

export interface MockCharacteristic {
  value?: unknown;
  props: Record<string, unknown>;
  setProps: jest.Mock;
  onGet: jest.Mock;
  onSet: jest.Mock;
}

export interface MockService {
  name?: string;
  serviceClass?: unknown;
  getCharacteristic: jest.Mock;
  updateCharacteristic: jest.Mock;
  setCharacteristic: jest.Mock;
  testCharacteristic: jest.Mock;
  characteristics: Map<unknown, MockCharacteristic>;
}

export function createMockService(): MockService {
  const service: MockService = {
    characteristics: new Map(),
    getCharacteristic: jest.fn(),
    updateCharacteristic: jest.fn(),
    setCharacteristic: jest.fn(),
    testCharacteristic: jest.fn(),
  };

  service.setCharacteristic = jest.fn((characteristic: unknown, value: unknown) => {
    service.getCharacteristic(characteristic).value = value;
    return service;
  });

  service.getCharacteristic = jest.fn((characteristic: unknown) => {
    if (!service.characteristics.has(characteristic)) {
      const instance = {
        value: undefined,
        props: {},
      } as MockCharacteristic;
      instance.setProps = jest.fn((props: Record<string, unknown>) => {
        instance.props = props;
        return instance;
      });
      instance.onGet = jest.fn(() => instance);
      instance.onSet = jest.fn(() => instance);
      service.characteristics.set(characteristic, instance);
    }

    return service.characteristics.get(characteristic);
  });

  service.updateCharacteristic = jest.fn((characteristic: unknown, value: unknown) => {
    service.getCharacteristic(characteristic).value = value;
  });

  service.testCharacteristic = jest.fn((characteristic: unknown) => {
    return (service.serviceClass === Service.Lightbulb && characteristic === Characteristic.Brightness)
      || (service.serviceClass === Service.HumiditySensor
        && characteristic === Characteristic.CurrentRelativeHumidity);
  });

  return service;
}

export interface MockAccessory {
  accessory: PlatformAccessory;
  services: MockService[];
}

export function createMockAccessory(displayName = 'Mock Accessory', uuid = 'mock-uuid'): MockAccessory {
  const services: MockService[] = [];
  const servicesByName = new Map<string, MockService>();

  const accessory = {
    displayName,
    UUID: uuid,
    services,
    getService: jest.fn((name: string) => servicesByName.get(name)),
    addService: jest.fn((serviceClass: unknown, name?: string) => {
      const service = createMockService();
      service.serviceClass = serviceClass;
      service.name = name;
      services.push(service);
      if (name) {
        servicesByName.set(name, service);
      }
      return service;
    }),
    removeService: jest.fn((service: MockService) => {
      const index = services.indexOf(service);
      if (index >= 0) {
        services.splice(index, 1);
      }
      if (service.name) {
        servicesByName.delete(service.name);
      }
    }),
  } as unknown as PlatformAccessory;

  return { accessory, services };
}

export interface MockPrinterState {
  snapshot: PrinterStateSnapshot;
  update: (patch: Partial<PrinterStateSnapshot>) => void;
  subscribe: jest.Mock;
}

export function createMockPrinterState(
  initial: Partial<PrinterStateSnapshot> = {},
): MockPrinterState {
  let state: PrinterStateSnapshot = {
    ...initialPrinterState(),
    ...initial,
  };
  const listeners = new Set<(next: PrinterStateSnapshot) => void>();

  const mock: MockPrinterState = {
    get snapshot() {
      return state;
    },
    update(patch: Partial<PrinterStateSnapshot>) {
      state = {
        ...state,
        ...patch,
      };
      for (const listener of Array.from(listeners)) {
        listener(state);
      }
    },
    subscribe: jest.fn((listener: (next: PrinterStateSnapshot) => void) => {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    }),
  };

  return mock;
}

export function createLogger(): Logger {
  return {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  } as unknown as Logger;
}

export function characteristicValue(service: MockService, characteristic: unknown): unknown {
  return service.characteristics.get(characteristic)?.value;
}

export function printerObjectListener(device: {
  subscribeToPrinterObjectStatusWithListener: jest.Mock;
}): (event: unknown) => void {
  return device.subscribeToPrinterObjectStatusWithListener.mock.calls[0][1] as (event: unknown) => void;
}
