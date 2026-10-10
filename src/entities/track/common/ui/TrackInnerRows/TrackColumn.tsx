import { DateWrapper } from 'features/date/lib/DateWrapper';
import { TTrack, TTrackInputEditForm } from 'entities/track/common/model/types';
import { TTrackStartErrorCode } from 'entities/track/common/lib/validate-track-start';
import { memo } from 'react';
import { useFilterValues } from 'features/filters/lib/useFilterValues';
import { Typography } from 'antd';
import { TrackDurationEdit } from './TrackDurationEdit';
import styles from './TrackColumn.module.scss';

interface ITrackColumnProps {
  track: TTrack;
  date: string;
  issueId: string;
  isEdit?: boolean;
  updateTrack(input: Partial<TTrackInputEditForm>, issueIdOrKey?: string, trackId?: number | string): void;
  isDarkMode: boolean;
  invalidTrackIds?: Set<number | string> | undefined;
  invalidTrackError?: TTrackStartErrorCode;
}

export const TrackColumn = memo(
  ({ track, date, issueId, isEdit, updateTrack, isDarkMode, invalidTrackIds, invalidTrackError }: ITrackColumnProps) => {
    const { utcOffsetInMinutes } = useFilterValues();
    const isSameDay = DateWrapper.getDate({ date: track?.start, utcOffsetInMinutes }).isSame(date, 'day');
    const isInvalid = invalidTrackIds?.has(track.id) ?? false;

    if (!isSameDay) {
      return (
        <td className={styles.cell}>
          <Typography.Text>—</Typography.Text>
        </td>
      );
    }

    return (
      <TrackDurationEdit
        trackItem={track}
        issueId={issueId}
        isEdit={isEdit}
        updateTrack={updateTrack}
        isDarkMode={isDarkMode}
        isInvalid={isInvalid}
        invalidTrackError={invalidTrackError}
      />
    );
  },
);

TrackColumn.displayName = 'TrackColumn';
