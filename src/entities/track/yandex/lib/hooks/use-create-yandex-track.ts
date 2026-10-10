import { useCallback } from 'react';
import { App } from 'antd';
import { yandexTrackApi } from 'entities/track/yandex/model/yandex-api';
import { useAppDispatch } from 'shared/lib/hooks';
import { track } from 'entities/track/common/model/reducers';
import { humanReadableDurationToISO } from 'entities/track/common/lib/human-readable-duration-to-iso';
import { TTrackFormCreateFields } from 'entities/track/common/ui/TrackFormCreate/types';
import { TTrackerConfig } from 'entities/tracker/model/types';
import { DateWrapper } from 'features/date/lib/DateWrapper';
import { useFilters } from 'features/filters/lib/useFilters';
import { useMessage } from 'entities/locale/lib/hooks';
import { yandexIssueApi } from 'entities/issue/yandex/model/yandex-api';
import { getYandexIssueLifecycle } from 'entities/issue/yandex/lib/get-yandex-issue-lifecycle';
import { TrackStartValidationError, validateTrackStart } from 'entities/track/common/lib/validate-track-start';
import { getLifecycleMessageValues } from 'entities/track/common/lib/lifecycle-message-values';

export function useCreateYandexTrack(tracker: TTrackerConfig) {
  const [createTrackMutation, { isLoading: isTrackCreateLoading }] = yandexTrackApi.useCreateYandexTrackMutation();
  const [getIssue] = yandexIssueApi.useLazyGetYandexIssueQuery();
  const dispatch = useAppDispatch();
  const { utcOffsetInMinutes } = useFilters();
  const message = useMessage();
  const { message: antMessage } = App.useApp();

  const createTrack = useCallback(
    async (params: TTrackFormCreateFields) => {
      const duration = humanReadableDurationToISO(params.duration);
      if (!duration) {
        return;
      }

      const startInTimezone =
        utcOffsetInMinutes !== undefined
          ? DateWrapper.getDateFormat(
              DateWrapper.getDate({ date: params.start, utcOffsetInMinutes }),
              undefined,
              utcOffsetInMinutes,
            )
          : params.start;

      // Fail-open blocking guard: when we know the issue lifecycle, reject a start that
      // falls before the issue was created or after it was closed, so batch callers'
      // try/catch skips their success path.
      if (params.issueKey) {
        const issue = await getIssue({ issueIdOrKey: params.issueKey, tracker })
          .unwrap()
          .catch(() => null);

        if (issue) {
          const lifecycle = getYandexIssueLifecycle(issue);
          const validation = validateTrackStart({
            start: params.start,
            lifecycle,
            utcOffsetInMinutes,
          });

          if (!validation.ok) {
            antMessage.error(
              message(
                validation.code === 'before-creation'
                  ? 'track.validation.beforeIssueCreation'
                  : 'track.validation.afterIssueClosure',
                getLifecycleMessageValues(lifecycle, utcOffsetInMinutes),
              ),
            );
            throw new TrackStartValidationError(validation.code);
          }
        }
      }

      await createTrackMutation({
        ...params,
        duration,
        start: startInTimezone,
        tracker,
      });
      dispatch(track.actions.setInputCreate());
    },
    [tracker, createTrackMutation, getIssue, dispatch, utcOffsetInMinutes, message, antMessage],
  );

  return { isTrackCreateLoading, createTrack };
}
