import { TIssueLifecycle } from 'entities/issue/common/model/types';
import { parseTrackerInstant } from 'entities/track/common/lib/validate-track-start';
import { DateWrapper } from 'features/date/lib/DateWrapper';

export type TLifecycleMessageValues = {
  createdAt?: string;
  statusStartTime?: string;
};

const LIFECYCLE_DATE_FORMAT = 'DD.MM.YYYY HH:mm';

// Formats a lifecycle instant for validation messages in the user's timezone.
// `toISOString()` ends with `Z`, so dayjs falls back to native Date parsing and keeps the
// instant; `getDate` then shifts the display into the user's timezone.
const formatLifecycleDate = (iso: string, utcOffsetInMinutes: number | undefined): string | undefined => {
  const time = parseTrackerInstant(iso);
  if (Number.isNaN(time)) {
    return undefined;
  }
  return DateWrapper.getDate({ date: new Date(time).toISOString(), utcOffsetInMinutes }).format(LIFECYCLE_DATE_FORMAT);
};

export const getLifecycleMessageValues = (
  lifecycle: TIssueLifecycle,
  utcOffsetInMinutes: number | undefined,
): TLifecycleMessageValues => ({
  // fall back to the raw string when the instant cannot be parsed, so the message still
  // carries the timestamp reported by the tracker
  createdAt: formatLifecycleDate(lifecycle.createdAt, utcOffsetInMinutes) ?? lifecycle.createdAt,
  statusStartTime: lifecycle.statusStartTime
    ? formatLifecycleDate(lifecycle.statusStartTime, utcOffsetInMinutes) ?? lifecycle.statusStartTime
    : undefined,
});
