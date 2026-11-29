import { createServer, IncomingMessage, ServerResponse, Server } from 'http';
import { AddressInfo } from 'net';
import { timingSafeEqual } from 'crypto';
import type { Logger } from 'homebridge';
import type { MoonrakerClient } from 'moonraker-client';
import { ControlWebhookConfig } from '../model/config/config';
import { PreheatPreset, PrintJob, PrinterConfig } from '../model/config/printerConfig';
import { isPrintJobActive, normalizePrintState, PrintState } from '../model/printerState';

export interface ControlPrinter {
  config: PrinterConfig;
  device: MoonrakerClient;
}

interface ControlWebhookOptions {
  log: Logger;
  config: ControlWebhookConfig;
  printers: Map<string, ControlPrinter>;
}

const MAX_BODY_BYTES = 16 * 1024;
const COMMANDS = new Set(['pause', 'resume', 'cancel', 'preheat', 'start', 'emergencyStop']);

class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

/**
 * Authenticated local HTTP endpoint for Apple Shortcuts/Siri automations.
 *
 * POST /api/command
 * {
 *   "printer": "stable-id-or-name",
 *   "command": "pause" | "resume" | "cancel" | "preheat" | "start" | "emergencyStop",
 *   "preset": "PLA",   // for preheat
 *   "job": "Benchy"   // for start
 * }
 *
 * The token is supplied as `Authorization: Bearer <token>` or
 * `X-Moonraker-Token: <token>`.  The server binds to localhost by default.
 */
export class MoonrakerControlWebhook {
  private server?: Server;
  private readonly token: Buffer;
  private readonly printers: Map<string, ControlPrinter>;

  constructor(private readonly options: ControlWebhookOptions) {
    if (!options.config.token) {
      throw new Error('controlWebhook.token is required when controlWebhook is enabled');
    }

    this.token = Buffer.from(options.config.token);
    this.printers = options.printers;
  }

  async start(): Promise<number> {
    if (this.server) {
      return this.port();
    }

    this.server = createServer((request, response) => {
      void this.handleRequest(request, response);
    });

    await new Promise<void>((resolve, reject) => {
      const server = this.server!;
      const onError = (error: Error) => reject(error);
      server.once('error', onError);
      server.listen(this.options.config.port, this.options.config.bindAddress, () => {
        server.removeListener('error', onError);
        resolve();
      });
    });

    return this.port();
  }

  async close(): Promise<void> {
    const server = this.server;
    if (!server) {
      return;
    }

    this.server = undefined;
    await new Promise<void>((resolve, reject) => {
      server.close(error => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }

  private port(): number {
    const address = this.server?.address();
    return address && typeof address === 'object'
      ? (address as AddressInfo).port
      : this.options.config.port;
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse) {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');

      if (request.method === 'GET' && url.pathname === '/health') {
        return this.sendJson(response, 200, { ok: true });
      }

      if (request.method !== 'POST' || url.pathname !== '/api/command') {
        throw new HttpError(404, 'Not found');
      }

      if (!this.isAuthorized(request)) {
        throw new HttpError(401, 'Unauthorized');
      }

      let body: unknown;
      try {
        body = JSON.parse(await readBody(request));
      } catch (error) {
        if (error instanceof Error && error.message === 'Payload too large') {
          throw new HttpError(413, 'Payload too large');
        }
        throw new HttpError(400, 'Request body must be valid JSON');
      }

      if (!isRecord(body) || typeof body.printer !== 'string' || typeof body.command !== 'string') {
        throw new HttpError(400, 'printer and command are required strings');
      }

      if (!COMMANDS.has(body.command)) {
        throw new HttpError(400, `Unsupported command: ${body.command}`);
      }

      const printer = this.findPrinter(body.printer);
      if (!printer) {
        throw new HttpError(404, `Unknown printer: ${body.printer}`);
      }

      const result = await this.executeCommand(printer, body.command, body);

      return this.sendJson(response, 200, {
        ok: true,
        printer: printer.config.id ?? printer.config.name,
        command: body.command,
        result,
      });
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof HttpError
        ? error.message
        : 'Unexpected webhook error';
      if (!(error instanceof HttpError)) {
        this.options.log.debug('Control webhook error: %O', error);
      }
      return this.sendJson(response, status, { ok: false, error: message });
    }
  }

  private async executeCommand(
    printer: ControlPrinter,
    command: string,
    body: Record<string, unknown>,
  ): Promise<boolean> {
    switch (command) {
      case 'pause':
        return this.requireSuccess(await printer.device.pausePrint(), 'unable to pause print');
      case 'resume':
        return this.requireSuccess(await printer.device.resumePrint(), 'unable to resume print');
      case 'cancel':
        return this.requireSuccess(await printer.device.cancelPrint(), 'unable to cancel print');
      case 'preheat': {
        if (typeof body.preset !== 'string') {
          throw new HttpError(400, 'preset is required for preheat');
        }
        const preset = printer.config.preheatPresets.find(candidate => candidate.name === body.preset);
        if (!preset) {
          throw new HttpError(404, `Unknown preset: ${body.preset}`);
        }
        await this.requireIdle(printer);
        return this.applyPreheat(printer, preset);
      }
      case 'start': {
        if (typeof body.job !== 'string') {
          throw new HttpError(400, 'job is required for start');
        }
        const job = printer.config.printJobs.find(candidate => candidate.name === body.job);
        if (!job) {
          throw new HttpError(404, `Unknown job: ${body.job}`);
        }
        await this.requireIdle(printer);
        return this.startJob(printer, job);
      }
      case 'emergencyStop':
        return this.requireSuccess(await printer.device.sendGcode('M112'), 'unable to send M112');
      default:
        throw new HttpError(400, `Unsupported command: ${command}`);
    }
  }

  private async startJob(printer: ControlPrinter, job: PrintJob): Promise<boolean> {
    const started = await printer.device.printFile(job.filename);
    return this.requireSuccess(started, `unable to start job ${job.name}`);
  }

  private async applyPreheat(printer: ControlPrinter, preset: PreheatPreset): Promise<boolean> {
    const results: boolean[] = [];

    if (preset.bedTemperature !== undefined) {
      const target = Math.min(preset.bedTemperature, printer.config.maxBedHeaterTemp);
      results.push(await printer.device.setBedTemperature(target));
    }
    if (preset.extruderTemperature !== undefined) {
      const target = Math.min(preset.extruderTemperature, printer.config.maxExtruderHeaterTemp);
      results.push(await printer.device.setExtruderTemperature(target));
    }
    if (preset.chamberTemperature !== undefined && printer.config.chamberHeaterName) {
      const target = Math.min(preset.chamberTemperature, printer.config.maxChamberHeaterTemp);
      results.push(await printer.device.sendGcode(
        `SET_HEATER_TEMPERATURE HEATER=${printer.config.chamberHeaterName} TARGET=${target}`,
      ));
    }

    return this.requireSuccess(results.every(Boolean), 'one or more heater commands failed');
  }

  private async requireIdle(printer: ControlPrinter): Promise<void> {
    const state = await this.fetchPrintState(printer);
    if (state === 'unknown') {
      throw new HttpError(503, 'Unable to determine printer state');
    }
    if (isPrintJobActive(state)) {
      throw new HttpError(409, `Printer is busy (${state})`);
    }
  }

  private async fetchPrintState(printer: ControlPrinter): Promise<PrintState> {
    try {
      const response = await printer.device.httpRequest({
        method: 'get',
        url: '/printer/objects/query',
        params: {
          print_stats: 'state',
        },
      });
      const state = response?.data?.result?.status?.print_stats?.state;
      return normalizePrintState(state);
    } catch (error) {
      this.options.log.debug('Unable to query printer state from webhook: %O', error);
      return 'unknown';
    }
  }

  private requireSuccess(success: boolean, message: string): boolean {
    if (!success) {
      throw new HttpError(409, message);
    }
    return true;
  }

  private isAuthorized(request: IncomingMessage): boolean {
    const authorization = request.headers.authorization;
    const headerToken = request.headers['x-moonraker-token'];
    const provided = typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length)
      : typeof headerToken === 'string'
        ? headerToken
        : '';

    const providedBuffer = Buffer.from(provided);
    return providedBuffer.length === this.token.length
      && timingSafeEqual(providedBuffer, this.token);
  }

  private sendJson(response: ServerResponse, status: number, body: Record<string, unknown>) {
    response.statusCode = status;
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    response.end(JSON.stringify(body));
  }

  private findPrinter(identifier: string): ControlPrinter | undefined {
    const matches = Array.from(this.printers.values()).filter(entry => {
      return entry.config.id === identifier || entry.config.name === identifier;
    });

    return matches.length === 1 ? matches[0] : undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let body = '';
    let settled = false;

    request.setEncoding('utf8');
    request.on('data', chunk => {
      if (settled) {
        return;
      }
      size += Buffer.byteLength(chunk);
      if (size > MAX_BODY_BYTES) {
        settled = true;
        reject(new Error('Payload too large'));
        request.destroy();
        return;
      }
      body += chunk;
    });
    request.on('end', () => {
      if (!settled) {
        resolve(body);
      }
    });
    request.on('error', error => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });
}
