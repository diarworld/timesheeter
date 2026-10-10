import { act, renderHook } from '@testing-library/react';
import { useUpdateYandexTrack } from 'entities/track/yandex/lib/hooks/use-update-yandex-track';
import { TrackStartValidationError } from 'entities/track/common/lib/validate-track-start';
import { mockTracker } from '__mocks__/tracker';

const mockUpdateTrackMutation = jest.fn();
const mockGetIssue = jest.fn();
const mockMessage = jest.fn((key: string) => key);
const mockAntError = jest.fn();

jest.mock('entities/track/yandex/model/yandex-api', () => ({
  yandexTrackApi: {
    useUpdateYandexTrackMutation: () => [mockUpdateTrackMutation, { isLoading: false }],
  },
}));

jest.mock('entities/issue/yandex/model/yandex-api', () => ({
  yandexIssueApi: {
    useLazyGetYandexIssueQuery: () => [mockGetIssue, {}],
  },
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

const baseInput = { start: '2025-01-10T11:00:00+00:00' };

describe('useUpdateYandexTrack', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('skips fetching when input.start matches originalStart and still calls the mutation', async () => {
    const { result } = renderHook(() => useUpdateYandexTrack(mockTracker));

    await act(async () => {
      await result.current.updateTrack(
        { start: '2025-01-10T09:00:00+00:00' },
        'PM-2',
        123,
        '2025-01-10T09:00:00+00:00',
      );
    });

    expect(mockGetIssue).not.toHaveBeenCalled();
    expect(mockUpdateTrackMutation).toHaveBeenCalled();
  });

  it('rejects when the date is changed to a value after issue closure and does not call the mutation', async () => {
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

    const { result } = renderHook(() => useUpdateYandexTrack(mockTracker));

    await act(async () => {
      await expect(
        result.current.updateTrack(baseInput, 'PM-2', 123, '2025-01-10T09:00:00+00:00'),
      ).rejects.toThrow(TrackStartValidationError);
    });

    expect(mockUpdateTrackMutation).not.toHaveBeenCalled();
    expect(mockMessage).toHaveBeenCalledWith('track.validation.afterIssueClosure', {
      createdAt: '10.01.2025 08:00',
      statusStartTime: '10.01.2025 10:00',
    });
    expect(mockAntError).toHaveBeenCalledWith('track.validation.afterIssueClosure');
  });

  it('calls the mutation when a violating date is changed to a valid one', async () => {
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

    const { result } = renderHook(() => useUpdateYandexTrack(mockTracker));

    await act(async () => {
      await result.current.updateTrack(
        { start: '2025-01-10T09:00:00+00:00' },
        'PM-2',
        123,
        '2025-01-10T11:00:00+00:00',
      );
    });

    expect(mockUpdateTrackMutation).toHaveBeenCalled();
  });
});
