import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Phone,
  Video,
  Users,
  Plus,
  Image as ImageIcon,
  Film,
  FileText,
  Sticker,
  X,
  Reply,
  Trash2,
  ShieldCheck,
  UserPlus,
  UserMinus,
  LogOut,
  Globe,
  Lock,
  Play,
  Download,
  Search,
  AlertTriangle,
  Keyboard,
  Pencil,
  Copy,
  Pin,
  PinOff,
  Check,
} from 'lucide-react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, uploadWithProgress } from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import { useFlowKeyboard } from '../../context/KeyboardContext';
import { useUserProfile } from '../../context/UserProfileContext';
import LeafSendIcon from '../Common/LeafSendIcon';
import {
  compressImage,
  compressVideoForNetwork,
  copyToClipboard,
  fastSaveMedia,
  formatBytes,
} from '../../utils/mediaUtils';
import {
  playReceiveSound,
  playSendSound,
} from '../../utils/messageSounds';
import { normalizeProfileRecord } from '../../utils/friendService';
import { canEditMessageWithinWindow } from '../../utils/chatMessageCodec';
import {
  ChatUserPrefs,
  getChatPrefs,
  markDeletedForMe,
  togglePinAccount,
} from '../../utils/chatPrefsStorage';
import {
  getCachedGroupMessages,
  getDisplayName,
  getUsernameHandle,
  setCachedGroupMessages,
} from '../../utils/appCache';
import { ProfileAvatar, VerifiedNameBadge } from '../Common/VerifiedBadge';
import { WeChatHoldToRecordButton, VoiceNotePlayer } from '../Voice/WeChatVoiceBar';
import StickerPicker from '../Stickers/StickerPicker';
import GroupCallOverlay from './GroupCallOverlay';
import {
  GroupCallSession,
  GroupItem,
  GroupMember,
  GroupMessage,
  Profile,
} from '../../types';

const REACTION_EMOJIS = ['❤️', '😂', '🔥', '👍', '👏', '🙏'];

interface GroupChatRoomProps {
  group: GroupItem;
  friends: Profile[];
  onBack: () => void;
  onGroupUpdated: () => void;
  onGroupDeleted: () => void;
}

export default function GroupChatRoom({
  group: initialGroup,
  friends,
  onBack,
  onGroupUpdated,
  onGroupDeleted,
}: GroupChatRoomProps) {
  const { profile } = useAuth();
  const { theme } = useTheme();
  const { lowDataMode, isSlowNetwork } = useSettings();
  const { showToast } = useToast();
  const { openKeyboard, syncFieldText } = useFlowKeyboard();
  const { openUserProfile } = useUserProfile();

  const [group, setGroup] = useState<GroupItem>(initialGroup);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [messages, setMessages] = useState<GroupMessage[]>(() =>
    getCachedGroupMessages(initialGroup.id) || []
  );
  const [loading, setLoading] = useState(() => !getCachedGroupMessages(initialGroup.id));
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<GroupMessage | null>(null);
  const [showAttach, setShowAttach] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const [showMembersSheet, setShowMembersSheet] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [activeMsgMenu, setActiveMsgMenu] = useState<GroupMessage | null>(null);
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [typingNames, setTypingNames] = useState<string[]>([]);
  const [groupCall, setGroupCall] = useState<GroupCallSession | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(60);
  const [chatPrefs, setChatPrefs] = useState<ChatUserPrefs>(() => getChatPrefs(profile?.id));

  useEffect(() => {
    setVisibleLimit(60);
  }, [group.id]);

  useEffect(() => {
    setChatPrefs(getChatPrefs(profile?.id));
    const onPrefsChanged = () => setChatPrefs(getChatPrefs(profile?.id));
    window.addEventListener('flow:chat-prefs-changed', onPrefsChanged);
    return () => window.removeEventListener('flow:chat-prefs-changed', onPrefsChanged);
  }, [profile?.id]);

  // Voice recording state
  const [recordingVoice, setRecordingVoice] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setGroup(initialGroup);
  }, [initialGroup]);

  const markGroupRead = useCallback(async () => {
    if (!profile?.id) return;
    await supabase
      .from('group_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('group_id', group.id)
      .eq('user_id', profile.id);
  }, [group.id, profile?.id]);

  const loadGroupDetails = useCallback(async () => {
    const [{ data: gRow }, { data: mRows }] = await Promise.all([
      supabase.from('groups').select('*').eq('id', group.id).maybeSingle(),
      supabase
        .from('group_members')
        .select('*, profile:profiles(*)')
        .eq('group_id', group.id)
        .order('joined_at', { ascending: true }),
    ]);

    if (gRow) {
      setGroup((prev) => ({
        ...prev,
        ...(gRow as GroupItem),
      }));
    }

    if (mRows) {
      const normalizedMembers: GroupMember[] = (mRows as Record<string, unknown>[]).map((r) => ({
        group_id: String(r.group_id || group.id),
        user_id: String(r.user_id || ''),
        role: r.role === 'admin' ? 'admin' : 'member',
        last_read_at: typeof r.last_read_at === 'string' ? r.last_read_at : null,
        joined_at: typeof r.joined_at === 'string' ? r.joined_at : undefined,
        profile: r.profile
          ? normalizeProfileRecord(r.profile as Record<string, unknown>)
          : undefined,
      }));
      setMembers(normalizedMembers);
    }
  }, [group.id]);

  const loadMessages = useCallback(async () => {
    const { data, error } = await supabase
      .from('group_messages')
      .select('*, sender:profiles(*)')
      .eq('group_id', group.id)
      .order('created_at', { ascending: true })
      .limit(250);

    if (!error && data) {
      const mapped: GroupMessage[] = (data as Record<string, unknown>[]).map((r) => ({
        id: String(r.id || ''),
        group_id: String(r.group_id || group.id),
        sender_id: String(r.sender_id || ''),
        content: String(r.content || ''),
        type: (String(r.type || 'text') as GroupMessage['type']) || 'text',
        media_url: typeof r.media_url === 'string' ? r.media_url : null,
        file_name: typeof r.file_name === 'string' ? r.file_name : null,
        file_size: typeof r.file_size === 'number' ? r.file_size : 0,
        duration: typeof r.duration === 'number' ? r.duration : 0,
        reply_to_id: typeof r.reply_to_id === 'string' ? r.reply_to_id : null,
        reactions:
          r.reactions && typeof r.reactions === 'object'
            ? (r.reactions as Record<string, string[]>)
            : {},
        is_edited: Boolean(r.is_edited),
        edited_at: typeof r.edited_at === 'string' ? r.edited_at : null,
        deleted_for_everyone: Boolean(r.deleted_for_everyone),
        created_at: String(r.created_at || new Date().toISOString()),
        sender: r.sender
          ? normalizeProfileRecord(r.sender as Record<string, unknown>)
          : undefined,
      }));
      setMessages(mapped);
      setCachedGroupMessages(group.id, mapped);
      markGroupRead();
    }
    setLoading(false);
  }, [group.id, markGroupRead]);

  useEffect(() => {
    const cached = getCachedGroupMessages(group.id);
    if (cached && cached.length > 0) {
      setMessages(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    loadGroupDetails();
    loadMessages();

    const ch = supabase.channel(`group-room-${group.id}`, {
      config: {
        presence: { key: profile?.id || 'anon' },
      },
    });

    const syncTyping = () => {
      const st = ch.presenceState<{ userId?: string; name?: string; isTyping?: boolean }>();
      const names: string[] = [];
      for (const entries of Object.values(st)) {
        for (const e of entries) {
          if (e.userId && e.userId !== profile?.id && e.isTyping && e.name) {
            if (!names.includes(e.name)) names.push(e.name);
          }
        }
      }
      setTypingNames(names);
    };

    ch.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'group_messages', filter: `group_id=eq.${group.id}` },
      (payload) => {
        const row = payload.new as { id?: string; sender_id?: string } | null;
        if (payload.eventType === 'INSERT' && row?.sender_id && row.sender_id !== profile?.id) {
          playReceiveSound({ messageId: row.id, vibrate: true });
        }
        loadMessages();
      }
    )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'group_members', filter: `group_id=eq.${group.id}` },
        () => {
          loadGroupDetails();
          onGroupUpdated();
        }
      )
      .on('broadcast', { event: 'group_message_edited' }, ({ payload }) => {
        const p = payload as { messageId?: string; content?: string; editedAt?: string };
        if (!p?.messageId || typeof p.content !== 'string') return;
        setMessages((prev) => {
          const next = prev.map((m) =>
            m.id === p.messageId
              ? { ...m, content: p.content!, is_edited: true, edited_at: p.editedAt || new Date().toISOString() }
              : m
          );
          setCachedGroupMessages(group.id, next);
          return next;
        });
      })
      .on('presence', { event: 'sync' }, syncTyping)
      .on('presence', { event: 'join' }, syncTyping)
      .on('presence', { event: 'leave' }, syncTyping)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED' && profile?.id) {
          await ch.track({
            userId: profile.id,
            name: profile.full_name || profile.name || profile.username,
            isTyping: false,
          });
        }
      });

    channelRef.current = ch;

    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      ch.untrack().catch(() => {});
      supabase.removeChannel(ch);
    };
  }, [group.id, loadGroupDetails, loadMessages, onGroupUpdated, profile]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: messages.length > 40 ? 'auto' : 'smooth' });
  }, [messages.length, typingNames.length]);

  const myRole = useMemo(() => {
    const me = members.find((m) => m.user_id === profile?.id);
    if (me) return me.role;
    if (group.created_by === profile?.id) return 'admin';
    return 'member';
  }, [group.created_by, members, profile?.id]);

  const isAdmin = myRole === 'admin';

  const setTyping = (active: boolean) => {
    if (!channelRef.current || !profile?.id) return;
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    channelRef.current
      .track({
        userId: profile.id,
        name: profile.full_name || profile.name || profile.username,
        isTyping: active,
      })
      .catch(() => {});
    if (active) {
      typingTimerRef.current = setTimeout(() => setTyping(false), 2500);
    }
  };

  const uploadMedia = async (file: File, folder: string): Promise<string> => {
    const safeName = (file.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `groups/${group.id}/${folder}/${Date.now()}_${safeName}`;
    return uploadWithProgress('letchat-media', path, file, setUploadPct);
  };

  const insertGroupMessage = async (payload: {
    type: GroupMessage['type'];
    content: string;
    media_url?: string | null;
    file_name?: string | null;
    file_size?: number;
    duration?: number;
  }) => {
    if (!profile) return;
    const { data, error } = await supabase
      .from('group_messages')
      .insert({
        group_id: group.id,
        sender_id: profile.id,
        type: payload.type,
        content: payload.content,
        media_url: payload.media_url || null,
        file_name: payload.file_name || null,
        file_size: payload.file_size || 0,
        duration: payload.duration || 0,
        reply_to_id: replyTo?.id || null,
      })
      .select('*, sender:profiles(*)')
      .single();

    if (error) {
      showToast(error.message || 'Could not send message', 'error');
      return;
    }
    setReplyTo(null);
    if (data) {
      const r = data as Record<string, unknown>;
      const mapped: GroupMessage = {
        id: String(r.id || ''),
        group_id: group.id,
        sender_id: profile.id,
        content: String(r.content || ''),
        type: (String(r.type || 'text') as GroupMessage['type']) || 'text',
        media_url: typeof r.media_url === 'string' ? r.media_url : null,
        file_name: typeof r.file_name === 'string' ? r.file_name : null,
        file_size: typeof r.file_size === 'number' ? r.file_size : 0,
        duration: typeof r.duration === 'number' ? r.duration : 0,
        reply_to_id: typeof r.reply_to_id === 'string' ? r.reply_to_id : null,
        reactions: {},
        deleted_for_everyone: false,
        created_at: String(r.created_at || new Date().toISOString()),
        sender: profile,
      };
      setMessages((prev) => {
        const next = prev.some((m) => m.id === mapped.id) ? prev : [...prev, mapped];
        setCachedGroupMessages(group.id, next);
        return next;
      });
    }
    markGroupRead();
    onGroupUpdated();
  };

  const saveEditedGroupMessage = async (msg: GroupMessage, rawNewText: string) => {
    const trimmed = rawNewText.trim();
    if (!trimmed) return;
    if (!canEditMessageWithinWindow(msg.created_at)) {
      showToast('Messages can only be edited within 15 minutes', 'error');
      setEditingMsg(null);
      setText('');
      return;
    }
    const editedAt = new Date().toISOString();
    setMessages((prev) => {
      const next = prev.map((m) =>
        m.id === msg.id ? { ...m, content: trimmed, is_edited: true, edited_at: editedAt } : m
      );
      setCachedGroupMessages(group.id, next);
      return next;
    });
    setEditingMsg(null);
    setText('');
    setTyping(false);

    let { error } = await supabase
      .from('group_messages')
      .update({ content: trimmed, is_edited: true, edited_at: editedAt })
      .eq('id', msg.id);
    if (error) {
      const retry = await supabase
        .from('group_messages')
        .update({ content: trimmed })
        .eq('id', msg.id);
      error = retry.error;
    }
    if (error) {
      showToast(error.message || 'Could not save edit', 'error');
      loadMessages();
      return;
    }
    channelRef.current
      ?.send({
        type: 'broadcast',
        event: 'group_message_edited',
        payload: { messageId: msg.id, content: trimmed, editedAt },
      })
      .catch(() => {});
    onGroupUpdated();
  };

  const sendGroupPlainText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    if (editingMsg) {
      await saveEditedGroupMessage(editingMsg, trimmed);
      return;
    }
    setText('');
    setTyping(false);
    playSendSound();
    await insertGroupMessage({ type: 'text', content: trimmed });
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendGroupPlainText(text);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setShowAttach(false);
    setUploadPct(10);
    try {
      const compressed = await compressImage(file, { lowDataMode, isSlowNetwork });
      const url = await uploadMedia(compressed, 'images');
      playSendSound();
      await insertGroupMessage({
        type: 'image',
        content: '',
        media_url: url,
        file_name: compressed.name,
        file_size: compressed.size,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Image upload failed', 'error');
    } finally {
      setUploadPct(null);
    }
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      showToast('Video exceeds 50MB limit.', 'error');
      return;
    }
    setShowAttach(false);
    setUploadPct(10);
    try {
      const slowThreshold = lowDataMode || isSlowNetwork ? 1.8 * 1024 * 1024 : 5 * 1024 * 1024;
      const finalFile =
        lowDataMode || isSlowNetwork || file.size > slowThreshold
          ? await compressVideoForNetwork(file, { lowDataMode, isSlowNetwork })
          : file;
      const url = await uploadMedia(finalFile, 'videos');
      playSendSound();
      await insertGroupMessage({
        type: 'video',
        content: '',
        media_url: url,
        file_name: finalFile.name,
        file_size: finalFile.size,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Video upload failed', 'error');
    } finally {
      setUploadPct(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      showToast('File exceeds 50MB limit.', 'error');
      return;
    }
    setShowAttach(false);
    setUploadPct(10);
    try {
      const url = await uploadMedia(file, 'files');
      playSendSound();
      await insertGroupMessage({
        type: 'document',
        content: '',
        media_url: url,
        file_name: file.name,
        file_size: file.size,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'File upload failed', 'error');
    } finally {
      setUploadPct(null);
    }
  };

  const handleGroupWeChatVoice = async (file: File, dur: number) => {
    if (!profile) return;
    const localUrl = URL.createObjectURL(file);
    const tempId = `local_grp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const replyId = replyTo?.id || null;
    if (replyTo) setReplyTo(null);

    const optimistic: GroupMessage = {
      id: tempId,
      group_id: group.id,
      sender_id: profile.id,
      content: '',
      type: 'voice',
      media_url: localUrl,
      file_name: file.name,
      file_size: file.size,
      duration: dur,
      reply_to_id: replyId,
      reactions: {},
      deleted_for_everyone: false,
      created_at: new Date().toISOString(),
      sender: profile,
    };

    playSendSound();
    setMessages((prev) => [...prev, optimistic]);

    try {
      const safeName = (file.name || 'voice.webm').replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `groups/${group.id}/voice/${Date.now()}_${safeName}`;
      const url = await uploadWithProgress('letchat-media', path, file);
      const { data, error } = await supabase
        .from('group_messages')
        .insert({
          group_id: group.id,
          sender_id: profile.id,
          type: 'voice',
          content: '',
          media_url: url,
          file_name: file.name,
          file_size: file.size,
          duration: dur,
          reply_to_id: replyId,
        })
        .select('*, sender:profiles(*)')
        .single();

      if (error || !data) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        URL.revokeObjectURL(localUrl);
        showToast(error?.message || 'Voice note failed', 'error');
        return;
      }

      const r = data as Record<string, unknown>;
      const mapped: GroupMessage = {
        id: String(r.id || ''),
        group_id: group.id,
        sender_id: profile.id,
        content: '',
        type: 'voice',
        media_url: typeof r.media_url === 'string' ? r.media_url : url,
        file_name: typeof r.file_name === 'string' ? r.file_name : file.name,
        file_size: typeof r.file_size === 'number' ? r.file_size : file.size,
        duration: typeof r.duration === 'number' ? r.duration : dur,
        reply_to_id: typeof r.reply_to_id === 'string' ? r.reply_to_id : replyId,
        reactions: {},
        deleted_for_everyone: false,
        created_at: String(r.created_at || optimistic.created_at),
        sender: profile,
      };
      setMessages((prev) => {
        const next = prev.filter((m) => m.id !== mapped.id).map((m) => (m.id === tempId ? mapped : m));
        setCachedGroupMessages(group.id, next);
        return next;
      });
      setTimeout(() => URL.revokeObjectURL(localUrl), 1500);
      markGroupRead();
      onGroupUpdated();
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      URL.revokeObjectURL(localUrl);
      showToast(err instanceof Error ? err.message : 'Voice note failed', 'error');
    }
  };

  const toggleReaction = async (msg: GroupMessage, emoji: string) => {
    if (!profile) return;
    const current = { ...(msg.reactions || {}) };
    const list = current[emoji] || [];
    const nextList = list.includes(profile.id)
      ? list.filter((u) => u !== profile.id)
      : [...list, profile.id];
    if (nextList.length > 0) current[emoji] = nextList;
    else delete current[emoji];

    setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, reactions: current } : m)));
    setActiveMsgMenu(null);
    await supabase.from('group_messages').update({ reactions: current }).eq('id', msg.id);
  };

  const deleteMessage = async (msg: GroupMessage) => {
    setActiveMsgMenu(null);
    await supabase
      .from('group_messages')
      .update({ deleted_for_everyone: true, content: 'This message was deleted', media_url: null })
      .eq('id', msg.id);
    loadMessages();
  };

  // Admin & Member Management
  const addMemberToGroup = async (userId: string) => {
    const { error } = await supabase.from('group_members').insert({
      group_id: group.id,
      user_id: userId,
      role: 'member',
    });
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    showToast('Member added to group', 'success');
    loadGroupDetails();
  };

  const removeMemberFromGroup = async (userId: string) => {
    const { error } = await supabase
      .from('group_members')
      .delete()
      .eq('group_id', group.id)
      .eq('user_id', userId);
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    if (userId === profile?.id) {
      showToast('You left the group', 'info');
      onGroupDeleted();
      return;
    }
    showToast('Member removed', 'info');
    loadGroupDetails();
  };

  const toggleAdminRole = async (member: GroupMember) => {
    const nextRole = member.role === 'admin' ? 'member' : 'admin';
    const { error } = await supabase
      .from('group_members')
      .update({ role: nextRole })
      .eq('group_id', group.id)
      .eq('user_id', member.user_id);
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    showToast(
      nextRole === 'admin'
        ? `${member.profile?.name || 'Member'} is now an Admin`
        : 'Admin role removed',
      'success'
    );
    loadGroupDetails();
  };

  const handleDeleteGroup = async () => {
    const { error } = await supabase.from('groups').delete().eq('id', group.id);
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    showToast('Group deleted', 'info');
    onGroupDeleted();
  };

  const visibleMessages = useMemo(
    () =>
      messages
        .filter((m) => !chatPrefs.deletedForMeIds[m.id])
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()),
    [messages, chatPrefs.deletedForMeIds]
  );

  const windowedMessages = useMemo(() => {
    if (visibleMessages.length <= visibleLimit) return visibleMessages;
    return visibleMessages.slice(-visibleLimit);
  }, [visibleMessages, visibleLimit]);

  const messageById = useMemo(() => {
    const map = new Map<string, GroupMessage>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  const memberProfileMap = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const m of members) {
      if (m.profile) map.set(m.user_id, m.profile);
    }
    return map;
  }, [members]);

  const handleOpenProfile = useCallback(
    (p: Profile) => {
      openUserProfile(p, 'details');
    },
    [openUserProfile]
  );

  const handleSwipeReply = useCallback((msg: GroupMessage) => {
    setEditingMsg(null);
    setReplyTo(msg);
  }, []);

  const handleToggleMsgMenu = useCallback((msg: GroupMessage) => {
    setActiveMsgMenu((prev) => (prev?.id === msg.id ? null : msg));
  }, []);

  const handleReplyAction = useCallback((msg: GroupMessage) => {
    setEditingMsg(null);
    setReplyTo(msg);
    setActiveMsgMenu(null);
  }, []);

  const handleEditAction = useCallback((msg: GroupMessage) => {
    setReplyTo(null);
    setEditingMsg(msg);
    setText(msg.content || '');
    setActiveMsgMenu(null);
  }, []);

  const handleCopyAction = useCallback(
    async (content: string) => {
      await copyToClipboard(content);
      showToast('Copied', 'info');
      setActiveMsgMenu(null);
    },
    [showToast]
  );

  const handleSaveMediaAction = useCallback(
    async (msg: GroupMessage) => {
      if (!msg.media_url) return;
      setActiveMsgMenu(null);
      showToast('Saving...', 'info');
      try {
        await fastSaveMedia(msg.media_url, msg.file_name || 'letchat_group_media');
        showToast('Saved media file', 'success');
      } catch {
        showToast('Download started', 'info');
      }
    },
    [showToast]
  );

  const handleDeleteForMeAction = useCallback(
    (msgId: string) => {
      if (!profile?.id) return;
      const nextPrefs = markDeletedForMe(profile.id, msgId);
      setChatPrefs(nextPrefs);
      setActiveMsgMenu(null);
    },
    [profile?.id]
  );

  const toggleReactionRef = useRef(toggleReaction);
  toggleReactionRef.current = toggleReaction;
  const handleToggleReactionStable = useCallback((msg: GroupMessage, emoji: string) => {
    toggleReactionRef.current(msg, emoji);
  }, []);

  const deleteMessageRef = useRef(deleteMessage);
  deleteMessageRef.current = deleteMessage;
  const handleDeleteEveryoneStable = useCallback((msg: GroupMessage) => {
    deleteMessageRef.current(msg);
  }, []);

  const existingMemberIds = new Set(members.map((m) => m.user_id));
  const addableFriends = friends.filter(
    (f) =>
      !existingMemberIds.has(f.id) &&
      (!memberSearch.trim() ||
        f.name.toLowerCase().includes(memberSearch.toLowerCase()) ||
        f.username.toLowerCase().includes(memberSearch.toLowerCase()))
  );

  return (
    <div
      className={`w-full max-w-full h-full min-h-0 flex flex-col text-white relative overflow-hidden ${
        theme === 'light' ? 'liquid-glass-backdrop-light' : 'liquid-glass-backdrop-dark'
      }`}
    >
      {/* Header — Floating Glass Capsule with Emerald Ring */}
      <header className="letchat-glass-capsule mx-2.5 mt-2 mb-1 min-h-[50px] px-2.5 py-1.5 flex items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full hover:bg-white/10 shrink-0 transition"
            aria-label="Back to Chatroom"
          >
            <ArrowLeft size={19} />
          </button>

          <button
            type="button"
            onClick={() => setShowMembersSheet(true)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-full py-0.5 px-1 hover:bg-white/5 transition"
          >
            <div className="w-8 h-8 rounded-full letchat-avatar-emerald-ring bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden">
              {group.photo_url ? (
                <img src={group.photo_url} alt={group.name} className="w-full h-full object-cover" />
              ) : (
                <Users size={16} />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-bold text-sm truncate flex items-center gap-1">
                <span className="truncate">{group.name}</span>
                {group.is_public ? (
                  <Globe size={11} className="text-emerald-400 shrink-0" />
                ) : (
                  <Lock size={11} className="text-zinc-400 shrink-0" />
                )}
              </p>
              <p className="text-[11px] text-zinc-300/80 truncate">
                {members.length} {members.length === 1 ? 'member' : 'members'} · Tap for info
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() =>
              profile &&
              setGroupCall({ group, callType: 'voice', initiatorId: profile.id })
            }
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full hover:bg-white/10 text-white transition"
            title="Group Voice Call"
          >
            <Phone size={17} />
          </button>
          <button
            type="button"
            onClick={() =>
              profile &&
              setGroupCall({ group, callType: 'video', initiatorId: profile.id })
            }
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full hover:bg-emerald-500/15 text-emerald-400 transition"
            title="Group Video Call"
          >
            <Video size={17} />
          </button>
        </div>
      </header>

      {/* Messages Feed — windowed + memoized with swipe-to-reply */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
        {loading ? (
          <p className="text-center text-xs text-zinc-500 py-12">Loading group messages...</p>
        ) : visibleMessages.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <Users size={30} className="mx-auto text-[#7C3AED]/60" />
            <p className="text-sm font-bold text-zinc-300">Welcome to {group.name}</p>
            <p className="text-xs text-zinc-500">Say hello or start a group call!</p>
          </div>
        ) : (
          <>
            {visibleMessages.length > windowedMessages.length && (
              <div className="flex justify-center py-1">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((l) => l + 60)}
                  className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/15"
                >
                  Load earlier messages ({visibleMessages.length - windowedMessages.length})
                </button>
              </div>
            )}
            {windowedMessages.map((msg) => {
              const isMine = msg.sender_id === profile?.id;
              const senderProfile = isMine
                ? profile
                : msg.sender || memberProfileMap.get(msg.sender_id);
              const parentMsg = msg.reply_to_id
                ? messageById.get(msg.reply_to_id) || null
                : null;
              return (
                <GroupMessageRow
                  key={msg.id}
                  msg={msg}
                  isMine={isMine}
                  isAdmin={isAdmin}
                  myId={profile?.id}
                  senderProfile={senderProfile}
                  parentMsg={parentMsg}
                  isMenuOpen={activeMsgMenu?.id === msg.id}
                  onOpenProfile={handleOpenProfile}
                  onToggleMenu={handleToggleMsgMenu}
                  onSwipeReply={handleSwipeReply}
                  onToggleReaction={handleToggleReactionStable}
                  onReply={handleReplyAction}
                  onCopy={handleCopyAction}
                  onSaveMedia={handleSaveMediaAction}
                  onEdit={handleEditAction}
                  onDeleteForMe={handleDeleteForMeAction}
                  onDeleteEveryone={handleDeleteEveryoneStable}
                  onOpenVideo={setActiveVideoUrl}
                />
              );
            })}
          </>
        )}

        {typingNames.length > 0 && (
          <p className="text-xs text-[#00E5FF] font-semibold px-1">
            {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing...
          </p>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Upload Bar */}
      {uploadPct !== null && (
        <div className="px-4 py-1.5 bg-[#12121A] border-t border-white/10">
          <div className="flex justify-between text-xs text-zinc-300 mb-1">
            <span>Uploading...</span>
            <span>{uploadPct}%</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF]"
              style={{ width: `${uploadPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Editing Preview */}
      {editingMsg && (
        <div className="px-3 py-1.5 bg-[#12121A] border-t border-white/10 flex items-center justify-between text-xs">
          <span className="truncate text-emerald-300 flex items-center gap-1.5">
            <Pencil size={12} />
            <strong>Editing:</strong>
            <span className="text-zinc-300 truncate">{editingMsg.content}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setEditingMsg(null);
              setText('');
            }}
            className="p-1 text-zinc-400 hover:text-white"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Reply Preview */}
      {replyTo && !editingMsg && (
        <div className="px-3 py-1.5 bg-[#12121A] border-t border-white/10 flex items-center justify-between text-xs">
          <span className="truncate text-zinc-300">
            <strong className="text-[#00E5FF]">Replying to: </strong>
            {replyTo.content || replyTo.type}
          </span>
          <button type="button" onClick={() => setReplyTo(null)} className="p-1">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Attach Sheet */}
      {showAttach && (
        <div className="grid grid-cols-4 gap-2 p-3 bg-[#12121A] border-t border-white/10 text-xs font-semibold">
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            className="flex flex-col items-center gap-1 p-2 rounded-xl bg-white/5 hover:bg-white/10"
          >
            <ImageIcon size={18} className="text-[#00E5FF]" /> Photo
          </button>
          <button
            type="button"
            onClick={() => videoInputRef.current?.click()}
            className="flex flex-col items-center gap-1 p-2 rounded-xl bg-white/5 hover:bg-white/10"
          >
            <Film size={18} className="text-[#7C3AED]" /> Video
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-col items-center gap-1 p-2 rounded-xl bg-white/5 hover:bg-white/10"
          >
            <FileText size={18} className="text-emerald-400" /> File
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAttach(false);
              setShowStickers(true);
            }}
            className="flex flex-col items-center gap-1 p-2 rounded-xl bg-white/5 hover:bg-white/10"
          >
            <Sticker size={18} className="text-amber-400" /> Sticker
          </button>
        </div>
      )}

      {showStickers && (
        <StickerPicker
          onClose={() => setShowStickers(false)}
          onSelectSticker={(url) => {
            setShowStickers(false);
            playSendSound();
            insertGroupMessage({ type: 'sticker', content: '', media_url: url });
          }}
        />
      )}

      {/* Hidden Inputs */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handlePhotoUpload}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={handleVideoUpload}
      />
      <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileUpload} />

      {/* Composer — Floating Glass Pill + Green Glass Leaf Send */}
      <div className="px-2.5 pb-2 pt-1 shrink-0 w-full">
        <form
          onSubmit={handleSendText}
          className="letchat-input-pill px-2 py-1 min-h-[46px] max-h-[50px] flex items-center gap-1.5 w-full"
        >
          <WeChatHoldToRecordButton
            compact
            activeBg="#059669"
            activeText="#FFFFFF"
            iconColor="#34D399"
            onRecordingChange={setRecordingVoice}
            onSendVoice={handleGroupWeChatVoice}
          />

          {recordingVoice ? (
            <div className="flex-1 flex items-center justify-between gap-2 px-3 min-h-[34px] rounded-full bg-emerald-500/20 border border-emerald-400/50 text-xs">
              <span className="flex items-center gap-2 font-bold truncate">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                <span className="text-zinc-200 truncate">Recording...</span>
              </span>
              <span className="text-[10px] text-emerald-300 font-semibold shrink-0">Release to send</span>
            </div>
          ) : (
            <div className="flex-1 flex items-center gap-1 min-w-0 px-2.5 min-h-[34px] max-h-[38px] rounded-full bg-white/[0.06] border border-white/10 focus-within:border-emerald-400/70">
              <input
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  syncFieldText(`group-${group.id}`, e.target.value);
                  setTyping(e.target.value.trim().length > 0);
                }}
                placeholder={`Message ${group.name}...`}
                className="flex-1 min-w-0 bg-transparent text-[14px] liquid-glass-input outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  openKeyboard({
                    id: `group-${group.id}`,
                    label: `Message ${group.name}`,
                    placeholder: `Message ${group.name}...`,
                    text,
                    sendLabel: 'Send',
                    onChange: (val) => {
                      setText(val);
                      setTyping(val.trim().length > 0);
                    },
                    onSubmit: (finalText) => sendGroupPlainText(finalText),
                  })
                }
                className="text-zinc-400 hover:text-emerald-400 shrink-0"
                title="Open FLOW Keyboard"
                aria-label="Open FLOW Keyboard"
              >
                <Keyboard size={15} />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setShowStickers(false);
              setShowAttach((s) => !s);
            }}
            className="h-8 w-8 flex items-center justify-center rounded-full hover:bg-white/10 text-zinc-200 shrink-0 transition"
            aria-label="Attach media"
          >
            <Plus size={17} />
          </button>

          <button
            type="submit"
            disabled={!text.trim()}
            className="letchat-leaf-send h-9 w-9 flex items-center justify-center text-white shrink-0 transition active:scale-95 disabled:opacity-45"
            aria-label={editingMsg ? 'Save edit' : 'Send message'}
          >
            {editingMsg ? <Check size={15} /> : <LeafSendIcon size={16} />}
          </button>
        </form>
      </div>

      {/* Group Members & Admin Info Sheet */}
      {showMembersSheet && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowMembersSheet(false)}
        >
          <div
            className="w-full sm:max-w-md max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#12121A] border border-white/10 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#7C3AED] to-[#00E5FF] flex items-center justify-center overflow-hidden shrink-0">
                  {group.photo_url ? (
                    <img
                      src={group.photo_url}
                      alt={group.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Users size={22} />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base truncate">{group.name}</h3>
                  <p className="text-xs text-zinc-400">
                    {group.is_public ? 'Public Group' : 'Private Group'} · {members.length} members
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMembersSheet(false)}
                className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {group.description && (
                <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 text-xs text-zinc-300">
                  {group.description}
                </div>
              )}

              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Members ({members.length})
                </p>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowAddMember((v) => !v)}
                    className="px-3 py-1.5 rounded-xl bg-[#7C3AED] text-white text-xs font-bold flex items-center gap-1"
                  >
                    <UserPlus size={13} /> Add Member
                  </button>
                )}
              </div>

              {isAdmin && showAddMember && (
                <div className="p-3 rounded-2xl bg-white/[0.04] border border-[#7C3AED]/40 space-y-2">
                  <div className="flex items-center gap-2 bg-black/40 border border-white/10 rounded-xl px-2.5 min-h-[36px]">
                    <Search size={14} className="text-zinc-400" />
                    <input
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Filter contacts..."
                      className="bg-transparent text-xs text-white outline-none w-full"
                    />
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {addableFriends.length === 0 ? (
                      <p className="text-xs text-zinc-500 py-1">
                        No more accepted friends to add.
                      </p>
                    ) : (
                      addableFriends.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-xs"
                        >
                          <span className="truncate font-semibold">
                            {f.full_name || f.name} (@{f.username})
                          </span>
                          <button
                            type="button"
                            onClick={() => addMemberToGroup(f.id)}
                            className="px-2.5 py-1 rounded-lg bg-[#00E5FF] text-black font-bold shrink-0"
                          >
                            Add
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {[...members]
                  .sort((a, b) => {
                    const aPin = chatPrefs.pinnedAccountIds.indexOf(a.user_id);
                    const bPin = chatPrefs.pinnedAccountIds.indexOf(b.user_id);
                    if (aPin !== -1 && bPin !== -1) return aPin - bPin;
                    if (aPin !== -1) return -1;
                    if (bPin !== -1) return 1;
                    return 0;
                  })
                  .map((m) => {
                  const mName = m.profile ? getDisplayName(m.profile) : 'Member';
                  const isMe = m.user_id === profile?.id;
                  const isPinnedMember = chatPrefs.pinnedAccountIds.includes(m.user_id);
                  return (
                    <div
                      key={m.user_id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-white/[0.03] border border-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (m.profile?.id) {
                            setShowMembersSheet(false);
                            openUserProfile(m.profile, 'details');
                          }
                        }}
                        className="flex items-center gap-2.5 min-w-0 text-left flex-1 hover:opacity-90"
                      >
                        <ProfileAvatar
                          profile={m.profile}
                          fallbackName={mName}
                          sizeClass="w-9 h-9 text-xs"
                          roundedClass="rounded-full"
                          badgeSize={12}
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate flex items-center gap-1">
                            <span className="truncate">
                              {mName} {isMe ? '(You)' : ''}
                            </span>
                            <VerifiedNameBadge
                              isVerified={m.profile?.is_verified}
                              username={m.profile?.username}
                              size={12}
                            />
                            {isPinnedMember && (
                              <span className="text-[10px] text-[#00E5FF] shrink-0">📌</span>
                            )}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {getUsernameHandle(m.profile) || '@member'}
                            {m.role === 'admin' && (
                              <span className="ml-1.5 text-[#00E5FF] font-bold">· Admin</span>
                            )}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        {!isMe && profile?.id && (
                          <button
                            type="button"
                            onClick={() => {
                              const { prefs, pinned } = togglePinAccount(profile.id, m.user_id);
                              setChatPrefs(prefs);
                              showToast(
                                pinned ? `Pinned ${mName} to top` : `Unpinned ${mName}`,
                                'info'
                              );
                            }}
                            className={`p-1.5 rounded-lg border transition ${
                              isPinnedMember
                                ? 'bg-[#7C3AED]/25 border-[#00E5FF]/50 text-[#00E5FF]'
                                : 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'
                            }`}
                            title={isPinnedMember ? 'Unpin account' : 'Pin account to top'}
                          >
                            {isPinnedMember ? <PinOff size={12} /> : <Pin size={12} />}
                          </button>
                        )}
                        {isAdmin && !isMe && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleAdminRole(m)}
                              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-[#7C3AED]/40 text-[11px] font-bold flex items-center gap-1"
                              title={m.role === 'admin' ? 'Remove Admin' : 'Make Admin'}
                            >
                              <ShieldCheck size={12} className="text-[#00E5FF]" />
                              {m.role === 'admin' ? 'Demote' : 'Make Admin'}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeMemberFromGroup(m.user_id)}
                              className="p-1.5 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25"
                              title="Remove Member"
                            >
                              <UserMinus size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Leave / Delete Group */}
              <div className="pt-2 border-t border-white/10 space-y-2">
                {profile && (
                  <button
                    type="button"
                    onClick={() => removeMemberFromGroup(profile.id)}
                    className="w-full min-h-[42px] rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <LogOut size={14} /> Leave Group
                  </button>
                )}

                {isAdmin &&
                  (!confirmDeleteGroup ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteGroup(true)}
                      className="w-full min-h-[42px] rounded-xl border border-red-500/40 bg-red-500/10 text-red-400 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-red-500/20"
                    >
                      <Trash2 size={14} /> Delete Group
                    </button>
                  ) : (
                    <div className="p-3 rounded-2xl bg-red-500/15 border border-red-500/40 space-y-2">
                      <p className="text-xs font-bold text-red-200 flex items-center gap-1.5">
                        <AlertTriangle size={14} /> Permanently delete this group &amp; messages?
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteGroup(false)}
                          className="min-h-[36px] rounded-xl bg-white/10 text-xs font-bold"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleDeleteGroup}
                          className="min-h-[36px] rounded-xl bg-red-600 text-white text-xs font-bold"
                        >
                          Delete Group
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Video Modal */}
      {activeVideoUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4"
          onClick={() => setActiveVideoUrl(null)}
        >
          <button
            type="button"
            onClick={() => setActiveVideoUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white"
          >
            <X size={20} />
          </button>
          <video
            src={activeVideoUrl}
            controls
            autoPlay
            className="max-w-full max-h-[85vh] rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Active Group Voice / Video Call */}
      {groupCall && (
        <GroupCallOverlay
          callSession={groupCall}
          memberIds={members.map((m) => m.user_id)}
          onEnd={() => setGroupCall(null)}
        />
      )}
    </div>
  );
}

interface GroupMessageRowProps {
  msg: GroupMessage;
  isMine: boolean;
  isAdmin: boolean;
  myId?: string;
  senderProfile?: Profile | null;
  parentMsg: GroupMessage | null;
  isMenuOpen: boolean;
  onOpenProfile: (p: Profile) => void;
  onToggleMenu: (m: GroupMessage) => void;
  onSwipeReply: (m: GroupMessage) => void;
  onToggleReaction: (m: GroupMessage, emoji: string) => void;
  onReply: (m: GroupMessage) => void;
  onCopy: (text: string) => void;
  onSaveMedia: (m: GroupMessage) => void;
  onEdit: (m: GroupMessage) => void;
  onDeleteForMe: (msgId: string) => void;
  onDeleteEveryone: (m: GroupMessage) => void;
  onOpenVideo: (url: string) => void;
}

const GroupMessageRow = React.memo(function GroupMessageRow({
  msg,
  isMine,
  isAdmin,
  myId,
  senderProfile,
  parentMsg,
  isMenuOpen,
  onOpenProfile,
  onToggleMenu,
  onSwipeReply,
  onToggleReaction,
  onReply,
  onCopy,
  onSaveMedia,
  onEdit,
  onDeleteForMe,
  onDeleteEveryone,
  onOpenVideo,
}: GroupMessageRowProps) {
  const [swipeX, setSwipeX] = useState(0);
  const swipeStateRef = useRef<{
    startX: number;
    startY: number;
    tracking: boolean;
    horizontalLocked: boolean;
    triggered: boolean;
  } | null>(null);

  const senderName = senderProfile ? getDisplayName(senderProfile) : 'Member';
  const reactionEntries = Object.entries(msg.reactions || {}).filter(
    ([, users]) => Array.isArray(users) && users.length > 0
  );

  const startSwipe = (x: number, y: number) => {
    if (msg.deleted_for_everyone) return;
    swipeStateRef.current = {
      startX: x,
      startY: y,
      tracking: true,
      horizontalLocked: false,
      triggered: false,
    };
  };

  const moveSwipe = (x: number, y: number) => {
    const st = swipeStateRef.current;
    if (!st || !st.tracking) return;
    const dx = x - st.startX;
    const dy = y - st.startY;
    if (!st.horizontalLocked) {
      if (Math.abs(dy) > 14 && Math.abs(dy) >= Math.abs(dx)) {
        st.tracking = false;
        setSwipeX(0);
        return;
      }
      if (dx > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        st.horizontalLocked = true;
      } else {
        return;
      }
    }
    const clamped = Math.max(0, Math.min(72, dx));
    setSwipeX(clamped);
    if (clamped >= 44 && !st.triggered) {
      st.triggered = true;
      try {
        navigator.vibrate?.(10);
      } catch {
        // ignore
      }
    }
  };

  const endSwipe = () => {
    const st = swipeStateRef.current;
    swipeStateRef.current = null;
    if (st?.horizontalLocked && (swipeX >= 44 || st.triggered)) {
      onSwipeReply(msg);
    }
    setSwipeX(0);
  };

  return (
    <div
      className="relative overflow-hidden"
      style={{ contentVisibility: 'auto', containIntrinsicSize: '84px' }}
    >
      {swipeX > 6 && (
        <div
          className="absolute left-1 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center bg-[#7C3AED]/85 text-white shadow-md pointer-events-none"
          style={{
            opacity: Math.min(1, swipeX / 42),
            transform: `translateY(-50%) scale(${swipeX >= 44 ? 1.1 : 0.85})`,
          }}
        >
          <Reply size={14} />
        </div>
      )}

      <div
        style={{
          transform: swipeX > 0 ? `translate3d(${swipeX}px, 0, 0)` : undefined,
          transition: swipeX === 0 ? 'transform 160ms ease-out' : 'none',
        }}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) startSwipe(t.clientX, t.clientY);
        }}
        onTouchMove={(e) => {
          const t = e.touches[0];
          if (t) moveSwipe(t.clientX, t.clientY);
        }}
        onTouchEnd={endSwipe}
        onTouchCancel={endSwipe}
        onMouseDown={(e) => startSwipe(e.clientX, e.clientY)}
        onMouseMove={(e) => {
          if (swipeStateRef.current?.tracking) moveSwipe(e.clientX, e.clientY);
        }}
        onMouseUp={endSwipe}
        onMouseLeave={() => {
          if (swipeStateRef.current) endSwipe();
        }}
        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
      >
        {/* Sender Name + Avatar Above Each Message */}
        <button
          type="button"
          onClick={() => {
            if (senderProfile?.id) onOpenProfile(senderProfile);
          }}
          className={`flex items-center gap-1.5 mb-1 px-0.5 hover:opacity-90 ${
            isMine ? 'flex-row-reverse' : 'flex-row'
          }`}
        >
          <ProfileAvatar
            profile={senderProfile}
            fallbackName={senderName}
            sizeClass="w-5 h-5 text-[10px]"
            roundedClass="rounded-full"
            ringClass="letchat-avatar-emerald-ring"
            badgeSize={10}
          />
          <span className="text-[11px] font-bold text-zinc-300 flex items-center gap-1">
            <span>{isMine ? 'You' : senderName}</span>
            <VerifiedNameBadge
              isVerified={senderProfile?.is_verified}
              username={senderProfile?.username}
              size={11}
            />
          </span>
        </button>

        {/* Message Bubble */}
        {(msg.type === 'voice' || msg.type === 'audio') &&
        msg.media_url &&
        !msg.deleted_for_everyone ? (
          <div
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
              e.preventDefault();
              onToggleMenu(msg);
            }}
          >
            <VoiceNotePlayer url={msg.media_url} duration={msg.duration} isMine={isMine} />
          </div>
        ) : (
          <div
            onClick={() => onToggleMenu(msg)}
            className={`max-w-[80%] sm:max-w-[68%] px-3.5 py-2.5 text-sm cursor-pointer transition ${
              isMine ? 'letchat-bubble-mine' : 'letchat-bubble-theirs'
            }`}
          >
            {parentMsg && !msg.deleted_for_everyone && (
              <div className="mb-1.5 px-2.5 py-1 rounded-lg bg-black/30 border-l-2 border-[#00E5FF] text-xs opacity-90 truncate max-w-[220px]">
                {parentMsg.content || parentMsg.type}
              </div>
            )}

            {msg.deleted_for_everyone ? (
              <p className="text-xs italic opacity-75">This message was deleted</p>
            ) : msg.type === 'image' && msg.media_url ? (
              <img
                src={msg.media_url}
                alt="Group attachment"
                loading="lazy"
                decoding="async"
                className="rounded-xl max-h-72 object-cover"
              />
            ) : msg.type === 'video' && msg.media_url ? (
              <GroupVideoBubble url={msg.media_url} onOpen={() => onOpenVideo(msg.media_url!)} />
            ) : msg.type === 'document' && msg.media_url ? (
              <a
                href={msg.media_url}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="flex items-center gap-2 underline"
              >
                <FileText size={16} />
                <span className="truncate max-w-[180px]">{msg.file_name || 'Document'}</span>
                <Download size={14} />
                <span className="text-[11px] opacity-75">({formatBytes(msg.file_size)})</span>
              </a>
            ) : msg.type === 'sticker' && msg.media_url ? (
              <img
                src={msg.media_url}
                alt="Sticker"
                loading="lazy"
                decoding="async"
                className="w-28 h-28 object-contain"
              />
            ) : (
              <p className="whitespace-pre-wrap break-words">{msg.content}</p>
            )}
          </div>
        )}

        {/* Reaction Pills */}
        {reactionEntries.length > 0 && !msg.deleted_for_everyone && (
          <div className="flex flex-wrap gap-1 mt-1">
            {reactionEntries.map(([emoji, users]) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onToggleReaction(msg, emoji)}
                className={`px-1.5 py-0.5 rounded-full text-[11px] border ${
                  myId && users.includes(myId)
                    ? 'bg-[#7C3AED]/30 border-[#00E5FF] text-white'
                    : 'bg-white/10 border-white/15 text-zinc-200'
                }`}
              >
                {emoji} {users.length}
              </button>
            ))}
          </div>
        )}

        <span className="text-[10px] text-zinc-500 mt-0.5 px-1 tabular-nums flex items-center gap-1.5">
          <span>
            {new Date(msg.created_at).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
          {msg.is_edited && !msg.deleted_for_everyone && (
            <span className="italic text-[#00E5FF]/85">Edited</span>
          )}
        </span>

        {/* Message Action Popup */}
        {isMenuOpen && !msg.deleted_for_everyone && (
          <div className="mt-1 p-1.5 rounded-2xl bg-[#1A1A26] border border-white/15 flex flex-wrap items-center gap-1 shadow-xl z-10">
            {REACTION_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => onToggleReaction(msg, em)}
                className="p-1 text-base hover:scale-125 transition"
              >
                {em}
              </button>
            ))}
            <button
              type="button"
              onClick={() => onReply(msg)}
              className="p-1.5 rounded-lg hover:bg-white/10 text-[#00E5FF]"
              title="Reply"
            >
              <Reply size={14} />
            </button>
            {msg.content && (
              <button
                type="button"
                onClick={() => onCopy(msg.content)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-200"
                title="Copy"
              >
                <Copy size={14} />
              </button>
            )}
            {msg.media_url && (
              <button
                type="button"
                onClick={() => onSaveMedia(msg)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-200"
                title="Save media"
              >
                <Download size={14} />
              </button>
            )}
            {isMine && msg.type === 'text' && canEditMessageWithinWindow(msg.created_at) && (
              <button
                type="button"
                onClick={() => onEdit(msg)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-emerald-400"
                title="Edit (15 min)"
              >
                <Pencil size={14} />
              </button>
            )}
            {myId && (
              <button
                type="button"
                onClick={() => onDeleteForMe(msg.id)}
                className="px-2 py-1 rounded-lg hover:bg-white/10 text-[10px] font-bold text-zinc-300"
                title="Delete for Me"
              >
                Del Me
              </button>
            )}
            {(isMine || isAdmin) && (
              <button
                type="button"
                onClick={() => onDeleteEveryone(msg)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-red-400"
                title="Delete for Everyone"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

function GroupVideoBubble({ url, onOpen }: { url: string; onOpen: () => void }) {
  const [inView, setInView] = useState(false);
  const boxRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => setInView(entries.some((e) => e.isIntersecting)),
      { rootMargin: '250px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <button
      ref={boxRef}
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className="relative rounded-xl overflow-hidden bg-black block min-w-[180px] min-h-[112px]"
    >
      {inView ? (
        <video src={url} className="max-h-64 rounded-xl" preload="metadata" muted playsInline />
      ) : (
        <div className="w-48 h-32 bg-black" />
      )}
      <span className="absolute inset-0 flex items-center justify-center bg-black/30">
        <span className="w-11 h-11 rounded-full bg-white/90 text-black flex items-center justify-center">
          <Play size={20} fill="currentColor" />
        </span>
      </span>
    </button>
  );
}
