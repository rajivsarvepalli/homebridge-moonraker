import { Service, Characteristic } from 'homebridge';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from './moonrakerPluginService';
import axios from 'axios';
import {
  PrinterStateSnapshot,
  PrintState,
  isTerminalPrintState,
} from '../model/printerState';

interface NotificationState {
  printState: PrintState;
  complete: boolean;
  paused: boolean;
  cancelled: boolean;
  error: boolean;
  offline: boolean;
  filamentOut: boolean;
  contactSensors: Record<string, boolean>;
}

/**
 * Contact sensors for printer state transitions.
 *
 * These sensors are intended for HomeKit notifications and automations:
 * - Print Complete: fires once when a print finishes successfully.
 * - Print Paused: fires when a print is paused and clears when printing resumes.
 * - Print Canceled / Print Error: terminal failure events.
 * - Printer Offline: tracks websocket connectivity.
 * - Filament Out: optional, based on configured Klipper filament sensors.
 *
 * A camera recording URL, when configured, is triggered on cancellation, error,
 * and successful completion.  Notifications are deduplicated by tracking the
 * last reported print state.
 */
export class MoonrakerNotificationService extends MoonrakerPluginService {
  public service: Service;
  Characteristic: typeof Characteristic;
  state: NotificationState;

  private readonly completeService: Service;
  private readonly pausedService: Service;
  private readonly cancelService: Service;
  private readonly errorService: Service;
  private readonly offlineService: Service;
  private readonly filamentService?: Service;
  private readonly customContactServices = new Map<string, Service>();

  constructor(private readonly name: string, context: MoonrakerPluginServiceContext) {
    super(context);

    const { platform, printerState, config } = context;
    this.Characteristic = platform.Characteristic;

    const completeName = 'Print Complete';
    const pausedName = 'Print Paused';
    const cancelName = 'Print Canceled';
    const errorName = 'Print Error';
    const offlineName = 'Printer Offline';

    const completeService = this.addContactSensor(completeName);
    const pausedService = this.addContactSensor(pausedName);
    const cancelService = this.addContactSensor(cancelName);
    const errorService = this.addContactSensor(errorName);
    const offlineService = this.addContactSensor(offlineName);

    this.service = cancelService;
    this.completeService = completeService;
    this.pausedService = pausedService;
    this.cancelService = cancelService;
    this.errorService = errorService;
    this.offlineService = offlineService;
    this.filamentService = config.filamentSwitchSensors.length > 0
      ? this.addContactSensor('Filament Out')
      : undefined;

    for (const sensor of config.contactSensors) {
      this.customContactServices.set(sensor.name, this.addContactSensor(sensor.name));
    }

    this.state = {
      printState: 'unknown',
      complete: false,
      paused: false,
      cancelled: false,
      error: false,
      offline: true,
      filamentOut: false,
      contactSensors: {},
    };

    printerState.subscribe(this.handleStateUpdate.bind(this));
  }

  handleStateUpdate(next: PrinterStateSnapshot) {
    const previousState = this.state.printState;
    const printState = next.printState;
    const complete = printState === 'complete';
    const paused = printState === 'paused';
    const cancelled = printState === 'cancelled';
    const error = printState === 'error';
    const offline = !next.online;
    const filamentOut = next.filamentOut;
    const contactSensors = next.contactSensors;

    const contactSensorsChanged = Object.keys(contactSensors).some(name => {
      return contactSensors[name] !== this.state.contactSensors[name];
    }) || Object.keys(this.state.contactSensors).some(name => {
      return !(name in contactSensors);
    });

    if (
      complete === this.state.complete
      && paused === this.state.paused
      && cancelled === this.state.cancelled
      && error === this.state.error
      && offline === this.state.offline
      && filamentOut === this.state.filamentOut
      && printState === this.state.printState
      && !contactSensorsChanged
    ) {
      return;
    }

    this.state = {
      printState,
      complete,
      paused,
      cancelled,
      error,
      offline,
      filamentOut,
      contactSensors,
    };

    this.updateContactSensor(this.completeService, complete);
    this.updateContactSensor(this.pausedService, paused);
    this.updateContactSensor(this.cancelService, cancelled);
    this.updateContactSensor(this.errorService, error);
    this.updateContactSensor(this.offlineService, offline);
    if (this.filamentService) {
      this.updateContactSensor(this.filamentService, filamentOut);
    }

    for (const [name, service] of this.customContactServices) {
      this.updateContactSensor(service, contactSensors[name] ?? false);
    }

    if (isTerminalPrintState(printState) && printState !== previousState) {
      this.notifyCamera();
    }
  }

  private addContactSensor(sensorName: string): Service {
    const { accessory, platform } = this.context;
    const service = accessory.getService(sensorName)
      || accessory.addService(platform.Service.ContactSensor, sensorName, sensorName);

    service.getCharacteristic(this.Characteristic.Name)
      .onGet(() => sensorName);
    service.getCharacteristic(this.Characteristic.ContactSensorState)
      .onGet(() => this.contactSensorState(this.currentSensorValue(sensorName)));

    return service;
  }

  private currentSensorValue(sensorName: string): boolean {
    switch (sensorName) {
      case 'Print Complete':
        return this.state.complete;
      case 'Print Paused':
        return this.state.paused;
      case 'Print Canceled':
        return this.state.cancelled;
      case 'Print Error':
        return this.state.error;
      case 'Printer Offline':
        return this.state.offline;
      case 'Filament Out':
        return this.state.filamentOut;
      default:
        return this.state.contactSensors[sensorName] ?? false;
    }
  }

  private updateContactSensor(service: Service, active: boolean) {
    service.updateCharacteristic(
      this.Characteristic.ContactSensorState,
      this.contactSensorState(active),
    );
  }

  private contactSensorState(active: boolean) {
    return active
      ? this.Characteristic.ContactSensorState.CONTACT_DETECTED
      : this.Characteristic.ContactSensorState.CONTACT_NOT_DETECTED;
  }

  private notifyCamera() {
    const notifyCameraUrl = this.context.config.notifyCameraToRecordUrl;
    if (!notifyCameraUrl) {
      return;
    }

    axios.request({
      method: 'GET',
      url: notifyCameraUrl,
    }).catch((e: unknown) => {
      this.context.log.debug('Unable to notify camera recording url: %s due to error: %O',
        notifyCameraUrl, e);
    });
  }
}
