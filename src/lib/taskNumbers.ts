/**
 * src/lib/taskNumbers.ts — unique task keys (TF-001, TF-002 …).
 *
 * Numbers come from a Postgres sequence, so they are never reused (even after deletions) and two
 * people creating tasks at the same moment never get the same key. Keys are used to link GitHub
 * branches and pull requests to work items, so uniqueness matters.
 */
import prisma from '@/lib/prisma';

const format = (n: number) => `TF-${String(n).padStart(3, '0')}`;

async function ensureSequence() {
  // Starts after the highest existing key; harmless when the sequence already exists
  const [row] = await prisma.$queryRaw<{ start: number }[]>`
    SELECT (coalesce(max(CASE WHEN "taskNumber" ~ '^TF-[0-9]+$' THEN substring("taskNumber" from 4)::int END), 0) + 1)::int AS start
    FROM "Task"`;
  await prisma.$executeRawUnsafe(`CREATE SEQUENCE IF NOT EXISTS task_number_seq START WITH ${Math.max(1, Number(row?.start) || 1)}`);
}

/** Reserves `count` new task keys (1–500). */
export async function nextTaskNumbers(count = 1): Promise<string[]> {
  const n = Math.min(Math.max(Math.floor(count), 1), 500);
  const take = () =>
    prisma.$queryRaw<{ v: bigint }[]>`SELECT nextval('task_number_seq') AS v FROM generate_series(1, ${n}::int)`;
  let rows;
  try {
    rows = await take();
  } catch {
    await ensureSequence();
    rows = await take();
  }
  return rows.map(r => format(Number(r.v)));
}

export async function nextTaskNumber(): Promise<string> {
  return (await nextTaskNumbers(1))[0];
}
