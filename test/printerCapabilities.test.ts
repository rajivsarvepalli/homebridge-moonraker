import type { MoonrakerClient } from 'moonraker-client';
import { Feature } from '../src/model/config/feature';
import {
  filterAvailableFeatures,
  getPrinterObjects,
} from '../src/util/printerCapabilities';

function createDevice(objects: unknown): MoonrakerClient {
  return {
    httpRequest: jest.fn().mockResolvedValue(objects),
  } as unknown as MoonrakerClient;
}

describe('getPrinterObjects', () => {
  it('reads objects from the JSON-RPC result wrapper', async () => {
    const device = createDevice({
      data: { result: { objects: ['print_stats', 'heater_bed', 42] } },
    });

    expect(await getPrinterObjects(device)).toEqual(['print_stats', 'heater_bed']);
  });

  it('reads objects from the top-level response', async () => {
    const device = createDevice({
      data: { objects: ['extruder'] },
    });

    expect(await getPrinterObjects(device)).toEqual(['extruder']);
  });

  it('returns undefined for an unexpected response shape', async () => {
    const device = createDevice({ data: { result: {} } });

    expect(await getPrinterObjects(device)).toBeUndefined();
  });

  it('returns undefined when the request fails', async () => {
    const device = {
      httpRequest: jest.fn().mockRejectedValue(new Error('offline')),
    } as unknown as MoonrakerClient;

    expect(await getPrinterObjects(device)).toBeUndefined();
  });

  it('returns undefined when the request times out', async () => {
    jest.useFakeTimers();
    const device = {
      httpRequest: jest.fn(() => new Promise(() => undefined)),
    } as unknown as MoonrakerClient;

    const result = getPrinterObjects(device, 1000);
    jest.advanceTimersByTime(1000);
    await expect(result).resolves.toBeUndefined();
    jest.useRealTimers();
  });
});

describe('filterAvailableFeatures', () => {
  const allFeatures = [
    Feature.BedThermostat,
    Feature.ExtruderThermostat,
    Feature.PrintProgress,
    Feature.PrintingControls,
    Feature.Notifications,
    Feature.TemperatureSensors,
  ];

  it('preserves all features when detection fails', () => {
    expect(filterAvailableFeatures(allFeatures, undefined)).toEqual(allFeatures);
  });

  it('keeps features whose required objects are present', () => {
    expect(filterAvailableFeatures(allFeatures, [
      'heater_bed',
      'extruder',
      'display_status',
      'print_stats',
    ])).toEqual(allFeatures);
  });

  it('removes features whose required objects are missing', () => {
    expect(filterAvailableFeatures(allFeatures, [
      'display_status',
      'print_stats',
    ])).toEqual([
      Feature.PrintProgress,
      Feature.PrintingControls,
      Feature.Notifications,
      Feature.TemperatureSensors,
    ]);
  });

  it('does not require objects for temperature sensors', () => {
    expect(filterAvailableFeatures([Feature.TemperatureSensors], []))
      .toEqual([Feature.TemperatureSensors]);
  });
});
