import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryRaw = vi.fn();
const executeRawUnsafe = vi.fn();
vi.mock('@/lib/prisma', () => ({ default: { $queryRaw: (...a: unknown[]) => queryRaw(...a), $executeRawUnsafe: (...a: unknown[]) => executeRawUnsafe(...a) } }));

const { nextTaskNumber, nextTaskNumbers } = await import('@/lib/taskNumbers');

describe('task keys come from the database sequence', () => {
  beforeEach(() => {
    queryRaw.mockReset();
    executeRawUnsafe.mockReset();
  });

  it('formats keys as TF-001 and keeps big numbers whole', async () => {
    queryRaw.mockResolvedValueOnce([{ v: BigInt(7) }]);
    expect(await nextTaskNumber()).toBe('TF-007');
    queryRaw.mockResolvedValueOnce([{ v: BigInt(12345) }]);
    expect(await nextTaskNumber()).toBe('TF-12345');
  });

  it('reserves several keys at once', async () => {
    queryRaw.mockResolvedValueOnce([{ v: BigInt(41) }, { v: BigInt(42) }, { v: BigInt(43) }]);
    expect(await nextTaskNumbers(3)).toEqual(['TF-041', 'TF-042', 'TF-043']);
  });

  it('creates the sequence once if it is missing, then retries', async () => {
    queryRaw
      .mockRejectedValueOnce(new Error('relation "task_number_seq" does not exist'))
      .mockResolvedValueOnce([{ start: 10 }])
      .mockResolvedValueOnce([{ v: BigInt(10) }]);
    expect(await nextTaskNumber()).toBe('TF-010');
    expect(executeRawUnsafe).toHaveBeenCalledWith('CREATE SEQUENCE IF NOT EXISTS task_number_seq START WITH 10');
  });
});
