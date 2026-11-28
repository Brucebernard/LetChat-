export interface ChatUserPrefs {
  pinnedChatIds: string[];
  mutedChatIds: string[];
  archivedChatIds: string[];
  blockedUserIds: string[];
  pinnedGroupIds: string[];
  pinnedAccountIds: string[];
  deletedForMeIds: Record<string, true>;
  clearedChatAt: Record<string, string>;
}

const STORAGE_PREFIX = 'letchat_flow_prefs_v1_';

const EMPTY_PREFS: ChatUserPrefs = {
  pinnedChatIds: [],
  mutedChatIds: [],
  archivedChatIds: [],
  blockedUserIds: [],
  pinnedGroupIds: [],
  pinnedAccountIds: [],
  deletedForMeIds: {},
  clearedChatAt: {},
};

function emitPrefsChanged(userId: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('flow:chat-prefs-changed', { detail: { userId } }));
  }
}

export function getChatPrefs(userId?: string | null): ChatUserPrefs {
  if (!userId || typeof localStorage === 'undefined') return { ...EMPTY_PREFS };
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return { ...EMPTY_PREFS };
    const parsed = JSON.parse(raw) as Partial<ChatUserPrefs>;
    return {
      pinnedChatIds: Array.isArray(parsed.pinnedChatIds) ? parsed.pinnedChatIds : [],
      mutedChatIds: Array.isArray(parsed.mutedChatIds) ? parsed.mutedChatIds : [],
      archivedChatIds: Array.isArray(parsed.archivedChatIds) ? parsed.archivedChatIds : [],
      blockedUserIds: Array.isArray(parsed.blockedUserIds) ? parsed.blockedUserIds : [],
      pinnedGroupIds: Array.isArray(parsed.pinnedGroupIds) ? parsed.pinnedGroupIds : [],
      pinnedAccountIds: Array.isArray(parsed.pinnedAccountIds) ? parsed.pinnedAccountIds : [],
      deletedForMeIds:
        parsed.deletedForMeIds && typeof parsed.deletedForMeIds === 'object'
          ? parsed.deletedForMeIds
          : {},
      clearedChatAt:
        parsed.clearedChatAt && typeof parsed.clearedChatAt === 'object'
          ? parsed.clearedChatAt
          : {},
    };
  } catch {
    return { ...EMPTY_PREFS };
  }
}

function saveChatPrefs(userId: string, prefs: ChatUserPrefs): ChatUserPrefs {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(prefs));
    } catch {
      // ignore quota errors
    }
  }
  emitPrefsChanged(userId);
  return prefs;
}

function toggleListValue(list: string[], value: string, putFirst = true): { next: string[]; added: boolean } {
  if (list.includes(value)) {
    return { next: list.filter((id) => id !== value), added: false };
  }
  return { next: putFirst ? [value, ...list] : [...list, value], added: true };
}

export function togglePinChat(userId: string, chatId: string): { prefs: ChatUserPrefs; pinned: boolean } {
  const current = getChatPrefs(userId);
  const { next, added } = toggleListValue(current.pinnedChatIds, chatId, true);
  return { prefs: saveChatPrefs(userId, { ...current, pinnedChatIds: next }), pinned: added };
}

export function toggleMuteChat(userId: string, chatId: string): { prefs: ChatUserPrefs; muted: boolean } {
  const current = getChatPrefs(userId);
  const { next, added } = toggleListValue(current.mutedChatIds, chatId, false);
  return { prefs: saveChatPrefs(userId, { ...current, mutedChatIds: next }), muted: added };
}

export function toggleArchiveChat(userId: string, chatId: string): { prefs: ChatUserPrefs; archived: boolean } {
  const current = getChatPrefs(userId);
  const { next, added } = toggleListValue(current.archivedChatIds, chatId, false);
  const nextPinned = added
    ? current.pinnedChatIds.filter((id) => id !== chatId)
    : current.pinnedChatIds;
  return {
    prefs: saveChatPrefs(userId, { ...current, archivedChatIds: next, pinnedChatIds: nextPinned }),
    archived: added,
  };
}

export function toggleBlockUser(userId: string, targetUserId: string): { prefs: ChatUserPrefs; blocked: boolean } {
  const current = getChatPrefs(userId);
  const { next, added } = toggleListValue(current.blockedUserIds, targetUserId, false);
  return { prefs: saveChatPrefs(userId, { ...current, blockedUserIds: next }), blocked: added };
}

export function togglePinGroup(userId: string, groupId: string): { prefs: ChatUserPrefs; pinned: boolean } {
  const current = getChatPrefs(userId);
  const { next, added } = toggleListValue(current.pinnedGroupIds, groupId, true);
  return { prefs: saveChatPrefs(userId, { ...current, pinnedGroupIds: next }), pinned: added };
}

export function togglePinAccount(userId: string, accountId: string): { prefs: ChatUserPrefs; pinned: boolean } {
  const current = getChatPrefs(userId);
  const { next, added } = toggleListValue(current.pinnedAccountIds, accountId, true);
  return { prefs: saveChatPrefs(userId, { ...current, pinnedAccountIds: next }), pinned: added };
}

export function markDeletedForMe(userId: string, messageId: string): ChatUserPrefs {
  const current = getChatPrefs(userId);
  return saveChatPrefs(userId, {
    ...current,
    deletedForMeIds: { ...current.deletedForMeIds, [messageId]: true },
  });
}

export function markChatCleared(userId: string, chatId: string): ChatUserPrefs {
  const current = getChatPrefs(userId);
  return saveChatPrefs(userId, {
    ...current,
    pinnedChatIds: current.pinnedChatIds.filter((id) => id !== chatId),
    archivedChatIds: current.archivedChatIds.filter((id) => id !== chatId),
    clearedChatAt: { ...current.clearedChatAt, [chatId]: new Date().toISOString() },
  });
}
