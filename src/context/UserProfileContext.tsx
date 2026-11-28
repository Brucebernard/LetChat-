import React, { createContext, useCallback, useContext, useState } from 'react';
import { Profile } from '../types';

export type ProfileUserTarget = Partial<Profile> & { id: string };
export type UserProfileMode = 'details' | 'moments';

interface UserProfileContextValue {
  viewedUser: ProfileUserTarget | null;
  viewedMode: UserProfileMode;
  openUserProfile: (user: ProfileUserTarget | null | undefined, mode?: UserProfileMode) => void;
  closeUserProfile: () => void;
}

const UserProfileContext = createContext<UserProfileContextValue>({
  viewedUser: null,
  viewedMode: 'details',
  openUserProfile: () => {},
  closeUserProfile: () => {},
});

export function UserProfileProvider({ children }: { children: React.ReactNode }) {
  const [viewedUser, setViewedUser] = useState<ProfileUserTarget | null>(null);
  const [viewedMode, setViewedMode] = useState<UserProfileMode>('details');

  const openUserProfile = useCallback(
    (user: ProfileUserTarget | null | undefined, mode: UserProfileMode = 'details') => {
      if (!user?.id) return;
      setViewedMode(mode);
      setViewedUser(user);
    },
    []
  );

  const closeUserProfile = useCallback(() => {
    setViewedUser(null);
  }, []);

  return (
    <UserProfileContext.Provider
      value={{ viewedUser, viewedMode, openUserProfile, closeUserProfile }}
    >
      {children}
    </UserProfileContext.Provider>
  );
}

export const useUserProfile = () => useContext(UserProfileContext);
