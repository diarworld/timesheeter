import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { IssueSummaryTable } from 'entities/track/yandex/ui/YandexTimesheet/IssueSummaryTable';

jest.mock('entities/locale/lib/hooks', () => ({
  useMessage: () => (key: string) => key,
}));

jest.mock('entities/locale/ui/Message', () => ({
  Message: () => null,
}));

jest.mock('entities/user/common/model/api', () => ({
  useGetUserExtrasQuery: () => ({ data: undefined }),
}));

jest.mock('shared/lib/useRuntimeConfig', () => ({
  useRuntimeConfig: () => ({ powerBiUrl: '' }),
}));

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const baseProps = {
  team: [{ uid: 1, login: 'u', display: 'U' }],
  issueSummaryData: [
    {
      issueKey: 'QUEUE-1',
      issueSummary: 'First',
      users: { 1: { hours: 1, minutes: 0, seconds: 0 } },
      total: { hours: 1, minutes: 0, seconds: 0 },
    },
    {
      issueKey: 'QUEUE-2',
      issueSummary: 'Second',
      users: { 1: { hours: 2, minutes: 0, seconds: 0 } },
      total: { hours: 1, minutes: 0, seconds: 0 },
    },
  ],
  from: '2026-01-05',
  to: '2026-01-09',
  utcOffsetInMinutes: 180,
  showWeekends: false,
  isDarkMode: false,
};

const renderTable = (props: Record<string, unknown>) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(IssueSummaryTable, props as never));
  });
  return {
    unmount: () => act(() => root.unmount()),
  };
};

const openPopover = async (dot: Element) => {
  const badgeRoot = dot.closest('.ant-badge') ?? dot;
  act(() => {
    badgeRoot.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
};

describe('IssueSummaryTable', () => {
  it('shows an error badge with an explanatory popover for issues with violating worklogs', async () => {
    const { unmount } = renderTable({
      ...baseProps,
      issueViolations: {
        'QUEUE-1': {
          code: 'after-closure',
          messageValues: { createdAt: '05.01.2026 09:00', statusStartTime: '05.01.2026 10:00' },
        },
      },
    });

    const dot = document.querySelector('.ant-badge-status-error');
    expect(dot).not.toBeNull();

    if (dot) {
      await openPopover(dot);
    }

    expect(document.body.textContent).toContain('track.validation.afterIssueClosure');

    unmount();
  });

  it('shows only the badge of the violating issue', () => {
    const { unmount } = renderTable({
      ...baseProps,
      issueViolations: {
        'QUEUE-2': {
          code: 'after-closure',
          messageValues: { createdAt: '05.01.2026 09:00', statusStartTime: '05.01.2026 10:00' },
        },
      },
    });

    const dots = document.querySelectorAll('.ant-badge-status-error');
    expect(dots).toHaveLength(1);

    unmount();
  });

  it('does not show error badges without the issueViolations prop', () => {
    const { unmount } = renderTable(baseProps);

    expect(document.querySelector('.ant-badge-status-error')).toBeNull();

    unmount();
  });
});
