import { prisma } from './prisma';
import { YA_ROBOTS_IDS } from 'entities/user/yandex/model/constants';

const TRACKER_USERS_RELATIVE_URL = 'https://api.tracker.yandex.net/v3/users/_relative';
const PAGE_SIZE = 100;
const PAGE_DELAY_MS = 100;
const UPSERT_CONCURRENCY = 8;
const STARTUP_DELAY_MS = 5000;
const DEFAULT_INTERVAL_MINUTES = 60;

type TTrackerRelativeUser = {
  uid: number;
  login: string;
  email?: string;
  display?: string;
  position?: string;
  dismissed?: boolean;
  lastLoginDate?: string;
};

type TTrackerRelativeUsersResponse = {
  users?: TTrackerRelativeUser[];
  hasNext?: boolean;
};

type TSyncStats = {
  pages: number;
  upserted: number;
  skipped: number;
  failed: number;
};

let isRunning = false;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function buildRequestHeaders(): Record<string, string> | null {
  const token = process.env.TRACKER_SYNC_TOKEN;
  const orgId = process.env.TRACKER_CLOUD_ORG_ID;
  if (!token || !orgId) {
    return null;
  }
  return {
    Authorization: `OAuth ${token}`,
    'X-Cloud-Org-ID': orgId,
  };
}

async function fetchUsersPage(
  headers: Record<string, string>,
  lastUid?: number,
): Promise<TTrackerRelativeUsersResponse> {
  const url = new URL(TRACKER_USERS_RELATIVE_URL);
  url.searchParams.set('perPage', String(PAGE_SIZE));
  if (lastUid !== undefined) {
    url.searchParams.set('id', String(lastUid));
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Tracker API ${res.status}: ${body.slice(0, 300)}`);
  }
  return (await res.json()) as TTrackerRelativeUsersResponse;
}

function isSyncableUser(user: TTrackerRelativeUser): boolean {
  return !user.dismissed && !YA_ROBOTS_IDS.has(user.uid) && Boolean(user.email) && Boolean(user.login);
}

async function upsertUser(user: TTrackerRelativeUser): Promise<void> {
  const data = {
    login: user.login,
    email: user.email as string,
    display: user.display || user.login,
    position: user.position || null,
    lastLoginDate: user.lastLoginDate ? new Date(user.lastLoginDate) : null,
  };
  await prisma.user.upsert({
    where: { uid: BigInt(user.uid) },
    update: data,
    create: { uid: BigInt(user.uid), ...data },
  });
}

/**
 * Upserts users with limited concurrency to avoid exhausting the database connection pool.
 */
async function upsertUsersWithConcurrency(
  users: TTrackerRelativeUser[],
): Promise<{ upserted: number; failed: number; failedUsers: TTrackerRelativeUser[] }> {
  let index = 0;
  let upserted = 0;
  let failed = 0;
  const failedUsers: TTrackerRelativeUser[] = [];
  const workers = Array.from({ length: Math.min(UPSERT_CONCURRENCY, users.length) }, async () => {
    while (index < users.length) {
      const user = users[index];
      index += 1;
      try {
        await upsertUser(user);
        upserted += 1;
      } catch (error) {
        failed += 1;
        failedUsers.push(user);
        console.error(`[user-sync] failed to upsert user ${user.login} (uid=${user.uid}):`, error);
      }
    }
  });
  await Promise.all(workers);
  return { upserted, failed, failedUsers };
}

/**
 * Fetches all active org users from Yandex Tracker (relative pagination,
 * more than 10k users supported) and upserts them into the User table.
 */
export async function syncTrackerUsers(): Promise<TSyncStats | null> {
  const headers = buildRequestHeaders();
  if (!headers) {
    console.error('[user-sync] TRACKER_SYNC_TOKEN or TRACKER_CLOUD_ORG_ID is not set, skipping sync');
    return null;
  }
  if (isRunning) {
    console.warn('[user-sync] previous run is still in progress, skipping');
    return null;
  }
  isRunning = true;
  const stats: TSyncStats = { pages: 0, upserted: 0, skipped: 0, failed: 0 };
  const startedAt = Date.now();
  try {
    let lastUid: number | undefined;
    let hasNext = true;
    while (hasNext) {
      const page = await fetchUsersPage(headers, lastUid);
      stats.pages += 1;
      const users = (page.users || []).filter(isSyncableUser);
      stats.skipped += (page.users || []).length - users.length;

      const { upserted, failed, failedUsers } = await upsertUsersWithConcurrency(users);
      stats.upserted += upserted;
      stats.failed += failed;

      if (failedUsers.length > 0) {
        // A burst of refusals at connection time (pooler saturation during
        // pod startup, observed with odyssey) fails whole pages at once.
        // One sequential retry pass recovers transient losses without
        // hammering the pool again at concurrency.
        await sleep(PAGE_DELAY_MS);
        let recovered = 0;
        for (const user of failedUsers) {
          try {
            await upsertUser(user);
            recovered += 1;
          } catch {
            // stays failed; next scheduled run will retry
          }
        }
        stats.failed -= recovered;
        stats.upserted += recovered;
        if (recovered > 0) console.warn(`[user-sync] retry pass recovered ${recovered}/${failedUsers.length} users`);
      }

      hasNext = Boolean(page.hasNext);
      const pageUsers = page.users || [];
      lastUid = pageUsers.length > 0 ? pageUsers[pageUsers.length - 1].uid : lastUid;
      if (hasNext && pageUsers.length === 0) {
        // safeguard against endless loop on unexpected empty page with hasNext=true
        console.error('[user-sync] empty page with hasNext=true, stopping');
        break;
      }
      if (hasNext) {
        await sleep(PAGE_DELAY_MS);
      }
    }
    console.warn(
      `[user-sync] done in ${Date.now() - startedAt}ms: pages=${stats.pages} upserted=${stats.upserted} skipped=${stats.skipped} failed=${stats.failed}`,
    );
    return stats;
  } catch (error) {
    console.error(`[user-sync] run failed after ${stats.pages} pages (upserted=${stats.upserted}):`, error);
    return stats;
  } finally {
    isRunning = false;
  }
}

/**
 * Runs the sync once shortly after server start, then on a schedule (default: once per hour).
 */
export function startTrackerUserSync(): void {
  const intervalMinutes = Number(process.env.USER_SYNC_INTERVAL_MINUTES) || DEFAULT_INTERVAL_MINUTES;
  const intervalMs = intervalMinutes * 60 * 1000;
  setTimeout(() => {
    void syncTrackerUsers();
  }, STARTUP_DELAY_MS);
  setInterval(() => {
    void syncTrackerUsers();
  }, intervalMs);
  console.warn(`[user-sync] scheduled: first run in ${STARTUP_DELAY_MS / 1000}s, then every ${intervalMinutes} min`);
}
