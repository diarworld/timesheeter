import { act, renderHook } from '@testing-library/react';
import { useCreateYandexTrack } from 'entities/track/yandex/lib/hooks/use-create-yandex-track';
import { TrackStartValidationError } from 'entities/track/common/lib/validate-track-start';
import { mockTracker } from '__mocks__/tracker';

const mockCreateTrackMutation = jest.fn();
const mockGetIssue = jest.fn();
const mockDispatch = jest.fn();
const mockMessage = jest.fn((key: string) => key);
const mockAntError = jest.fn();

jest.mock('entities/track/yandex/model/yandex-api', () => ({
  yandexTrackApi: {
    useCreateYandexTrackMutation: () => [mockCreateTrackMutation, { isLoading: false }],
  },
}));

jest.mock('entities/issue/yandex/model/yandex-api', () => ({
  yandexIssueApi: {
    useLazyGetYandexIssueQuery: () => [mockGetIssue, {}],
  },
}));

jest.mock('shared/lib/hooks', () => ({
  useAppDispatch: () => mockDispatch,
}));

jest.mock('features/filters/lib/useFilters', () => ({
  useFilters: () => ({ utcOffsetInMinutes: 0 }),
}));

jest.mock('entities/locale/lib/hooks', () => ({
  useMessage: () => mockMessage,
}));

jest.mock('antd', () => ({
  __esModule: true,
  App: {
    useApp: () => ({ message: { error: mockAntError, success: jest.fn() } }),
  },
}));

type TLifecycleIssue = {
  createdAt: string;
  statusKey: string;
  statusStartTime: string | null;
};

const makeIssue = ({ createdAt, statusKey, statusStartTime }: TLifecycleIssue) => ({
  createdAt,
  status: { key: statusKey },
  statusStartTime,
});

const baseParams = {
  issueKey: 'PM-2',
  duration: '2h',
  comment: 'work',
};

describe('useCreateYandexTrack', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects with before-creation when start is before createdAt and does not call the mutation', async () => {
    mockGetIssue.mockReturnValue({
      unwrap: () =>
        Promise.resolve(
          makeIssue({ createdAt: '2025-01-10T08:00:00.000+0000', statusKey: 'open', statusStartTime: null }),
        ),
    });

    const { result } = renderHook(() => useCreateYandexTrack(mockTracker));

    await act(async () => {
      await expect(
        result.current.createTrack({ ...baseParams, start: '2025-01-10T07:00:00+00:00' }),
      ).rejects.toThrow(TrackStartValidationError);
    });

    expect(mockCreateTrackMutation).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockMessage).toHaveBeenCalledWith('track.validation.beforeIssueCreation', {
      createdAt: '10.01.2025 08:00',
    });
    expect(mockAntError).toHaveBeenCalledWith('track.validation.beforeIssueCreation');
  });

  it('rejects with after-closure when start is after statusStartTime and does not call the mutation', async () => {
    mockGetIssue.mockReturnValue({
      unwrap: () =>
        Promise.resolve(
          makeIssue({
            createdAt: '2025-01-10T08:00:00.000+0000',
            statusKey: 'closed',
            statusStartTime: '2025-01-10T10:00:00.000+0000',
          }),
        ),
    });

    const { result } = renderHook(() => useCreateYandexTrack(mockTracker));

    await act(async () => {
      await expect(
        result.current.createTrack({ ...baseParams, start: '2025-01-10T11:00:00+00:00' }),
      ).rejects.toThrow(TrackStartValidationError);
    });

    expect(mockCreateTrackMutation).not.toHaveBeenCalled();
    expect(mockMessage).toHaveBeenCalledWith('track.validation.afterIssueClosure', {
      createdAt: '10.01.2025 08:00',
      statusStartTime: '10.01.2025 10:00',
    });
  });

  it('calls the mutation for a valid start falling within the issue lifecycle', async () => {
    mockGetIssue.mockReturnValue({
      unwrap: () =>
        Promise.resolve(
          makeIssue({ createdAt: '2025-01-10T08:00:00.000+0000', statusKey: 'open', statusStartTime: null }),
        ),
    });

    const { result } = renderHook(() => useCreateYandexTrack(mockTracker));

    await act(async () => {
      await result.current.createTrack({ ...baseParams, start: '2025-01-10T09:00:00+00:00' });
    });

    expect(mockCreateTrackMutation).toHaveBeenCalled();
    expect(mockAntError).not.toHaveBeenCalled();
  });

  it('fails open (calls the mutation) when the issue cannot be fetched', async () => {
    mockGetIssue.mockReturnValue({
      unwrap: () => Promise.reject(new Error('network')),
    });

    const { result } = renderHook(() => useCreateYandexTrack(mockTracker));

    await act(async () => {
      await result.current.createTrack({ ...baseParams, start: '2025-01-10T07:00:00+00:00' });
    });

    expect(mockCreateTrackMutation).toHaveBeenCalled();
  });
});
