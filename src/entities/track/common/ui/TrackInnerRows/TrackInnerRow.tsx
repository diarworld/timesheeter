import { TrackCalendarColSum } from 'entities/track/common/ui/TrackCalendarColSum';
import { TrackCalendarInnerRow } from 'entities/track/common/ui/TrackCalendarInnerRow';
import { memo } from 'react';
import { TTrack, TTrackInputEditForm } from 'entities/track/common/model/types';
import { TTrackStartErrorCode } from 'entities/track/common/lib/validate-track-start';
import { TLifecycleMessageValues } from 'entities/track/common/lib/lifecycle-message-values';
import { TrackColumn } from './TrackColumn';
import styles from './TrackInnerRow.module.scss';
import { TrackNameColumn } from './TrackNameColumn';

interface ITrackInnerRowProps {
  track: TTrack;
  issueId: string;
  range: string[];
  isEdit?: boolean;
  isEditTrackComment?: boolean;
  trackCommentEditDisabledReason?: string;
  updateTrack(input: Partial<TTrackInputEditForm>, issueIdOrKey?: string, trackId?: number | string): void;
  deleteTrack(form: { issueIdOrKey: string; trackId: number | string }): void;
  isDarkMode: boolean;
  invalidTrackIds?: Set<number | string> | undefined;
  invalidTrackError?: TTrackStartErrorCode;
  invalidMessageValues?: TLifecycleMessageValues;
}

export const TrackInnerRow = memo(
  ({
    track,
    issueId,
    range,
    isEdit = false,
    updateTrack,
    isEditTrackComment = isEdit,
    trackCommentEditDisabledReason,
    deleteTrack,
    isDarkMode,
    invalidTrackIds,
    invalidTrackError,
    invalidMessageValues,
  }: ITrackInnerRowProps) => (
    <TrackCalendarInnerRow isDarkMode={isDarkMode}>
      <TrackNameColumn
        trackId={track.id}
        trackComment={track.comment}
        issueId={issueId}
        isEdit={isEdit}
        isEditTrackComment={isEditTrackComment}
        updateTrack={updateTrack}
        trackCommentEditDisabledReason={trackCommentEditDisabledReason}
        deleteTrack={deleteTrack}
        isDarkMode={isDarkMode}
      />

      {range.map((date) => (
        <TrackColumn
          key={date.valueOf()}
          date={date}
          track={track}
          issueId={issueId}
          isEdit={isEdit}
          updateTrack={updateTrack}
          isDarkMode={isDarkMode}
          invalidTrackIds={invalidTrackIds}
          invalidTrackError={invalidTrackError}
          invalidMessageValues={invalidMessageValues}
        />
      ))}

      <TrackCalendarColSum track={track} className={styles.sumCol} />
    </TrackCalendarInnerRow>
  ),
);

TrackInnerRow.displayName = 'TrackInnerRow';
