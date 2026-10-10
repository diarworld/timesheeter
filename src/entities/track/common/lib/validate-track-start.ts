import { DateWrapper } from 'features/date/lib/DateWrapper';
import { FINAL_ISSUE_STATUSES } from 'entities/issue/common/lib/constants';
import { TIssueLifecycle } from 'entities/issue/common/model/types';

export type TTrackStartErrorCode = 'before-creation' | 'after-closure';

export type TTrackStartValidation = { ok: true } | { ok: false; code: TTrackStartErrorCode };

export class TrackStartValidationError extends Error {
  constructor(public code: TTrackStartErrorCode) {
    super(code);
    this.name = 'TrackStartValidationError';
  }
}

type TTrackStartArgs = {
  start: string;
  lifecycle?: TIssueLifecycle | null;
  utcOffsetInMinutes?: number;
};

// Yandex tracker returns timestamps like "2025-01-10T08:00:00.000+0300" (no colon in the offset).
// Some engines (e.g. Safari) fail to parse a no-colon offset, so we normalize it before `new Date`.
const normalizeOffset = (iso: string): string => iso.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');

export const parseTrackerInstant = (iso: string): number => {
  const time = new Date(normalizeOffset(iso)).getTime();
  return Number.isNaN(time) ? NaN : time;
};

// `valueOf()` (not `new Date(format)`) keeps the instant; dayjs `utcOffset()` applied twice makes
// `format()` emit a string that does not re-parse to the same instant.
const parseStartInstant = (start: string, utcOffsetInMinutes: number | undefined): number => {
  const ms = DateWrapper.getDate({ date: start, utcOffsetInMinutes }).valueOf();
  return Number.isNaN(ms) ? NaN : ms;
};

export const validateTrackStart = ({ start, lifecycle, utcOffsetInMinutes }: TTrackStartArgs): TTrackStartValidation => {
  if (!lifecycle) {
    return { ok: true };
  }

  const startTime = parseStartInstant(start, utcOffsetInMinutes);
  const createdAtTime = parseTrackerInstant(lifecycle.createdAt);
  if (Number.isNaN(startTime) || Number.isNaN(createdAtTime)) {
    return { ok: true };
  }

  if (startTime <= createdAtTime) {
    return { ok: false, code: 'before-creation' };
  }

  if (FINAL_ISSUE_STATUSES.includes(lifecycle.statusKey)) {
    if (lifecycle.statusStartTime !== null) {
      const statusStartTime = parseTrackerInstant(lifecycle.statusStartTime);
      if (!Number.isNaN(statusStartTime) && statusStartTime < startTime) {
        return { ok: false, code: 'after-closure' };
      }
    }
  }

  return { ok: true };
};
