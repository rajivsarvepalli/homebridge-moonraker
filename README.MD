<p align="center">
   <a href="https://homebridge.io/"><img src="https://raw.githubusercontent.com/homebridge/branding/latest/logos/homebridge-wordmark-logo-vertical.png" height="150"></a>
</p>
<span align="center">

# homebridge-moonraker
Homebridge plugin to control [Moonraker](https://moonraker.readthedocs.io/) enabled 3D printers

[![npm](https://img.shields.io/npm/v/homebridge-moonraker/latest?label=latest)](https://www.npmjs.com/package/homebridge-moonraker)
[![npm](https://img.shields.io/npm/dt/homebridge-moonraker)](https://www.npmjs.com/package/homebridge-moonraker)
[![build status](https://github.com/rajivsarvepalli/homebridge-moonraker/actions/workflows/build.yml/badge.svg)](https://github.com/rajivsarvepalli/homebridge-moonraker/actions/workflows/build.yml)
[![verified-by-homebridge](https://badgen.net/badge/homebridge/verified/purple)](https://github.com/homebridge/homebridge/wiki/Verified-Plugins)
</span>


<span align="left">

### :house: Homebridge Moonraker

Homebridge Moonraker is a Homebridge plugin designed to enable HomeKit integrations (Apple Home)
with Moonraker-enabled 3D printers. [Moonraker](https://moonraker.readthedocs.io/) is a web server developed for the
[Klipper](https://www.klipper3d.org/) 3D printing firmware.

Below is a summary of the accessories/features that homebridge-moonraker provides:

* A thermostat for the bed heater.
* A thermostat for the extruder heater.
* An optional thermostat for a chamber heater.
* A read-only battery-level accessory for print progress (0-100%).
* A switch that pauses/resumes the active print.
* An optional explicit Cancel Print switch (disabled per printer with `allowCancelPrint`).
* Optional preheat preset switches (for example Preheat PLA).
* Optional switches to start preconfigured print jobs.
* An opt-in Emergency Stop switch that sends Klipper's M112 command.
* Contact sensors for print complete, print paused, print cancelled, print error, printer offline, and filament out events.
* Custom contact sensors for additional Klipper binary objects, such as an enclosure door.
* An optional Nozzle Maintenance accessory when `nozzleLifetimeHours` is configured.
* An optional Filament Remaining accessory when `filamentSpoolLengthMm` is configured.
* A temperature sensor for the chamber.
* Optional humidity sensors when `humiditySensors` is configured.

Multiple printers for a single plugin instance are supported.

I would recommend running [homebridge-camera-ui](https://github.com/seydx/homebridge-camera-ui/tree/master) to have your printer camera
available on Homebridge and Apple Home. You can supply a URL inside the config of this plugin
to notify Camera.UI to trigger recordings for printer failures.

### :books: Documentation

Refer to the [:package: Installing](#package-installing) section to understand how to install and configure this library.

The following features are available via accessories (each one is opted into via the plugin configuration):

* A thermostat for the bed heater - which can control your bed heater.
* A thermostat for the extruder heater - which can control your extruder heater.
* An optional chamber heater thermostat when `chamberHeaterName` is configured.
* A read-only print progress accessory - represented as a HomeKit battery percentage.
* A temperature sensor for the chamber.
* Optional humidity sensors when `humiditySensors` is configured.
* Contact sensors for print complete, print paused, print cancelled, and print error occurrences. These sensors can be enabled for notifications inside Apple Home to provide printer status changes directly to your phone.
* A Printer Offline contact sensor so you can automate actions when the printer disconnects.
* An optional Filament Out contact sensor when you configure `filamentSwitchSensors`.
* Optional custom contact sensors when you configure `contactSensors`.
* Print controls:
  * Turning the "Print Controls" switch on resumes a paused print.
  * Turning it off pauses a printing job.
  * The separate "Print Controls Cancel" switch cancels a print. It is a momentary action and resets immediately; set `allowCancelPrint` to `false` to hide it entirely.
  * Changing the print progress accessory does not pause, resume, or cancel a print.
* Preheat presets: one momentary switch per configured `preheatPresets` entry. Selecting a preset sets the configured bed, extruder, and optional chamber targets.
* Print jobs: one momentary switch per configured `printJobs` entry. The switch starts the configured G-code file and refuses to start while a print is already active.
* Emergency Stop: only created when `enableEmergencyStop` is `true`. It sends `M112` and resets immediately.


### Upgrading from 1.x print controls

Earlier versions exposed print controls as a lightbulb whose brightness represented
progress, with Off pausing the print and brightness 100% cancelling it.  Those
overloaded semantics are replaced by separate switches and a read-only progress
accessory.  The plugin removes the old generated lightbulb and humidity-progress
services from existing accessories automatically, but existing HomeKit scenes that
target the old lightbulb should be updated to use the new switches.

### Configuration notes

* `allowCancelPrint` (default `true`) controls whether the explicit Cancel Print switch is created.
* `filamentSwitchSensors` is a list of Klipper `filament_switch_sensor` names (with or without the `filament_switch_sensor ` prefix). A Filament Out sensor is created for any configured sensor.
* The camera recording URL is triggered on cancellation, error, and successful completion.
* `notifyCameraToRecordUrl` still works with homebridge-camera-ui or any compatible motion/recording endpoint.
* `id` is an optional stable accessory identity. Set it before renaming a printer so the accessory UUID, scenes, and automations remain stable. If omitted, the printer name is used.
* `features` can be set per printer to override the global feature list.
* `autoDetectFeatures` (default `true`) queries Moonraker's loaded printer objects and hides features the printer cannot support. Falls back to the configured features if detection fails.
* `apiKey` is sent as the `X-Api-Key` header. The websocket is identified with Moonraker after connecting so protected printer objects can be subscribed to.
* `caCertificatePem` accepts a PEM-encoded CA certificate for printers using a private CA. Certificate validation remains enabled.
* `preheatPresets` is a list of `{ name, bedTemperature?, extruderTemperature?, chamberTemperature? }` objects. At least one temperature must be set.
* `printJobs` is a list of `{ name, filename }` objects. Filenames are relative to Moonraker's G-code directory; absolute paths and `..` segments are rejected.
* `enableEmergencyStop` (default `false`) creates the Emergency Stop switch. Use with care.
* `chamberHeaterName` and `maxChamberHeaterTemp` configure a chamber heater for preheat presets and thermostat control.
* `contactSensors` supports additional binary Klipper objects as HomeKit contact sensors. For example, `{ "name": "Enclosure Door", "moonrakerObject": "filament_switch_sensor door", "field": "filament_detected", "activeWhenTrue": false }`.
* `humiditySensors` exposes Klipper humidity objects as HomeKit HumiditySensors, for example `{ "name": "Chamber Humidity", "moonrakerName": "bme280 chamber" }`.
* `nozzleLifetimeHours` enables a Nozzle Maintenance FilterMaintenance accessory. Completed print time is accumulated and persisted in Homebridge storage; use the HomeKit reset action to start a fresh interval.
* `filamentSpoolLengthMm` enables a Filament Remaining battery accessory. The current job's `filament_used` is accumulated on completion and persisted; use the Reset Filament Remaining switch when replacing a spool.

### :link: Shortcuts webhook

The optional webhook lets Apple Shortcuts, Siri, or other local automation tools send printer commands without a HomeKit scene. It is disabled by default.

```json
"controlWebhook": {
  "enabled": true,
  "bindAddress": "127.0.0.1",
  "port": 8585,
  "token": "replace-with-a-long-random-token"
}
```

Send a POST request to `/api/command` with a bearer token:

```sh
curl -X POST http://127.0.0.1:8585/api/command \
  -H 'Authorization: Bearer replace-with-a-long-random-token' \
  -H 'Content-Type: application/json' \
  -d '{"printer":"stable-printer-id","command":"start","job":"Benchy"}'
```

Supported commands: `pause`, `resume`, `cancel`, `start` (requires `job`), `preheat` (requires `preset`), and `emergencyStop`. The printer can be selected by its stable `id` or its name. The webhook refuses to start or preheat while a print is active.

Keep `bindAddress` at `127.0.0.1` unless you explicitly need LAN access, and use a strong token.

### :package: Installing
If you are new to Homebridge, please first read the [Homebridge](https://homebridge.io/) [documentation](https://github.com/homebridge/homebridge/wiki) and installation instructions before proceeding.

If you have installed the [Homebridge Config UI](https://github.com/homebridge/homebridge-config-ui-x), you can install this plugin by going to the `Plugins` tab and searching for `homebridge-moonraker` and installing it. Configuration is available via that same UI post-installation.

This plugin supports Node.js 18.17+ and 20.9+, as well as Node.js 22 or newer. Node.js 22+ is recommended.

### :construction_worker: Contributing

Contributions are welcome.
Please open a [PR](https://github.com/rajivsarvepalli/homebridge-moonraker/pulls) or an [issue](https://github.com/rajivsarvepalli/homebridge-moonraker/issues) to discuss further.

To run the checks locally:

```sh
npm install
npm run lint
npm run build
npm test
```


### :closed_book: License

Distributed under the terms of the [APACHE](https://www.apache.org/licenses/LICENSE-2.0) license.


### :boom: Issues

If you encounter any issues or problems,
please [file an issue](https://github.com/rajivsarvepalli/homebridge-moonraker/issues) along with a detailed description.

</span>

