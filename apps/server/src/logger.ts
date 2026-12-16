export interface Logger {
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

function line(level: string, message: string, context?: Record<string, unknown>): string {
  const base = `${new Date().toISOString()} ${level.padEnd(5)} ${message}`;
  return context ? `${base} ${JSON.stringify(context)}` : base;
}

export const consoleLogger: Logger = {
  info: (m, c) => console.log(line('INFO', m, c)),
  warn: (m, c) => console.warn(line('WARN', m, c)),
  error: (m, c) => console.error(line('ERROR', m, c)),
};

export const silentLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
