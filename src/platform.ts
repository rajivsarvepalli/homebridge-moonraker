import { API, DynamicPlatformPlugin, Logger, PlatformAccessory, PlatformConfig, Service, Characteristic } from 'homebridge';
import { Agent } from 'https';

import { PLATFORM_NAME, PLUGIN_NAME } from './settings';
import { HomebridgeMoonrakerConfig, HomebridgeMoonrakerConfigSchema } from './model/config/config';
import { MoonrakerPrinterAccessory } from './accessories/printerAccessory';
import { MoonrakerClient } from 'moonraker-client';
import { verifyDeviceConnection } from './util/verifyDevice';
import { filterAvailableFeatures, getPrinterObjects } from './util/printerCapabilities';
import { isUniquePrinterIdentifiers, isUniquePrinterNames } from './validator/validateConfig';
import { PrinterConfig } from './model/config/printerConfig';
import { MoonrakerControlWebhook, ControlPrinter } from './webhook/controlWebhook';
import { ZodError } from 'zod';

/**
 * HomebridgePlatform
 * This class is the main constructor for your plugin, this is where you should
 * parse the user config and discover/register accessories with Homebridge.
 */
export class HomebridgeMoonrakerPlatform implements DynamicPlatformPlugin {
  public readonly Service: typeof Service = this.api.hap.Service;
  public readonly Characteristic: typeof Characteristic = this.api.hap.Characteristic;

  // this is used to track restored cached accessories
  public readonly accessories: PlatformAccessory[] = [];
  private readonly homebridgeMoonrakerConfig: HomebridgeMoonrakerConfig | undefined;
  private readonly printerClients: MoonrakerClient[] = [];
  private readonly printerRegistry = new Map<string, ControlPrinter>();
  private controlWebhook?: MoonrakerControlWebhook;

  constructor(
    public readonly log: Logger,
    public readonly config: PlatformConfig,
    public readonly api: API,
  ) {
    // only load if configured
    if (!config) {
      return;
    }

    try {
      this.homebridgeMoonrakerConfig = HomebridgeMoonrakerConfigSchema.parse(config);
    } catch (e) {
      if (e instanceof ZodError) {
        this.log.error(`Config is invalid. ${e.message}`);
      } else if (e instanceof Error) {
        this.log.error(`Unexpected error occured. See error message: ${e.message}`);
      } else {
        this.log.error(`Unexpected error occured. See error: ${JSON.stringify(e)}`);
      }

      this.log.debug('Config error occured. Error: %O', e);
      return;
    }

    this.log.debug('Finished initializing platform:', this.config.name);

    // When this event is fired it means Homebridge has restored all cached accessories from disk.
    // Dynamic Platform plugins should only register new accessories after this event was fired,
    // in order to ensure they weren't added to homebridge already. This event can also be used
    // to start discovery of new accessories.
    this.api.on('didFinishLaunching', () => {
      log.debug('Executed didFinishLaunching callback');
      // run the method to discover / register your devices as accessories
      this.discoverDevices();
    });

    this.api.on('shutdown', () => {
      this.closePrinterClients();
    });
  }

  /**
   * Closes every Moonraker client created by this platform. This cancels
   * websocket reconnect timers and removes client-owned event listeners when
   * Homebridge shuts down or restarts.
   */
  private closePrinterClients() {
    this.controlWebhook?.close().catch(e => this.log.debug('Unable to close control webhook: %O', e));
    this.controlWebhook = undefined;

    for (const client of this.printerClients.splice(0)) {
      try {
        const closable = client as MoonrakerClient & {
          close?: () => void;
          websocketClient?: { close?: () => void };
        };

        if (typeof closable.close === 'function') {
          closable.close();
        } else if (typeof closable.websocketClient?.close === 'function') {
          closable.websocketClient.close();
        }
      } catch (e) {
        this.log.debug('Unable to close printer client: %O', e);
      }
    }
  }

  /**
   * This function is invoked when homebridge restores cached accessories from disk at startup.
   * It should be used to setup event handlers for characteristics and update respective values.
   */
  configureAccessory(accessory: PlatformAccessory) {
    this.log.info('Loading accessory from cache:', accessory.displayName);

    // add the restored accessory to the accessories cache so we can track if it has already been registered
    this.accessories.push(accessory);
  }

  /**
   * Builds a Moonraker client with optional API-key and TLS settings.
   */
  private createPrinterClient(printer: PrinterConfig): MoonrakerClient {
    const headers = printer.apiKey
      ? { 'X-Api-Key': printer.apiKey }
      : undefined;
    const websocketOptions = printer.apiKey || printer.caCertificatePem
      ? {
        headers,
        ca: printer.caCertificatePem,
      }
      : undefined;
    const httpsAgent = printer.caCertificatePem
      ? new Agent({ ca: printer.caCertificatePem })
      : undefined;

    return new MoonrakerClient(
      {
        moonrakerUrl: printer.moonrakerUrl,
        httpTimeout: 5000,
        websocketConnectionOptions: websocketOptions,
      },
      {
        timeout: 5000,
        headers,
        httpsAgent,
      },
    );
  }

  /**
   * Starts the optional authenticated Shortcuts control webhook.
   */
  private async startControlWebhook(config: HomebridgeMoonrakerConfig) {
    const webhookConfig = config.controlWebhook;
    if (!webhookConfig?.enabled) {
      return;
    }

    if (!webhookConfig.token) {
      this.log.error('controlWebhook is enabled but no token is configured. Refusing to start the webhook.');
      return;
    }

    try {
      this.controlWebhook = new MoonrakerControlWebhook({
        log: this.log,
        config: webhookConfig,
        printers: this.printerRegistry,
      });
      const port = await this.controlWebhook.start();
      this.log.info('Control webhook listening on http://%s:%d/api/command',
        webhookConfig.bindAddress, port);
    } catch (error) {
      this.log.error('Unable to start control webhook: %O', error);
      this.controlWebhook = undefined;
    }
  }

  /**
   * Discover printers from the plugin config and register one accessory per printer.
   *
   * Accessories are registered even if a printer is not reachable at Homebridge startup.
   * Moonraker's websocket reconnects automatically, and every service tolerates failed
   * requests, so the accessory will start working as soon as the printer comes online.
   */
  private async discoverDevices() {
    try {
      const pluginConfig = this.homebridgeMoonrakerConfig;
      if (!pluginConfig) {
        return;
      }

      const { printers, features } = pluginConfig;

      if (!isUniquePrinterNames(printers) || !isUniquePrinterIdentifiers(printers)) {
        const identities = printers.map(printerConfig => ({
          name: printerConfig.name,
          id: printerConfig.id ?? printerConfig.name,
        }));
        this.log.error('Printer names and identifiers must be unique. See printers: %O.\n' +
        ' This plugin will not add any printers until the config is corrected', identities);
        return;
      }

      const configuredUuids = new Set<string>();

      for (const printer of printers) {
        const device = this.createPrinterClient(printer);
        this.printerClients.push(device);

        const uuid = this.api.hap.uuid.generate(printer.id ?? printer.name);
        configuredUuids.add(uuid);
        this.printerRegistry.set(printer.id ?? printer.name, {
          config: printer,
          device,
        });

        // Probe connectivity in the background and fetch capabilities in
        // parallel.  Accessories are registered even if either request fails.
        verifyDeviceConnection(this.log, device)
          .then(isPrinterUp => {
            if (isPrinterUp) {
              this.log.info('Successfully connected to printer with url: %s', device.config.moonrakerUrl);
            } else {
              this.log.warn('Printer with url: %s is not reachable yet; ' +
              'the accessory will continue to retry in the background', device.config.moonrakerUrl);
            }
          })
          .catch(e => {
            this.log.debug('Unexpected error while checking printer connectivity: %O', e);
          });

        const configuredFeatures = printer.features ?? features;
        const availableObjects = printer.autoDetectFeatures
          ? await getPrinterObjects(device)
          : undefined;
        const activeFeatures = filterAvailableFeatures(configuredFeatures, availableObjects);

        if (availableObjects) {
          this.log.debug('Printer objects for %s: %O', printer.name, availableObjects);
          const skipped = configuredFeatures.filter(feature => !activeFeatures.includes(feature));
          if (skipped.length > 0) {
            this.log.warn('Skipping unsupported features for %s: %O',
              printer.name, skipped);
          }
        }

        const existingAccessory = this.accessories.find(accessory => accessory.UUID === uuid);

        if (existingAccessory) {
          // the accessory already exists. Update the display name if the
          // user renamed the printer but kept a stable id.
          if (existingAccessory.displayName !== printer.name) {
            existingAccessory.displayName = printer.name;
          }
          this.log.info('Restoring existing accessory from cache: %s', existingAccessory.displayName);
          new MoonrakerPrinterAccessory(
            this, existingAccessory, this.log, printer, activeFeatures, device);
        } else {
          // register the accessory
          this.log.info('Adding new accessory: %s', printer.name);
          const accessory = new this.api.platformAccessory(printer.name, uuid);

          new MoonrakerPrinterAccessory(this, accessory, this.log, printer, activeFeatures, device);
          this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
        }
      }

      // Remove cached accessories for printers that are no longer configured.
      const staleAccessories = this.accessories.filter(accessory => !configuredUuids.has(accessory.UUID));
      if (staleAccessories.length > 0) {
        this.log.info('Removing %d stale accessory/accessories from cache', staleAccessories.length);
        this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, staleAccessories);
      }

      await this.startControlWebhook(pluginConfig);
    } catch (e) {
      if (e instanceof Error) {
        this.log.error(`Unexpected error occured. See error message: ${e.message}`);
      } else {
        this.log.error(`Unexpected error occured. See error: ${JSON.stringify(e)}`);
      }

      this.log.debug('Unexpected error occured. Error: %O', e);
    }
  }
}
