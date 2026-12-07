import { act, renderHook } from '@testing-library/react';
import { useLogoutTracker } from 'entities/tracker/lib/useLogoutTracker';
import { trackers } from 'entities/tracker/model/reducers';
import { CURRENT_ORG_ID_STORAGE_KEY } from 'entities/organization/model/constants';
import { mockTracker } from '__mocks__/tracker';

const mockDispatch = jest.fn();

jest.mock('shared/lib/hooks', () => ({
  useAppDispatch: () => mockDispatch,
}));

describe('useLogoutTracker', () => {
  const fetchMock = jest.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve({ ok: true } as Response),
  );

  beforeEach(() => {
    mockDispatch.mockClear();
    fetchMock.mockClear();
    global.fetch = fetchMock as unknown as typeof fetch;
    localStorage.clear();
    localStorage.setItem(CURRENT_ORG_ID_STORAGE_KEY, '123');
  });

  it('forgets the last login so that the next auth redirect asks to choose an account', () => {
    const { result } = renderHook(() => useLogoutTracker(mockTracker));

    act(() => {
      result.current();
    });

    expect(mockDispatch).toHaveBeenCalledWith(trackers.actions.logoutTracker(mockTracker));
  });

  it('clears the token cookie and current org id', async () => {
    const { result } = renderHook(() => useLogoutTracker(mockTracker));

    act(() => {
      result.current();
    });

    // jsdom logs "Not implemented: navigation" on reload instead of throwing, so we only assert the fetch side effects
    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith('/api/set-token', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(JSON.stringify(fetchMock.mock.calls[0][1])).body).toBe(JSON.stringify({ clear: true }));
    expect(localStorage.getItem(CURRENT_ORG_ID_STORAGE_KEY)).toBeNull();
  });
});
