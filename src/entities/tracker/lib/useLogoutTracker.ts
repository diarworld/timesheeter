import { TTrackerConfig } from 'entities/tracker/model/types';
import { useCallback } from 'react';
import { trackers as _trackers } from 'entities/tracker/model/reducers';
import { CURRENT_ORG_ID_STORAGE_KEY } from 'entities/organization/model/constants';
import { useAppDispatch } from 'shared/lib/hooks';

export const useLogoutTracker = (tracker: TTrackerConfig) => {
  const dispatch = useAppDispatch();

  const logout = useCallback(() => {
    // forget the last login time so that the next auth redirect would ask the user to choose an account
    // (otherwise Yandex OAuth silently re-authorizes the current account)
    dispatch(_trackers.actions.logoutTracker(tracker));
    // Remove the cookie first, then reload.
    localStorage.removeItem(CURRENT_ORG_ID_STORAGE_KEY);
    fetch('/api/set-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clear: true }),
    }).then(() => {
      window.location.reload();
    });
  }, [dispatch, tracker]);

  return logout;
};
