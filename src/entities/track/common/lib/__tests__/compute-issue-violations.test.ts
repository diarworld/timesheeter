import { computeIssueViolations } from 'entities/track/common/lib/compute-issue-violations';
import { TTrack } from 'entities/track/common/model/types';
import { TISODuration } from 'entities/track/common/model/types';
import { TYandexIssue } from 'entities/issue/yandex/model/types';

const baseIssue = {
  affectedVersions: [],
  assignee: { display: '', id: '', self: '' },
  commentWithExternalMessageCount: 0,
  commentWithoutExternalMessageCount: 0,
  createdAt: '2025-01-10T08:00:00.000+0000',
  createdBy: { display: '', id: '', self: '' },
  description: '',
  estimation: '',
  favorite: false,
  fixVersions: [],
  id: '1',
  key: 'TEST-1',
  originalEstimation: '',
  previousStatus: { display: '', id: '', self: '', key: '' },
  previousStatusLastAssignee: { display: '', id: '', self: '' },
  priority: { display: '', id: '', self: '', key: '' },
  queue: { display: '', id: '', self: '', key: '' },
  self: '',
  spent: '',
  status: { id: '1', display: 'Open', key: 'open' },
  statusStartTime: '2025-01-10T10:00:00.000+0000',
  summary: '',
  type: { display: '', id: '', self: '', key: '' },
  updatedAt: '2025-01-10T08:00:00.000+0000',
  updatedBy: { display: '', id: '', self: '' },
  version: 0,
  votes: 0,
} as TYandexIssue;

const makeIssue = (overrides: Partial<TYandexIssue> = {}): TYandexIssue => ({
  ...baseIssue,
  ...overrides,
});

const baseTrack: TTrack = {
  id: 1,
  issueKey: 'TEST-1',
  comment: '',
  start: '2025-01-10T09:00:00+00:00',
  duration: 'PT1H' as TISODuration,
};

const makeTrack = (overrides: Partial<TTrack> = {}): TTrack => ({
  ...baseTrack,
  ...overrides,
});

const closedIssue = () =>
  makeIssue({
    key: 'TEST-1',
    status: { id: '2', display: 'Closed', key: 'closed' },
    statusStartTime: '2025-01-10T10:00:00.000+0000',
  });

describe('computeIssueViolations', () => {
  it('returns after-closure for a track after issue statusStartTime', () => {
    const issues = [closedIssue()];
    const tracks = [makeTrack({ start: '2025-01-10T11:00:00+00:00' })];

    expect(computeIssueViolations({ tracks, issues, utcOffsetInMinutes: 0 })).toEqual({
      'TEST-1': {
        code: 'after-closure',
        messageValues: { createdAt: '10.01.2025 08:00', statusStartTime: '10.01.2025 10:00' },
      },
    });
  });

  it('returns before-creation for a track before issue createdAt', () => {
    const issues = [closedIssue()];
    const tracks = [makeTrack({ start: '2025-01-10T07:00:00+00:00' })];

    expect(computeIssueViolations({ tracks, issues, utcOffsetInMinutes: 0 })).toEqual({
      'TEST-1': {
        code: 'before-creation',
        messageValues: { createdAt: '10.01.2025 08:00', statusStartTime: '10.01.2025 10:00' },
      },
    });
  });

  it('leaves issue key absent from Record for clean tracks', () => {
    const issues = [
      makeIssue({
        key: 'TEST-2',
        status: { id: '1', display: 'Open', key: 'open' },
        statusStartTime: undefined,
      }),
    ];
    const tracks = [makeTrack({ issueKey: 'TEST-2', start: '2025-01-10T09:00:00+00:00' })];

    expect(computeIssueViolations({ tracks, issues })).toEqual({});
  });

  it('returns empty Record when issues array is empty', () => {
    expect(computeIssueViolations({ tracks: [makeTrack()], issues: [] })).toEqual({});
  });

  it('first violating track determines the code for an issue', () => {
    const issues = [closedIssue()];
    const tracks = [
      makeTrack({ start: '2025-01-10T07:00:00+00:00' }),
      makeTrack({ start: '2025-01-10T11:00:00+00:00' }),
    ];

    expect(computeIssueViolations({ tracks, issues, utcOffsetInMinutes: 0 })).toEqual({
      'TEST-1': {
        code: 'before-creation',
        messageValues: { createdAt: '10.01.2025 08:00', statusStartTime: '10.01.2025 10:00' },
      },
    });
  });
});
