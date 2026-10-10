import { App } from 'antd';
import { yandexTrackApi } from 'entities/track/yandex/model/yandex-api';
import { TTrackInputEditForm } from 'entities/track/common/model/types';
import { useCallback } from 'react';
import { TTrackerConfig } from 'entities/tracker/model/types';
import { DateWrapper } from 'features/date/lib/DateWrapper';
import { useFilters } from 'features/filters/lib/useFilters';
import { useMessage } from 'entities/locale/lib/hooks';
import { yandexIssueApi } from 'entities/issue/yandex/model/yandex-api';
import { getYandexIssueLifecycle } from 'entities/issue/yandex/lib/get-yandex-issue-lifecycle';
import { TrackStartValidationError, validateTrackStart } from 'entities/track/common/lib/validate-track-start';
import { getLifecycleMessageValues } from 'entities/track/common/lib/lifecycle-message-values';

export function useUpdateYandexTrack(tracker: TTrackerConfig) {
  const [startUpdateMutation, { isLoading: isTrackUpdateLoading }] = yandexTrackApi.useUpdateYandexTrackMutation();
  const [getIssue] = yandexIssueApi.useLazyGetYandexIssueQuery();
  const { utcOffsetInMinutes } = useFilters();
  const message = useMessage();
  const { message: antMessage } = App.useApp();

  const updateTrack = useCallback(
    async (
      input: Partial<TTrackInputEditForm>,
      issueIdOrKey?: string,
      trackId?: number | string,
      originalStart?: string,
    ) => {
      if (!trackId || !issueIdOrKey) return;

      // Decision: editing a violating track's date to a VALID date is allowed; keeping a violating
      // date is blocked by design. Remediation for historical violating tracks = delete + re-create.
      if (input.start && originalStart) {
        const nextStartInstant = DateWrapper.getDate({ date: input.start, utcOffsetInMinutes }).valueOf();
        const prevStartInstant = DateWrapper.getDate({ date: originalStart, utcOffsetInMinutes }).valueOf();

        if (
          !Number.isNaN(nextStartInstant) &&
          !Number.isNaN(prevStartInstant) &&
          nextStartInstant !== prevStartInstant
        ) {
          const issue = await getIssue({ issueIdOrKey, tracker })
            .unwrap()
            .catch(() => null);

          if (issue) {
            const lifecycle = getYandexIssueLifecycle(issue);
            const validation = validateTrackStart({
              start: input.start,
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
      }

      const form = { ...input };
      if (input.start && utcOffsetInMinutes !== undefined) {
        form.start = DateWrapper.getDateFormat(
          DateWrapper.getDate({ date: input.start, utcOffsetInMinutes }),
          undefined,
          utcOffsetInMinutes,
        );
      }

      startUpdateMutation({
        tracker,
        form,
        param: {
          issueIdOrKey,
          trackId,
        },
      });
    },
    [tracker, startUpdateMutation, getIssue, utcOffsetInMinutes, message, antMessage],
  );

  return { updateTrack, isTrackUpdateLoading };
}
