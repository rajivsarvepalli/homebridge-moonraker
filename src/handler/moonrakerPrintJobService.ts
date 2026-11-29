import { Service, Characteristic } from 'homebridge';
import type { CharacteristicValue } from 'homebridge';
import { MoonrakerPluginServiceContext } from '../model/serviceContext';
import { MoonrakerPluginService } from './moonrakerPluginService';
import { PrintJob } from '../model/config/printerConfig';
import { handleError } from '../util/exceptionHandler';
import { isPrintJobActive } from '../model/printerState';

/**
 * HomeKit switches that start a preconfigured Moonraker print file.
 *
 * HomeKit cannot select arbitrary files, so users configure named jobs and the
 * switch sends the corresponding filename to `/printer/print/start`.  The
 * switch is momentary and refuses to start while a print is already active.
 */
export class MoonrakerPrintJobService extends MoonrakerPluginService {
  public service: Service | undefined;
  Characteristic: typeof Characteristic;
  private readonly switches: Service[] = [];

  constructor(context: MoonrakerPluginServiceContext) {
    super(context);

    const { accessory, platform, config, log } = context;
    this.Characteristic = platform.Characteristic;

    if (config.printJobs.length === 0) {
      log.warn('Print Jobs is enabled but no printJobs are configured for %s', config.name);
      this.service = undefined;
      return;
    }

    for (const job of config.printJobs) {
      const serviceName = `Start ${job.name}`;
      const service = accessory.getService(serviceName)
        || accessory.addService(platform.Service.Switch, serviceName, serviceName);

      service.getCharacteristic(this.Characteristic.Name)
        .onGet(() => serviceName);
      service.getCharacteristic(this.Characteristic.On)
        .onGet(() => false)
        .onSet(value => this.handleSet(job, service, value));

      this.switches.push(service);
    }

    this.service = this.switches[0];
  }

  async handleSet(
    job: PrintJob,
    service: Service,
    value: CharacteristicValue,
  ): Promise<boolean> {
    if (value) {
      const printState = this.context.printerState.snapshot.printState;
      if (isPrintJobActive(printState)) {
        this.context.log.warn('Ignoring print job %s while printer is active (%s)',
          job.name, printState);
      } else {
        const started = await this.context.device.printFile(job.filename)
          .catch(handleError(this.context.log, this.context.config.moonrakerUrl, false));
        if (!started) {
          this.context.log.warn('Unable to start print job %s (%s)',
            job.name, job.filename);
        }
      }
    }

    service.updateCharacteristic(this.Characteristic.On, false);
    return false;
  }
}
