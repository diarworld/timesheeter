import { getYandexIssueLifecycle } from 'entities/issue/yandex/lib/get-yandex-issue-lifecycle';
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

describe('getYandexIssueLifecycle', () => {
  it('maps issue fields into a lifecycle', () => {
    const issue = makeIssue({
      createdAt: '2025-01-10T09:30:00.000+0000',
      status: { id: '2', display: 'Closed', key: 'closed' },
      statusStartTime: '2025-01-10T11:00:00.000+0000',
    });

    expect(getYandexIssueLifecycle(issue)).toEqual({
      createdAt: '2025-01-10T09:30:00.000+0000',
      statusKey: 'closed',
      statusStartTime: '2025-01-10T11:00:00.000+0000',
    });
  });

  it('normalizes statusStartTime to null when absent', () => {
    const issue = makeIssue({ statusStartTime: undefined });

    expect(getYandexIssueLifecycle(issue)).toEqual({
      createdAt: '2025-01-10T08:00:00.000+0000',
      statusKey: 'open',
      statusStartTime: null,
    });
  });
});
