import type { Logger } from '../logger';

export interface DbError {
  message: string;
  code?: string | undefined;
}

export type DbResult<T> = { ok: true; value: T } | { ok: false; error: DbError };

export class DbOperationError extends Error implements DbError {
  readonly code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'DbOperationError';
    this.code = code;
  }
}

export function toDbError(error: unknown): DbError {
  if (error instanceof DbOperationError) return { message: error.message, code: error.code };
  if (error instanceof Error) return { message: error.message };
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message: unknown }).message;
    const code = 'code' in error ? (error as { code: unknown }).code : undefined;
    return {
      message: typeof message === 'string' ? message : 'Unknown database error',
      code: typeof code === 'string' ? code : undefined,
    };
  }
  return { message: String(error) };
}

export interface RetryOptions {
  logger: Logger;
  /** Extra attempts after the first. The spec asks for one retry. */
  retries?: number;
  delayMs?: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs a database operation, retrying once on failure. It never throws:
 * a failed write is logged and reported as { ok: false } so the game goes on.
 * Every operation passed here must be idempotent, because a retry can follow
 * an attempt that actually succeeded but whose response was lost.
 */
export async function withRetry<T>(
  label: string,
  op: () => Promise<T>,
  { logger, retries = 1, delayMs = 250 }: RetryOptions,
): Promise<DbResult<T>> {
  let lastError: DbError = { message: 'not attempted' };
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return { ok: true, value: await op() };
    } catch (error) {
      lastError = toDbError(error);
      const willRetry = attempt < retries;
      logger.warn(`db ${label} failed${willRetry ? ', retrying' : ', giving up'}`, {
        attempt: attempt + 1,
        error: lastError.message,
        code: lastError.code,
      });
      if (willRetry && delayMs > 0) await sleep(delayMs);
    }
  }
  logger.error(`db ${label} failed after ${retries + 1} attempts`, {
    error: lastError.message,
    code: lastError.code,
  });
  return { ok: false, error: lastError };
}
