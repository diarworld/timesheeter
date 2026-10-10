import { memo, useMemo } from 'react';
import { useCurrentYandexTracksByIssue } from 'entities/track/yandex/lib/hooks/use-current-yandex-tracks-by-issue';
import { TrackCalendarRow, TTrackCalendarRowProps } from 'entities/track/common/ui/TrackCalendarRow/TrackCalendarRow';
import { validateTrackStart, TTrackStartErrorCode } from 'entities/track/common/lib/validate-track-start';
import { getLifecycleMessageValues } from 'entities/track/common/lib/lifecycle-message-values';
import { useFilterValues } from 'features/filters/lib/useFilterValues';
import { TTrack } from 'entities/track/common/model/types';
import { getYandexIssueLifecycle } from 'entities/issue/yandex/lib/get-yandex-issue-lifecycle';
import { TYandexTrackerConfig } from 'entities/tracker/model/types';

type TProps = Omit<TTrackCalendarRowProps, 'tracks' | 'date2IssueTracks'> & {
  tracker: TYandexTrackerConfig;
};

export const YandexTrackCalendarRowConnected = memo((props: TProps) => {
  const { tracker, issue } = props;
  const issueKey = issue.key;

  const { utcOffsetInMinutes } = useFilterValues();

  const { trackList, date2Tracks } = useCurrentYandexTracksByIssue(issueKey, tracker);

  const lifecycle = useMemo(() => ('createdAt' in issue ? getYandexIssueLifecycle(issue) : null), [issue]);

  const { invalidTrackIds, invalidTrackError, invalidMessageValues } = useMemo(() => {
    const ids = new Set<number | string>();
    let errorCode: TTrackStartErrorCode | undefined;

    trackList.forEach((track: TTrack) => {
      const validation = validateTrackStart({ start: track.start, lifecycle });
      if (!validation.ok) {
        ids.add(track.id);
        errorCode ??= validation.code;
      }
    });

    return {
      invalidTrackIds: ids,
      invalidTrackError: errorCode,
      invalidMessageValues:
        errorCode && lifecycle ? getLifecycleMessageValues(lifecycle, utcOffsetInMinutes) : undefined,
    };
  }, [trackList, lifecycle, utcOffsetInMinutes]);

  return (
    <TrackCalendarRow
      {...props}
      tracks={trackList}
      date2IssueTracks={date2Tracks}
      invalidTrackIds={invalidTrackIds}
      invalidTrackError={invalidTrackError}
      invalidMessageValues={invalidMessageValues}
    />
  );
});

YandexTrackCalendarRowConnected.displayName = 'YandexTrackCalendarRowConnected';
