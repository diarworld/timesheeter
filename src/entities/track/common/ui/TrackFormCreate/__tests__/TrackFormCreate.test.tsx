import { fireEvent, render } from '@testing-library/react';
import { TrackFormCreate } from 'entities/track/common/ui/TrackFormCreate/TrackFormCreate';
import { TYandexIssue } from 'entities/issue/yandex/model/types';
import { mockTracker } from '__mocks__/tracker';
import { Tracker, TTrackerConfig } from 'entities/tracker/model/types';
import { noop } from 'shared/lib/noop';

jest.mock('entities/locale/lib/hooks', () => ({
  useMessage: () => (key: string) => key,
}));
jest.mock('entities/locale/ui/Message');

jest.mock('entities/issue/common/ui/IssuesSearch', () => ({
  IssuesSearch: () => 'mock',
}));

jest.mock('entities/track/common/ui/IssueTracks', () => ({
  IssueTracks: () => 'mock',
}));

jest.mock('entities/track/yandex/lib/hooks/use-create-yandex-track', () => ({
  useCreateTrack: () => ({ isLoading: false, onTrackFormCreateSubmit: () => {} }),
}));

jest.mock('features/filters/lib/useFilters', () => ({
  useFilters: () => ({ utcOffsetInMinutes: 0 }),
}));

const mockUseGetYandexIssueQuery = jest.fn((..._args: unknown[]) => ({ data: undefined as TYandexIssue | undefined }));

jest.mock('entities/issue/yandex/model/yandex-api', () => ({
  yandexIssueApi: {
    useGetYandexIssueQuery: (...args: unknown[]) => mockUseGetYandexIssueQuery(...args),
  },
}));

const mockJiraTracker: TTrackerConfig = {
  type: Tracker.Jira,
  url: 'https://jira.example.com/',
  name: 'Mock Jira tracker',
  id: 'mock_jira_tracker',
  username: 'john_doe@mail.com',
  token: 'token',
};

const initialValues = { issueKey: 'foo', start: '2023-01-01T00:00:00.000+0000' };

const CREATED_AT = '2023-01-01T00:00:00.000+0000';

const makeIssue = (
  overrides: Partial<Omit<TYandexIssue, 'statusStartTime'>> & { statusStartTime?: string | null } = {},
): TYandexIssue =>
  ({
    key: 'QUEUE-1',
    status: { id: '1', display: 'Closed', key: 'closed' },
    createdAt: CREATED_AT,
    statusStartTime: null,
    ...overrides,
  }) as TYandexIssue;

const renderForm = ({
  initialValues: nextInitialValues,
  tracker = mockTracker,
}: {
  initialValues: { issueKey: string; start: string; duration?: string };
  tracker?: TTrackerConfig;
}) =>
  render(
    <TrackFormCreate
      tracker={tracker}
      initialValues={nextInitialValues}
      isTrackCreateLoading={false}
      createTrack={noop}
      renderIssueTracksConnected={() => ''}
      renderIssuesSearchConnected={() => ''}
    />,
  );

beforeEach(() => {
  mockUseGetYandexIssueQuery.mockReset();
  mockUseGetYandexIssueQuery.mockReturnValue({ data: undefined });
});

it('should render with disabled button if initial values do not pass validation', async () => {
  const { findByText } = render(
    <TrackFormCreate
      tracker={mockTracker}
      initialValues={initialValues}
      isTrackCreateLoading={false}
      createTrack={noop}
      renderIssueTracksConnected={() => ''}
      renderIssuesSearchConnected={() => ''}
    />,
  );

  expect(await findByText('Создать')).toHaveAttribute('disabled');
});

it.each([
  ['10', true],
  ['10недель 5ч 30с', true],
  ['10ч', true],
  ['  6ч   ', true],
  ['3часа 20сек', true],
  [' 60 ', true],
  ['12 23', false],
  ['фац', false],
  ['', false],
  ['gawgawg', false],
  ['2ча', false],
  ['3часа 20сек 10мин', false],
])(
  'should disable or enable "Create" button accordingly in case "%s" is typed in duration field',
  async (str, shouldBeEnabled) => {
    const { findByText, findByLabelText } = render(
      <TrackFormCreate
        tracker={mockTracker}
        initialValues={initialValues}
        isTrackCreateLoading={false}
        createTrack={noop}
        renderIssueTracksConnected={() => ''}
        renderIssuesSearchConnected={() => ''}
      />,
    );

    const durationField = await findByLabelText('duration');

    fireEvent.change(durationField, { target: { value: str } });

    if (shouldBeEnabled) {
      expect(await findByText('Создать')).not.toHaveAttribute('disabled');
    } else {
      expect(await findByText('Создать')).toHaveAttribute('disabled');
    }
  },
);

describe('TrackFormCreate lifecycle validation', () => {
  it('shows after-closure error and disables submit when start is later than statusStartTime', async () => {
    mockUseGetYandexIssueQuery.mockReturnValue({
      data: makeIssue({ status: { id: '1', display: 'Closed', key: 'closed' }, statusStartTime: CREATED_AT }),
    });

    const { findByText } = renderForm({
      initialValues: { issueKey: 'QUEUE-1', start: '2023-01-01T01:00:00.000+0000', duration: '2ч' },
    });

    expect(await findByText('track.validation.afterIssueClosure')).toBeInTheDocument();
    expect(await findByText('Создать')).toHaveAttribute('disabled');
  });

  it('shows before-creation error and disables submit when start equals createdAt', async () => {
    mockUseGetYandexIssueQuery.mockReturnValue({
      data: makeIssue({ status: { id: '1', display: 'Open', key: 'open' }, statusStartTime: null }),
    });

    const { findByText } = renderForm({
      initialValues: { issueKey: 'QUEUE-1', start: CREATED_AT, duration: '2ч' },
    });

    expect(await findByText('track.validation.beforeIssueCreation')).toBeInTheDocument();
    expect(await findByText('Создать')).toHaveAttribute('disabled');
  });

  it('does not show an error and enables submit when start is within a valid lifecycle window', async () => {
    mockUseGetYandexIssueQuery.mockReturnValue({
      data: makeIssue({
        status: { id: '1', display: 'Closed', key: 'closed' },
        statusStartTime: '2023-01-01T02:00:00.000+0000',
      }),
    });

    const { findByText, queryByText } = renderForm({
      initialValues: { issueKey: 'QUEUE-1', start: '2023-01-01T01:00:00.000+0000', duration: '2ч' },
    });

    expect(await findByText('Создать')).not.toHaveAttribute('disabled');
    expect(queryByText('track.validation.afterIssueClosure')).not.toBeInTheDocument();
    expect(queryByText('track.validation.beforeIssueCreation')).not.toBeInTheDocument();
  });

  it('skips the lifecycle query and does not validate for a jira tracker', async () => {
    const { findByText, queryByText } = renderForm({
      tracker: mockJiraTracker,
      initialValues: { issueKey: 'QUEUE-1', start: '2023-01-01T01:00:00.000+0000', duration: '2ч' },
    });

    expect(mockUseGetYandexIssueQuery).toHaveBeenCalledWith(
      expect.objectContaining({ issueIdOrKey: 'QUEUE-1' }),
      expect.objectContaining({ skip: true }),
    );
    expect(await findByText('Создать')).not.toHaveAttribute('disabled');
    expect(queryByText('track.validation.afterIssueClosure')).not.toBeInTheDocument();
  });

  it('fails open and does not validate when the issue lifecycle is unavailable', async () => {
    const { findByText, queryByText } = renderForm({
      initialValues: { issueKey: 'QUEUE-1', start: '2023-01-01T01:00:00.000+0000', duration: '2ч' },
    });

    expect(mockUseGetYandexIssueQuery).toHaveBeenCalledWith(
      expect.objectContaining({ issueIdOrKey: 'QUEUE-1' }),
      expect.objectContaining({ skip: false }),
    );
    expect(await findByText('Создать')).not.toHaveAttribute('disabled');
    expect(queryByText('track.validation.afterIssueClosure')).not.toBeInTheDocument();
    expect(queryByText('track.validation.beforeIssueCreation')).not.toBeInTheDocument();
  });
});
