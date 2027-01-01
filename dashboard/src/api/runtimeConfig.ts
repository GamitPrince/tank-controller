// What the dashboard learns when it starts, from /config.json beside the page.
//
// The file holds what differs between test and live, so that one build works in
// both, and it is written when the dashboard is hosted (S-204). Its numbers are
// not secret, because everybody who opens the page can read them, but they stay
// out of this repository. Only the login mode needs the file.

/** A setting is missing or wrong. The message names the setting, never its value. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const FIELDS = ['userPoolId', 'userPoolClientId', 'tankId', 'deviceId'] as const;

export type RuntimeConfig = Readonly<Record<(typeof FIELDS)[number], string>>;

export const CONFIG_PATH = '/config.json';
const SERVER_ERRORS = 500;
/** How config.example.json marks a value that is still to be filled in. */
const PLACEHOLDER_START = '<';

/** The checked settings. A missing one stops the page; nothing is made up. */
export function parseRuntimeConfig(content: unknown): RuntimeConfig {
  const given = (content ?? {}) as Record<string, unknown>;
  const entries = FIELDS.map((field) => {
    const value = given[field];
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text || text.startsWith(PLACEHOLDER_START)) {
      throw new ConfigError(`${CONFIG_PATH} needs ${field} as text`);
    }
    return [field, text];
  });
  return Object.fromEntries(entries) as RuntimeConfig;
}

/**
 * Reads the file. A ConfigError means that it is missing or wrong; any other
 * error means that it could not be fetched now, so a reload may help.
 */
export async function loadRuntimeConfig(
  send: (input: string, init: RequestInit) => Promise<Response> = (input, init) =>
    globalThis.fetch(input, init),
): Promise<RuntimeConfig> {
  const response = await send(CONFIG_PATH, { cache: 'no-store' });
  if (response.status >= SERVER_ERRORS) throw new Error(`${CONFIG_PATH}: HTTP ${response.status}`);
  if (!response.ok) throw new ConfigError(`${CONFIG_PATH} is missing`);

  const body = await response.text();
  let content: unknown;
  try {
    content = JSON.parse(body);
  } catch {
    // A web server often answers a missing file with the start page and "200 OK".
    throw new ConfigError(`${CONFIG_PATH} is missing or not JSON`);
  }
  return parseRuntimeConfig(content);
}

let loaded: RuntimeConfig | null = null;

/** Called once at the start, before the modules that read the settings are loaded. */
export function setRuntimeConfig(config: RuntimeConfig | null): void {
  loaded = config;
}

export function runtimeConfig(): RuntimeConfig | null {
  return loaded;
}
