import { memo } from 'react';
import { TTrack, TTrackInputEditForm } from 'entities/track/common/model/types';
import { TTrackStartErrorCode } from 'entities/track/common/lib/validate-track-start';
import { TrackInnerRow } from './TrackInnerRow';

interface ITrackInnerProps {
  range: string[];
  tracks: TTrack[] | undefined;
  issueId: string;
  isEdit?: boolean;
  isEditTrackComment?: boolean;
  trackCommentEditDisabledReason?: string;
  updateTrack(input: Partial<TTrackInputEditForm>, issueIdOrKey?: string, trackId?: number | string): void;
  deleteTrack(form: { issueIdOrKey: string; trackId: number | string }): void;
  isDarkMode: boolean;
  invalidTrackIds?: Set<number | string> | undefined;
  invalidTrackError?: TTrackStartErrorCode;
}

export const TrackInnerRows = memo(
  ({
    range,
    issueId,
    tracks,
    isEdit = false,
    isEditTrackComment = isEdit,
    updateTrack,
    trackCommentEditDisabledReason,
    deleteTrack,
    isDarkMode,
    invalidTrackIds,
    invalidTrackError,
  }: ITrackInnerProps) => {
    if (!tracks || !tracks.length) {
      return null;
    }

    return (
      <>
        {tracks.map((track) => (
          <TrackInnerRow
            range={range}
            key={track.id}
            track={track}
            issueId={issueId}
            isEdit={isEdit}
            isEditTrackComment={isEditTrackComment}
            trackCommentEditDisabledReason={trackCommentEditDisabledReason}
            updateTrack={updateTrack}
            deleteTrack={deleteTrack}
            isDarkMode={isDarkMode}
            invalidTrackIds={invalidTrackIds}
            invalidTrackError={invalidTrackError}
          />
        ))}
      </>
    );
  },
);

TrackInnerRows.displayName = 'TrackInnerRows';
