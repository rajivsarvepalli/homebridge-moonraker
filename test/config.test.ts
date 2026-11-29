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
    expect(printer.allowInsecureTls).toBe(false);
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
