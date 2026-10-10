import { TTrack } from 'entities/track/common/model/types';
import { TYandexIssue } from 'entities/issue/yandex/model/types';
import { getYandexIssueLifecycle } from 'entities/issue/yandex/lib/get-yandex-issue-lifecycle';
import { TTrackStartErrorCode, validateTrackStart } from 'entities/track/common/lib/validate-track-start';
import { getLifecycleMessageValues, TLifecycleMessageValues } from 'entities/track/common/lib/lifecycle-message-values';

export type TIssueViolationInfo = {
  code: TTrackStartErrorCode;
  messageValues: TLifecycleMessageValues;
};

export const computeIssueViolations = (args: {
  tracks: TTrack[];
  issues: TYandexIssue[];
  utcOffsetInMinutes?: number;
}): Record<string, TIssueViolationInfo> => {
  const { tracks, issues, utcOffsetInMinutes } = args;
  const violations: Record<string, TIssueViolationInfo> = {};

  for (const issue of issues) {
    const lifecycle = getYandexIssueLifecycle(issue);
    for (const track of tracks) {
      if (track.issueKey !== issue.key) {
        continue;
      }
      const result = validateTrackStart({ start: track.start, lifecycle, utcOffsetInMinutes });
      if (!result.ok) {
        violations[issue.key] = {
          code: result.code,
          messageValues: getLifecycleMessageValues(lifecycle, utcOffsetInMinutes),
        };
        break;
      }
    }
  }

  return violations;
};
