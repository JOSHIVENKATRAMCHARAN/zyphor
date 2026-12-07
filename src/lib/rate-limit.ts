import { prisma } from '@/lib/db';

const memoryRateLimits = new Map<string, number[]>();

function memoryRateLimitKey(identifier: string, action: string): string {
  return `${action}:${identifier}`;
}

function checkMemoryRateLimit(key: string, limit: number, windowMinutes: number): boolean {
  const now = Date.now();
  const windowMs = windowMinutes * 60_000;
  if (memoryRateLimits.size > 10_000 && !memoryRateLimits.has(key)) memoryRateLimits.clear();
  const attempts = memoryRateLimits.get(key) || [];
  const activeAttempts = attempts.filter((ts) => now - ts < windowMs);

  if (activeAttempts.length >= limit) {
    memoryRateLimits.set(key, activeAttempts);
    return false;
  }

  activeAttempts.push(now);
  memoryRateLimits.set(key, activeAttempts);
  return true;
}

function clearMemoryRateLimit(key: string) {
  memoryRateLimits.delete(key);
}

/**
 * Validates and records a rate limit attempt.
 * @param identifier e.g., IP address or Email
 * @param action e.g., 'login', 'upload'
 * @param limit max allowed attempts within the window
 * @param windowMinutes time window in minutes
 * @returns true if allowed, false if rate limited
 */
export async function checkRateLimit(identifier: string, action: string, limit: number, windowMinutes: number): Promise<boolean> {
  const safeIdentifier = identifier.slice(0, 200);
  const safeAction = action.slice(0, 64);
  const key = memoryRateLimitKey(safeIdentifier, safeAction);

  try {
    return await prisma.$transaction(async (tx) => {
      const lockKey = `${safeAction}:${safeIdentifier}`;
      // The lock function returns PostgreSQL's `void` type, which Prisma's
      // driver adapter cannot deserialize as a query result. Return a bool
      // instead while still holding the transaction-scoped lock.
      await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_advisory_xact_lock(hashtext(${lockKey})::bigint) IS NULL AS locked
      `;

      const now = new Date();
      const activeAttempts = await tx.rateLimit.count({
        where: { identifier: safeIdentifier, action: safeAction, expires_at: { gt: now } },
      });
      if (activeAttempts >= limit) return false;

      await tx.rateLimit.create({
        data: {
          identifier: safeIdentifier,
          action: safeAction,
          expires_at: new Date(now.getTime() + windowMinutes * 60_000),
        },
      });
      return true;
    }, { maxWait: 5_000, timeout: 5_000 });
  } catch (error) {
    console.error('Rate Limit DB Error:', error);
    // Use in-memory fallback if DB is unavailable to avoid unrestricted abuse.
    return checkMemoryRateLimit(key, limit, windowMinutes);
  }
}

/**
 * Clears current rate limit counts for an identifier/action combo
 */
export async function clearRateLimit(identifier: string, action: string) {
  const safeIdentifier = identifier.slice(0, 200);
  const safeAction = action.slice(0, 64);
  const key = memoryRateLimitKey(safeIdentifier, safeAction);

  try {
    await prisma.rateLimit.deleteMany({
      where: {
        identifier: safeIdentifier,
        action: safeAction
      }
    });
  } catch (error) {
    console.error('Failed to clear rate limit:', error);
  } finally {
    clearMemoryRateLimit(key);
  }
}
