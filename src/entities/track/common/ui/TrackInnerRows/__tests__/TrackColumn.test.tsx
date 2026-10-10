import { fireEvent, render, screen } from '@testing-library/react';
import { TrackColumn } from 'entities/track/common/ui/TrackInnerRows/TrackColumn';
import { mockTrack } from '__mocks__/track';

jest.mock('features/filters/lib/useFilterValues', () => ({
  useFilterValues: () => ({ utcOffsetInMinutes: undefined }),
}));

jest.mock('entities/locale/lib/hooks', () => ({
  useMessage: () => (key: string) => key,
}));

// mockTrack.start is '2022-11-15T09:31:32.000+0000', so this date matches the same day
const sameDayDate = '2022-11-15';

describe('TrackColumn invalid track highlight', () => {
  const baseProps = {
    track: mockTrack,
    date: sameDayDate,
    issueId: 'mock-issue-1',
    isDarkMode: false,
    updateTrack: jest.fn(),
  };

  it('marks the violating track day cell with the invalid class and shows the tooltip', async () => {
    const { container } = render(
      <TrackColumn
        {...baseProps}
        invalidTrackIds={new Set([mockTrack.id])}
        invalidTrackError="before-creation"
      />,
    );

    const cell = container.querySelector('td');
    expect(cell).not.toBeNull();
    expect(cell?.className).toContain('col_invalid');

    if (cell) {
      fireEvent.mouseOver(cell);
      fireEvent.mouseEnter(cell);
    }

    expect(await screen.findByText('track.validation.beforeIssueCreation')).toBeInTheDocument();
  });

  it('marks the cell with the dark invalid class in dark mode', () => {
    const { container } = render(
      <TrackColumn
        {...baseProps}
        isDarkMode
        invalidTrackIds={new Set([mockTrack.id])}
        invalidTrackError="after-closure"
      />,
    );

    const cell = container.querySelector('td');
    expect(cell?.className).toContain('col_invalid_dark');
  });

  it('does not add the invalid class when invalidTrackIds is not provided', () => {
    const { container } = render(<TrackColumn {...baseProps} />);

    const cell = container.querySelector('td');
    expect(cell?.className).not.toContain('col_invalid');
  });
});
