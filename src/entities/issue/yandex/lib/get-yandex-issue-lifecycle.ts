import { TIssueLifecycle } from 'entities/issue/common/model/types';
import { TYandexIssue } from 'entities/issue/yandex/model/types';

export const getYandexIssueLifecycle = (issue: TYandexIssue): TIssueLifecycle => ({
  createdAt: issue.createdAt,
  statusKey: issue.status.key as string,
  statusStartTime: issue.statusStartTime ?? null,
});
