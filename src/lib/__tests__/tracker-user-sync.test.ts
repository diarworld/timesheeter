jest.mock('lib/prisma', () => ({
  prisma: {
    user: {
      upsert: jest.fn(),
    },
  },
}));

import { prisma } from 'lib/prisma';
import { syncTrackerUsers } from 'lib/tracker-user-sync';

type TTrackerUser = {
  uid: number;
  login: string;
  email?: string;
  display?: string;
  position?: string;
  dismissed?: boolean;
  lastLoginDate?: string;
};

const upsertMock = prisma.user.upsert as jest.Mock;

const user = (overrides: Partial<TTrackerUser>): TTrackerUser => ({
  uid: 1,
  login: 'user1',
  email: 'user1@example.com',
  display: 'User One',
  ...overrides,
});

function mockFetchPages(pages: Array<{ users?: TTrackerUser[]; hasNext?: boolean }>) {
  global.fetch = jest.fn().mockImplementation((url: URL) => {
    const id = url.searchParams.get('id');
    const pageIndex =
      id === null ? 0 : pages.findIndex((_, i) => i > 0 && pages[i - 1].users?.slice(-1)[0]?.uid === Number(id));
    const page = pages[pageIndex] ?? { users: [], hasNext: false };
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve(page),
    });
  });
}

describe('syncTrackerUsers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TRACKER_SYNC_TOKEN = 'test-token';
    process.env.TRACKER_CLOUD_ORG_ID = 'test-org';
  });

  afterEach(() => {
    delete process.env.TRACKER_SYNC_TOKEN;
    delete process.env.TRACKER_CLOUD_ORG_ID;
  });

  it('fetches all pages and upserts users with pagination by last uid', async () => {
    mockFetchPages([
      { users: [user({ uid: 1 }), user({ uid: 2, login: 'user2', email: 'user2@example.com' })], hasNext: true },
      { users: [user({ uid: 3, login: 'user3', email: 'user3@example.com' })], hasNext: false },
    ]);

    const stats = await syncTrackerUsers();

    expect(stats).toEqual({ pages: 2, upserted: 3, skipped: 0, failed: 0 });
    const secondCallUrl = (global.fetch as jest.Mock).mock.calls[1][0] as URL;
    expect(secondCallUrl.searchParams.get('id')).toBe('2');
    expect(secondCallUrl.searchParams.get('perPage')).toBe('100');
    expect(upsertMock).toHaveBeenCalledTimes(3);
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { uid: BigInt(1) },
        update: expect.objectContaining({ login: 'user1', email: 'user1@example.com' }),
      }),
    );
  });

  it('skips dismissed users, tracker robots and users without email', async () => {
    mockFetchPages([
      {
        users: [
          user({ uid: 780889736, login: 'robot' }), // tracker robot
          user({ uid: 4, dismissed: true }),
          user({ uid: 5, email: '' }),
          user({ uid: 6, login: 'user6', email: 'user6@example.com' }),
        ],
        hasNext: false,
      },
    ]);

    const stats = await syncTrackerUsers();

    expect(stats).toEqual({ pages: 1, upserted: 1, skipped: 3, failed: 0 });
    expect(upsertMock).toHaveBeenCalledTimes(1);
    expect(upsertMock).toHaveBeenCalledWith(expect.objectContaining({ where: { uid: BigInt(6) } }));
  });

  it('maps lastLoginDate to Date and missing date to null', async () => {
    mockFetchPages([
      {
        users: [
          user({ uid: 1, lastLoginDate: '2024-03-05T14:21:24.318+0000' }),
          user({ uid: 2, login: 'user2', email: 'user2@example.com' }),
        ],
        hasNext: false,
      },
    ]);

    await syncTrackerUsers();

    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ lastLoginDate: new Date('2024-03-05T14:21:24.318+0000') }),
      }),
    );
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ lastLoginDate: null }),
      }),
    );
  });

  it('continues sync when a single user upsert fails and retries it once', async () => {
    mockFetchPages([
      {
        users: [user({ uid: 1 }), user({ uid: 2, login: 'user2', email: 'user2@example.com' })],
        hasNext: false,
      },
    ]);
    upsertMock.mockImplementation(({ where }: { where: { uid: bigint } }) => {
      if (where.uid === BigInt(1)) {
        return Promise.reject(new Error('unique constraint'));
      }
      return Promise.resolve({});
    });

    const stats = await syncTrackerUsers();

    expect(stats).toEqual({ pages: 1, upserted: 1, skipped: 0, failed: 1 });
    // 2 upserts in the page + 1 sequential retry pass for the failed user
    expect(upsertMock).toHaveBeenCalledTimes(3);
  });

  it('recovers a transiently failed user in the retry pass', async () => {
    mockFetchPages([
      {
        users: [user({ uid: 1 })],
        hasNext: false,
      },
    ]);
    let calls = 0;
    upsertMock.mockImplementation(() => {
      calls += 1;
      // first attempt fails (pooler saturation at boot), retry succeeds
      return calls === 1 ? Promise.reject(new Error('P1017')) : Promise.resolve({});
    });

    const stats = await syncTrackerUsers();

    expect(stats).toEqual({ pages: 1, upserted: 1, skipped: 0, failed: 0 });
    expect(upsertMock).toHaveBeenCalledTimes(2);
  });

  it('does nothing when TRACKER_SYNC_TOKEN is not set', async () => {
    delete process.env.TRACKER_SYNC_TOKEN;
    global.fetch = jest.fn();

    const stats = await syncTrackerUsers();

    expect(stats).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it('sends OAuth token and cloud org id headers', async () => {
    mockFetchPages([{ users: [], hasNext: false }]);

    await syncTrackerUsers();

    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.headers).toEqual({
      Authorization: 'OAuth test-token',
      'X-Cloud-Org-ID': 'test-org',
    });
  });
});
