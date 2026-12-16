import { describe, expect, it } from 'vitest';
import { withRetry } from '../src/db/retry';
import { WriteQueue } from '../src/db/writeQueue';
import { recordingLogger } from './fakes';

describe('withRetry', () => {
  it('returns the value on first success without logging', async () => {
    const logger = recordingLogger();
    const result = await withRetry('op', () => Promise.resolve(42), { logger, delayMs: 0 });
    expect(result).toEqual({ ok: true, value: 42 });
    expect(logger.entries).toEqual([]);
  });

  it('retries exactly once and logs the first failure', async () => {
    const logger = recordingLogger();
    let attempts = 0;
    const result = await withRetry(
      'op',
      () => {
        attempts++;
        return attempts === 1 ? Promise.reject(new Error('blip')) : Promise.resolve('ok');
      },
      { logger, delayMs: 0 },
    );
    expect(result).toEqual({ ok: true, value: 'ok' });
    expect(attempts).toBe(2);
    expect(logger.entries.map((e) => e.level)).toEqual(['warn']);
  });

  it('gives up after two attempts without throwing', async () => {
    const logger = recordingLogger();
    let attempts = 0;
    const result = await withRetry(
      'op',
      () => {
        attempts++;
        return Promise.reject({ message: 'down', code: '08006' });
      },
      { logger, delayMs: 0 },
    );
    expect(attempts).toBe(2);
    expect(result).toEqual({ ok: false, error: { message: 'down', code: '08006' } });
    expect(logger.entries.map((e) => e.level)).toEqual(['warn', 'warn', 'error']);
  });
});

describe('WriteQueue', () => {
  it('runs tasks for one key in order and survives a throwing task', async () => {
    const logger = recordingLogger();
    const queue = new WriteQueue(logger);
    const order: string[] = [];
    const slow = () => new Promise<void>((r) => setTimeout(r, 5));

    void queue.enqueue('room', 'a', async () => {
      await slow();
      order.push('a');
    });
    void queue.enqueue('room', 'b', () => Promise.reject(new Error('bad')));
    void queue.enqueue('room', 'c', async () => {
      order.push('c');
    });
    await queue.drain();

    expect(order).toEqual(['a', 'c']);
    expect(logger.entries.some((e) => e.level === 'error' && e.message.includes('b'))).toBe(true);
  });
});
