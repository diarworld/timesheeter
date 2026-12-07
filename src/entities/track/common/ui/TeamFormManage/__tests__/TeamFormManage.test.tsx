import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { track } from 'entities/track/common/model/reducers';
import { TeamFormManage } from 'entities/track/common/ui/TeamFormManage';
import { api } from 'shared/api/api';
import { mockTracker } from '__mocks__/tracker';

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: {},
    push: jest.fn(),
    replace: jest.fn(),
    pathname: '/',
    asPath: '/',
  }),
}));

jest.mock('entities/locale/lib/hooks', () => ({
  useMessage: () => (key: string) => key,
}));

jest.mock('entities/locale/ui/Message', () => ({
  Message: ({ id }: { id: string }) => <span>{id}</span>,
}));

// Stable reference — mirrors RTK Query cache behavior (same data object while cached)
const mockSelf = {
  uid: 'mock-user-id',
  login: '60123456',
  email: 'mock@example.com',
  display: 'Mock User',
  position: 'developer',
};

jest.mock('entities/user/yandex/model/yandex-api', () => ({
  yandexUserApi: {
    useGetMyselfYandexQuery: () => ({
      data: mockSelf,
      isLoading: false,
      error: null,
    }),
    useGetYandexUserByIdQuery: () => ({ data: null, isLoading: false, error: null }),
    useGetYandexUserByLoginQuery: () => ({ data: null, isLoading: false, error: null }),
    useLazyGetYandexUserByIdQuery: () => [jest.fn(() => Promise.resolve({ data: null })), { isLoading: false }],
  },
}));

jest.mock('entities/queue/yandex/model/yandex-api', () => ({
  yandexQueueApi: {
    useGetQueuesQuery: () => ({ currentData: undefined, isFetching: false }),
    useGetQueueByKeysQuery: () => ({ data: undefined }),
  },
}));

jest.mock('entities/user/common/model/api', () => ({
  useGetUserExtrasQuery: () => ({ data: undefined }),
}));

jest.mock('features/filters/lib/useFilterValues', () => ({
  useFilterValues: () => ({ userId: undefined, login: undefined }),
}));

const localStorageMock = {
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  clear: jest.fn(),
};
Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
});

const fetchMock = jest.fn();

const createTestStore = () =>
  configureStore({
    reducer: {
      [track.name]: track.reducer,
      [api.reducerPath]: api.reducer,
    },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(api.middleware),
  });

const renderComponent = () => {
  const store = createTestStore();
  const utils = render(
    <Provider store={store}>
      <TeamFormManage tracker={mockTracker} _initialValues={{ name: '', members: [] }} isTrackCreateLoading={false} />
    </Provider>,
  );
  return { ...utils, store };
};

describe('TeamFormManage (empty state)', () => {
  beforeEach(() => {
    localStorageMock.getItem.mockReturnValue(null);
    localStorageMock.setItem.mockClear();
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/team') && init?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ teamId: '123e4567-e89b-12d3-a456-426614174000' }),
        } as unknown as Response);
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ teams: [], members: [] }),
      } as unknown as Response);
    });
  });

  it('opens the create team modal when "Create team" is clicked in the empty state', async () => {
    renderComponent();

    // Empty state is rendered
    expect(screen.getByText('manage.team.no.teams.message')).toBeInTheDocument();
    const createButton = screen.getAllByText('manage.team.create')[0];
    expect(createButton.closest('button')).not.toBeDisabled();

    // Before the fix the modal was not mounted in the empty state branch, so nothing happened
    fireEvent.click(createButton.closest('button')!);

    await waitFor(() => {
      expect(screen.getByText('manage.team.create.empty.title')).toBeInTheDocument();
    });
    expect(screen.getByPlaceholderText('manage.team.name.placeholder')).toBeInTheDocument();
  });

  it('creates a team via POST /api/team and shows it after creation', async () => {
    renderComponent();

    fireEvent.click(screen.getAllByText('manage.team.create')[0].closest('button')!);

    const modalTitle = await screen.findByText('manage.team.create.empty.title');
    expect(modalTitle).toBeInTheDocument();

    const nameInput = screen.getByPlaceholderText('manage.team.name.placeholder');
    fireEvent.change(nameInput, { target: { value: 'Моя команда' } });

    // Submit button lives in the modal footer
    const dialog = screen.getByRole('dialog');
    const submitButton = within(dialog)
      .getAllByText('manage.team.create')
      .find((el) => el.closest('button'));
    expect(submitButton!.closest('button')).not.toBeDisabled();

    fireEvent.click(submitButton!.closest('button')!);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/team',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ 'x-user-id': 'mock-user-id' }),
        }),
      );
    });

    const postCall = fetchMock.mock.calls.find(
      ([url, init]) => String(url).includes('/api/team') && init?.method === 'POST',
    );
    expect(JSON.parse(postCall![1].body)).toEqual(
      expect.objectContaining({ name: 'Моя команда', members: [expect.objectContaining({ uid: 'mock-user-id' })] }),
    );

    await waitFor(() => {
      expect(document.body.innerHTML).toContain('Моя команда');
    });
  });
});
