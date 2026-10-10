import { TTrack } from 'entities/track/common/model/types';
import { TYandexIssue } from 'entities/issue/yandex/model/types';
import { getYandexIssueLifecycle } from 'entities/issue/yandex/lib/get-yandex-issue-lifecycle';
import { TTrackStartErrorCode, validateTrackStart } from 'entities/track/common/lib/validate-track-start';

export const computeIssueViolations = (args: {
  tracks: TTrack[];
  issues: TYandexIssue[];
  utcOffsetInMinutes?: number;
}): Record<string, TTrackStartErrorCode> => {
  const { tracks, issues, utcOffsetInMinutes } = args;
  const violations: Record<string, TTrackStartErrorCode> = {};

  for (const issue of issues) {
    const lifecycle = getYandexIssueLifecycle(issue);
    for (const track of tracks) {
      if (track.issueKey !== issue.key) {
        continue;
      }
      const result = validateTrackStart({ start: track.start, lifecycle, utcOffsetInMinutes });
      if (!result.ok) {
        violations[issue.key] = result.code;
        break;
      }
    }
  }

  return violations;
};
