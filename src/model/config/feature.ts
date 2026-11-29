/**
 * Features exposed by the plugin.  This enum lives in a separate module so the
 * printer configuration schema can validate per-printer feature overrides
 * without importing the plugin configuration module (which imports the printer
 * schema).
 */
export enum Feature {
  BedThermostat = 'Bed Thermostat',
  ExtruderThermostat = 'Extruder Thermostat',
  PrintProgress = 'Print Progress',
  PrintingControls = 'Print Controls',
  PreheatPresets = 'Preheat Presets',
  PrintJobs = 'Print Jobs',
  ChamberThermostat = 'Chamber Thermostat',
  HumiditySensors = 'Humidity Sensor(s)',
  Notifications = 'Notifications',
  TemperatureSensors = 'Temperature Sensor(s)',
}
