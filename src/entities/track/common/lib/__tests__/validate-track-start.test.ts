import { validateTrackStart } from 'entities/track/common/lib/validate-track-start';
import { TIssueLifecycle } from 'entities/issue/common/model/types';

const CREATED_AT = '2025-01-10T08:00:00.000+0000';

const makeLifecycle = (overrides: Partial<TIssueLifecycle> = {}): TIssueLifecycle => ({
  createdAt: CREATED_AT,
  statusKey: 'open',
  statusStartTime: null,
  ...overrides,
});

describe('validateTrackStart', () => {
  it('start after createdAt with open status -> ok', () => {
    const lifecycle = makeLifecycle({ statusKey: 'open', statusStartTime: null });
    expect(validateTrackStart({ start: '2025-01-10T09:00:00+00:00', lifecycle })).toEqual({ ok: true });
  });

  it('start EQUAL createdAt -> before-creation', () => {
    const lifecycle = makeLifecycle();
    expect(validateTrackStart({ start: '2025-01-10T08:00:00+00:00', lifecycle })).toEqual({
      ok: false,
      code: 'before-creation',
    });
  });

  it('start BEFORE createdAt -> before-creation', () => {
    const lifecycle = makeLifecycle();
    expect(validateTrackStart({ start: '2025-01-10T07:00:00+00:00', lifecycle })).toEqual({
      ok: false,
      code: 'before-creation',
    });
  });

  it('final status, start AFTER statusStartTime -> after-closure', () => {
    const lifecycle = makeLifecycle({
      statusKey: 'closed',
      statusStartTime: '2025-01-10T10:00:00.000+0000',
    });
    expect(validateTrackStart({ start: '2025-01-10T11:00:00+00:00', lifecycle })).toEqual({
      ok: false,
      code: 'after-closure',
    });
  });

  it('final status, start EQUAL statusStartTime -> ok', () => {
    const lifecycle = makeLifecycle({
      statusKey: 'closed',
      statusStartTime: '2025-01-10T10:00:00.000+0000',
    });
    expect(validateTrackStart({ start: '2025-01-10T10:00:00+00:00', lifecycle })).toEqual({ ok: true });
  });

  it('final status, start BETWEEN createdAt and statusStartTime -> ok', () => {
    const lifecycle = makeLifecycle({
      statusKey: 'closed',
      statusStartTime: '2025-01-10T10:00:00.000+0000',
    });
    expect(validateTrackStart({ start: '2025-01-10T09:00:00+00:00', lifecycle })).toEqual({ ok: true });
  });

  it('open status with statusStartTime set -> statusStartTime ignored -> ok', () => {
    const lifecycle = makeLifecycle({
      statusKey: 'inProgress',
      statusStartTime: '2025-01-10T05:00:00.000+0000',
    });
    expect(validateTrackStart({ start: '2025-01-10T09:00:00+00:00', lifecycle })).toEqual({ ok: true });
  });

  it('custom status not in FINAL_ISSUE_STATUSES -> ok', () => {
    const lifecycle = makeLifecycle({
      statusKey: 'someCustomStatus',
      statusStartTime: '2025-01-10T05:00:00.000+0000',
    });
    expect(validateTrackStart({ start: '2025-01-10T09:00:00+00:00', lifecycle })).toEqual({ ok: true });
  });

  it('lifecycle undefined -> ok', () => {
    expect(validateTrackStart({ start: '2025-01-10T09:00:00+00:00' })).toEqual({ ok: true });
  });

  it('unparseable createdAt -> ok', () => {
    const lifecycle = makeLifecycle({ createdAt: 'not-a-date', statusKey: 'open', statusStartTime: null });
    expect(validateTrackStart({ start: '2025-01-10T09:00:00+00:00', lifecycle })).toEqual({ ok: true });
  });

  it('offset +0000 (no colon) parses correctly -> before-creation', () => {
    const lifecycle = makeLifecycle({
      createdAt: '2025-01-10T02:00:00.000+0000',
      statusKey: 'open',
      statusStartTime: null,
    });
    expect(validateTrackStart({ start: '2025-01-10T01:00:00+00:00', lifecycle })).toEqual({
      ok: false,
      code: 'before-creation',
    });
  });

  it('offset +0300 (no colon) parses correctly -> after-closure', () => {
    const lifecycle = makeLifecycle({
      createdAt: '2025-01-10T08:00:00.000+0300',
      statusKey: 'closed',
      statusStartTime: '2025-01-10T10:00:00.000+0300',
    });
    expect(validateTrackStart({ start: '2025-01-10T09:00:00+00:00', lifecycle })).toEqual({
      ok: false,
      code: 'after-closure',
    });
  });

  it('preserves instant with utcOffsetInMinutes (equality boundary)', () => {
    const lifecycle = makeLifecycle({
      createdAt: '2025-01-09T21:00:00.000+0000',
      statusKey: 'open',
      statusStartTime: null,
    });
    expect(
      validateTrackStart({ start: '2025-01-10T02:00:00+05:00', lifecycle, utcOffsetInMinutes: 300 }),
    ).toEqual({ ok: false, code: 'before-creation' });
  });

  it('preserves instant with utcOffsetInMinutes (just after)', () => {
    const lifecycle = makeLifecycle({
      createdAt: '2025-01-09T21:00:00.000+0000',
      statusKey: 'open',
      statusStartTime: null,
    });
    expect(
      validateTrackStart({ start: '2025-01-10T02:00:01+05:00', lifecycle, utcOffsetInMinutes: 300 }),
    ).toEqual({ ok: true });
  });
});
