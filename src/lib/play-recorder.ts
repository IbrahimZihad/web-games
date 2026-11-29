import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";

interface PlayRecord {
  gameId: number;
  userId: number | null;
  sessionFingerprint: string | null;
  playedAt: Date;
}

type RecordPlayResult = "accepted" | "not-found" | "busy";

const pending: PlayRecord[] = [];
let flushTimer: NodeJS.Timeout | null = null;
let flushPromise: Promise<void> | null = null;
let retryDelayMs = 250;

function envInteger(name: string, fallback: number, min: number, max: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.min(max, Math.max(min, Math.trunc(value))) : fallback;
}

const flushIntervalMs = envInteger("PLAY_HISTORY_FLUSH_INTERVAL_MS", 250, 50, 5_000);
const maxBatchSize = envInteger("PLAY_HISTORY_MAX_BATCH_SIZE", 1_000, 1, 5_000);
const maxQueueSize = envInteger("PLAY_HISTORY_MAX_QUEUE_SIZE", 20_000, 100, 100_000);

async function loadPublishedGames(): Promise<Record<string, true>> {
  const games = await prisma.game.findMany({
    where: { status: "PUBLISHED" },
    select: { id: true },
  });
  return Object.fromEntries(games.map((game) => [String(game.id), true as const]));
}

const getPublishedGames = unstable_cache(loadPublishedGames, ["published-game-lookup"], {
  tags: ["catalog"],
  revalidate: 30,
});

function isForeignKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2003";
}

async function insertBatch(records: PlayRecord[]): Promise<void> {
  try {
    await prisma.playHistory.createMany({
      data: records.map((record) => ({
        gameId: record.gameId,
        userId: record.userId,
        sessionFingerprint: record.sessionFingerprint,
        playedAt: record.playedAt,
      })),
    });
    return;
  } catch (error) {
    if (!isForeignKeyError(error)) throw error;
  }

  for (const record of records) {
    await prisma.$executeRaw`
      INSERT INTO PlayHistory (gameId, userId, sessionFingerprint, playedAt, countedAt)
      SELECT g.id, u.id, ${record.sessionFingerprint}, ${record.playedAt}, NULL
      FROM Game AS g
      LEFT JOIN User AS u ON u.id = ${record.userId} AND u.isActive = true
      WHERE g.id = ${record.gameId} AND g.status = 'PUBLISHED'
    `;
  }
}

function flushQueue(): Promise<void> {
  if (flushPromise) return flushPromise;

  flushPromise = (async () => {
    while (pending.length) {
      const batch = pending.splice(0, maxBatchSize);
      try {
        await insertBatch(batch);
        retryDelayMs = 250;
      } catch (error) {
        pending.unshift(...batch);
        console.error("Play-history batch write failed; retrying.", error);
        await new Promise((resolveDelay) => setTimeout(resolveDelay, retryDelayMs));
        retryDelayMs = Math.min(retryDelayMs * 2, 5_000);
      }
    }
  })().finally(() => {
    flushPromise = null;
  });

  return flushPromise;
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushQueue();
  }, flushIntervalMs);
}

export async function recordPlayEvent(
  record: Omit<PlayRecord, "playedAt"> & { playedAt?: Date },
): Promise<RecordPlayResult> {
  const publishedGames = await getPublishedGames();
  if (!publishedGames[String(record.gameId)]) return "not-found";
  if (pending.length >= maxQueueSize) return "busy";

  pending.push({ ...record, playedAt: record.playedAt ?? new Date() });
  scheduleFlush();
  return "accepted";
}

export async function flushPlayHistory(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  await flushQueue();
}
