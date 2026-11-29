import { PrinterObjectSchema } from '../src/model/config/printerConfig';
import { HomebridgeMoonrakerConfigSchema, Feature } from '../src/model/config/config';

describe('PrinterObjectSchema', () => {
  const minimalPrinter = {
    moonrakerUrl: 'http://printer.local',
    name: 'Test Printer',
  };

  it('applies defaults for feature-specific settings', () => {
    const printer = PrinterObjectSchema.parse(minimalPrinter);

    expect(printer.temperatureSensors).toEqual([]);
    expect(printer.maxBedHeaterTemp).toBe(120);
    expect(printer.maxExtruderHeaterTemp).toBe(300);
    expect(printer.allowCancelPrint).toBe(true);
    expect(printer.filamentSwitchSensors).toEqual([]);
    expect(printer.autoDetectFeatures).toBe(true);
    expect(printer.preheatPresets).toEqual([]);
    expect(printer.printJobs).toEqual([]);
    expect(printer.enableEmergencyStop).toBe(false);
    expect(printer.maxChamberHeaterTemp).toBe(100);
    expect(printer.filamentSpoolLengthMm).toBeUndefined();
    expect(printer.contactSensors).toEqual([]);
    expect(printer.humiditySensors).toEqual([]);
  });

  it('accepts valid temperature sensors', () => {
    const printer = PrinterObjectSchema.parse({
      ...minimalPrinter,
      temperatureSensors: [
        {
          name: 'Chamber',
          moonrakerName: 'chamber',
          minTemp: 0,
          maxTemp: 100,
        },
      ],
    });

    expect(printer.temperatureSensors).toHaveLength(1);
  });

  it('rejects a sensor where maxTemp is not greater than minTemp', () => {
    expect(() => PrinterObjectSchema.parse({
      ...minimalPrinter,
      temperatureSensors: [
        {
          name: 'Chamber',
          moonrakerName: 'chamber',
          minTemp: 100,
          maxTemp: 100,
        },
      ],
    })).toThrow(/maxTemp must be greater than minTemp/);
  });

  it('accepts a stable id and per-printer feature overrides', () => {
    const printer = PrinterObjectSchema.parse({
      ...minimalPrinter,
      id: 'stable-printer-id',
      features: ['Print Progress'],
      apiKey: 'secret',
    });

    expect(printer.id).toBe('stable-printer-id');
    expect(printer.features).toEqual(['Print Progress']);
    expect(printer.apiKey).toBe('secret');
  });

  it('rejects an unknown per-printer feature', () => {
    expect(() => PrinterObjectSchema.parse({
      ...minimalPrinter,
      features: ['Camera(s)'],
    })).toThrow();
  });

  it('validates preheat presets and print job filenames', () => {
    const printer = PrinterObjectSchema.parse({
      ...minimalPrinter,
      preheatPresets: [
        { name: 'PLA', bedTemperature: 60, extruderTemperature: 210 },
      ],
      printJobs: [
        { name: 'Benchy', filename: 'models/benchy.gcode' },
      ],
    });

    expect(printer.preheatPresets).toHaveLength(1);
    expect(printer.printJobs).toHaveLength(1);

    expect(() => PrinterObjectSchema.parse({
      ...minimalPrinter,
      preheatPresets: [{ name: 'Empty' }],
    })).toThrow(/at least one temperature/);

    expect(() => PrinterObjectSchema.parse({
      ...minimalPrinter,
      printJobs: [{ name: 'Bad', filename: '../etc/passwd' }],
    })).toThrow(/relative/);
  });

  it('accepts humidity sensors', () => {
    const printer = PrinterObjectSchema.parse({
      ...minimalPrinter,
      humiditySensors: [{
        name: 'Chamber Humidity',
        moonrakerName: 'bme280 chamber',
      }],
    });

    expect(printer.humiditySensors).toHaveLength(1);
    expect(printer.humiditySensors[0].field).toBe('humidity');
  });

  it('accepts generic contact sensors', () => {
    const printer = PrinterObjectSchema.parse({
      ...minimalPrinter,
      contactSensors: [
        {
          name: 'Enclosure Door',
          moonrakerObject: 'filament_switch_sensor door',
          field: 'filament_detected',
          activeWhenTrue: false,
        },
      ],
    });

    expect(printer.contactSensors).toHaveLength(1);
    expect(printer.contactSensors[0].activeWhenTrue).toBe(false);
  });

  it('rejects an invalid moonraker url', () => {
    expect(() => PrinterObjectSchema.parse({
      ...minimalPrinter,
      moonrakerUrl: 'not-a-url',
    })).toThrow();
  });
});

describe('HomebridgeMoonrakerConfigSchema', () => {
  it('parses a valid config and applies printer defaults', () => {
    const config = HomebridgeMoonrakerConfigSchema.parse({
      features: [Feature.BedThermostat],
      printers: [
        {
          moonrakerUrl: 'http://printer.local',
          name: 'Test Printer',
        },
      ],
    });

    expect(config.features).toEqual([Feature.BedThermostat]);
    expect(config.printers[0].maxBedHeaterTemp).toBe(120);
  });

  it('rejects the removed Camera feature', () => {
    expect(() => HomebridgeMoonrakerConfigSchema.parse({
      features: ['Camera(s)'],
      printers: [{
        moonrakerUrl: 'http://printer.local',
        name: 'Test Printer',
      }],
    })).toThrow(/Invalid option/);
  });

  it('parses optional control webhook settings', () => {
    const config = HomebridgeMoonrakerConfigSchema.parse({
      features: [Feature.BedThermostat],
      printers: [{
        moonrakerUrl: 'http://printer.local',
        name: 'Test Printer',
      }],
      controlWebhook: {
        enabled: true,
        port: 8585,
        bindAddress: '127.0.0.1',
        token: 'secret',
      },
    });

    expect(config.controlWebhook?.enabled).toBe(true);
    expect(config.controlWebhook?.token).toBe('secret');
  });

  it('requires at least one feature', () => {
    expect(() => HomebridgeMoonrakerConfigSchema.parse({
      features: [],
      printers: [],
    })).toThrow();
  });

  it('requires at least one printer', () => {
    expect(() => HomebridgeMoonrakerConfigSchema.parse({
      features: [Feature.BedThermostat],
      printers: [],
    })).toThrow();
  });
});
