export const CHAT_MIGRATION_SQL = `-- LETCHAT SAFE ACCOUNT MERGE & CHAT HISTORY RECOVERY SQL
-- Moves all chats, messages, Chronicles/posts, and user data from
-- brucebernard635@letchat.app -> brucebernard635@gmail.com WITHOUT deleting messages.

DO $$
DECLARE
  old_uid UUID;
  new_uid UUID;
  legacy_pid UUID;
  kept_bio TEXT := '';
  kept_about TEXT := '';
  kept_status TEXT := '';
  kept_avatar TEXT := '';
  kept_dob TEXT := '';
  tbl RECORD;
  rec RECORD;
  expected_dm_id TEXT;
  has_col BOOLEAN;
BEGIN
  -- 1. Locate OLD user id (brucebernard635@letchat.app) and NEW user id (brucebernard635@gmail.com) in auth.users
  SELECT id INTO old_uid FROM auth.users WHERE LOWER(email) = 'brucebernard635@letchat.app' LIMIT 1;
  SELECT id INTO new_uid FROM auth.users WHERE LOWER(email) = 'brucebernard635@gmail.com' LIMIT 1;

  -- Fallback: if old auth row already had its email updated or a legacy profile holds the old handle
  IF old_uid IS NULL THEN
    SELECT id INTO legacy_pid
    FROM profiles
    WHERE (new_uid IS NULL OR id <> new_uid)
      AND (
        LOWER(COALESCE(email, '')) = 'brucebernard635@letchat.app'
        OR LOWER(COALESCE(username, '')) IN ('brucebernard635', 'brucebernard')
        OR LOWER(COALESCE(username, '')) LIKE 'brucebernard635_legacy_%'
        OR LOWER(COALESCE(username, '')) LIKE 'brucebernard635_old_%'
      )
    LIMIT 1;
    old_uid := legacy_pid;
  END IF;

  IF old_uid IS NOT NULL AND new_uid IS NULL THEN
    UPDATE auth.users
    SET
      email = 'brucebernard635@gmail.com',
      email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
      raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"email":"brucebernard635@gmail.com","email_verified":true,"display_name":"Bruce Bernard","full_name":"Bruce Bernard","name":"Bruce Bernard"}'::jsonb,
      updated_at = NOW()
    WHERE id = old_uid;

    UPDATE auth.identities
    SET
      identity_data = COALESCE(identity_data, '{}'::jsonb) || '{"email":"brucebernard635@gmail.com","email_verified":true}'::jsonb,
      provider_id = CASE WHEN provider = 'email' THEN 'brucebernard635@gmail.com' ELSE provider_id END,
      updated_at = NOW()
    WHERE user_id = old_uid;

    new_uid := old_uid;
  ELSIF new_uid IS NOT NULL THEN
    UPDATE auth.users
    SET
      email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
      raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"email":"brucebernard635@gmail.com","email_verified":true,"display_name":"Bruce Bernard","full_name":"Bruce Bernard","name":"Bruce Bernard"}'::jsonb,
      updated_at = NOW()
    WHERE id = new_uid;
  END IF;

  -- 2. Preserve real bio, about, status, avatar, and date_of_birth before updating profiles
  IF old_uid IS NOT NULL THEN
    SELECT
      COALESCE(NULLIF(TRIM(bio), ''), NULLIF(TRIM(about), ''), ''),
      COALESCE(NULLIF(TRIM(about), ''), NULLIF(TRIM(bio), ''), ''),
      COALESCE(NULLIF(TRIM(status_text), ''), ''),
      COALESCE(NULLIF(TRIM(avatar_url), ''), ''),
      COALESCE(NULLIF(TRIM(date_of_birth), ''), '')
    INTO kept_bio, kept_about, kept_status, kept_avatar, kept_dob
    FROM profiles
    WHERE id = old_uid
      AND LOWER(COALESCE(username, '')) NOT IN ('letchat', 'letchat_seed', 'letchat_official', 'letchat_app');
  END IF;

  IF new_uid IS NOT NULL THEN
    SELECT
      COALESCE(NULLIF(TRIM(kept_bio), ''), NULLIF(TRIM(bio), ''), NULLIF(TRIM(about), ''), ''),
      COALESCE(NULLIF(TRIM(kept_about), ''), NULLIF(TRIM(about), ''), NULLIF(TRIM(bio), ''), ''),
      COALESCE(NULLIF(TRIM(kept_status), ''), NULLIF(TRIM(status_text), ''), ''),
      COALESCE(NULLIF(TRIM(kept_avatar), ''), NULLIF(TRIM(avatar_url), ''), ''),
      COALESCE(NULLIF(TRIM(kept_dob), ''), NULLIF(TRIM(date_of_birth), ''), '')
    INTO kept_bio, kept_about, kept_status, kept_avatar, kept_dob
    FROM profiles
    WHERE id = new_uid
      AND LOWER(COALESCE(username, '')) NOT IN ('letchat', 'letchat_seed', 'letchat_official', 'letchat_app');
  END IF;

  -- 3. Move ALL relational data from old_uid -> new_uid safely (NEVER delete messages)
  IF old_uid IS NOT NULL AND new_uid IS NOT NULL AND old_uid <> new_uid THEN
    -- A) Messages: migrate sender_id, receiver_id, and optional user_id column
    IF to_regclass('public.messages') IS NOT NULL THEN
      UPDATE messages SET sender_id = new_uid WHERE sender_id = old_uid;
      UPDATE messages SET receiver_id = new_uid WHERE receiver_id = old_uid;

      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'user_id'
      ) INTO has_col;
      IF has_col THEN
        EXECUTE 'UPDATE messages SET user_id = $1 WHERE user_id = $2' USING new_uid, old_uid;
      END IF;
    END IF;

    -- B) Conversations / chats / chat_members / chat_participants
    IF to_regclass('public.chats') IS NOT NULL THEN
      BEGIN UPDATE chats SET created_by = new_uid WHERE created_by = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;

    IF to_regclass('public.chat_members') IS NOT NULL THEN
      DELETE FROM chat_members old_cm
      USING chat_members new_cm
      WHERE old_cm.user_id = old_uid
        AND new_cm.user_id = new_uid
        AND old_cm.chat_id = new_cm.chat_id;
      BEGIN UPDATE chat_members SET user_id = new_uid WHERE user_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;

    IF to_regclass('public.conversations') IS NOT NULL THEN
      BEGIN EXECUTE 'UPDATE conversations SET user_id = $1 WHERE user_id = $2' USING new_uid, old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
      BEGIN EXECUTE 'UPDATE conversations SET created_by = $1 WHERE created_by = $2' USING new_uid, old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;

    IF to_regclass('public.chat_participants') IS NOT NULL THEN
      BEGIN EXECUTE 'UPDATE chat_participants SET user_id = $1 WHERE user_id = $2' USING new_uid, old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
      BEGIN EXECUTE 'UPDATE chat_participants SET member_id = $1 WHERE member_id = $2' USING new_uid, old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;

    -- C) Chronicles / moments / posts (user_id and author_id)
    IF to_regclass('public.moments') IS NOT NULL THEN
      BEGIN UPDATE moments SET user_id = new_uid WHERE user_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'moments' AND column_name = 'author_id'
      ) INTO has_col;
      IF has_col THEN
        EXECUTE 'UPDATE moments SET author_id = $1 WHERE author_id = $2' USING new_uid, old_uid;
      END IF;
    END IF;

    IF to_regclass('public.chronicles') IS NOT NULL THEN
      BEGIN EXECUTE 'UPDATE chronicles SET user_id = $1 WHERE user_id = $2' USING new_uid, old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
      BEGIN EXECUTE 'UPDATE chronicles SET author_id = $1 WHERE author_id = $2' USING new_uid, old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;

    IF to_regclass('public.posts') IS NOT NULL THEN
      BEGIN EXECUTE 'UPDATE posts SET user_id = $1 WHERE user_id = $2' USING new_uid, old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
      BEGIN EXECUTE 'UPDATE posts SET author_id = $1 WHERE author_id = $2' USING new_uid, old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;

    -- D) Calls, groups, sounds, comments, friends, follows, likes, saves, notifications, settings
    IF to_regclass('public.comments') IS NOT NULL THEN
      BEGIN UPDATE comments SET user_id = new_uid WHERE user_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.moment_comments') IS NOT NULL THEN
      BEGIN UPDATE moment_comments SET user_id = new_uid WHERE user_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.calls') IS NOT NULL THEN
      BEGIN UPDATE calls SET caller_id = new_uid WHERE caller_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
      BEGIN UPDATE calls SET receiver_id = new_uid WHERE receiver_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.groups') IS NOT NULL THEN
      BEGIN UPDATE groups SET created_by = new_uid WHERE created_by = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.group_messages') IS NOT NULL THEN
      BEGIN UPDATE group_messages SET sender_id = new_uid WHERE sender_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.notifications') IS NOT NULL THEN
      BEGIN UPDATE notifications SET user_id = new_uid WHERE user_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.original_sounds') IS NOT NULL THEN
      BEGIN UPDATE original_sounds SET creator_id = new_uid WHERE creator_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.friends') IS NOT NULL THEN
      BEGIN UPDATE friends SET user_id = new_uid WHERE user_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
      BEGIN UPDATE friends SET friend_id = new_uid WHERE friend_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.follows') IS NOT NULL THEN
      BEGIN UPDATE follows SET follower_id = new_uid WHERE follower_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
      BEGIN UPDATE follows SET following_id = new_uid WHERE following_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.moment_likes') IS NOT NULL THEN
      BEGIN UPDATE moment_likes SET user_id = new_uid WHERE user_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.moment_saves') IS NOT NULL THEN
      BEGIN UPDATE moment_saves SET user_id = new_uid WHERE user_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.group_members') IS NOT NULL THEN
      BEGIN UPDATE group_members SET user_id = new_uid WHERE user_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
    IF to_regclass('public.user_settings') IS NOT NULL THEN
      BEGIN UPDATE user_settings SET user_id = new_uid WHERE user_id = old_uid; EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;

    -- E) Catch-all safe UPDATE across any other public table with a user_id / author_id / member_id column
    FOR tbl IN
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name IN ('user_id', 'author_id', 'member_id')
        AND table_name NOT IN ('profiles', 'messages', 'moments', 'comments', 'moment_comments', 'friends', 'follows', 'moment_likes', 'moment_saves', 'group_members', 'chat_members', 'notifications', 'user_settings')
        AND data_type = 'uuid'
    LOOP
      BEGIN
        EXECUTE format('UPDATE %I SET %I = $1 WHERE %I = $2', tbl.table_name, tbl.column_name, tbl.column_name)
        USING new_uid, old_uid;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    END LOOP;
  END IF;

  -- 4. Recompute DM messages.chat_id and ensure chats/chat_members rows exist for ALL new_uid conversations
  IF new_uid IS NOT NULL AND to_regclass('public.messages') IS NOT NULL THEN
    FOR rec IN
      SELECT DISTINCT
        CASE WHEN sender_id = new_uid THEN receiver_id ELSE sender_id END AS peer_id
      FROM messages
      WHERE (sender_id = new_uid OR receiver_id = new_uid)
        AND sender_id IS NOT NULL
        AND receiver_id IS NOT NULL
        AND COALESCE(chat_id, '') NOT LIKE 'grp_%'
    LOOP
      IF rec.peer_id IS NOT NULL AND rec.peer_id <> new_uid THEN
        expected_dm_id := 'dm_' || LEAST(new_uid::text, rec.peer_id::text) || '_' || GREATEST(new_uid::text, rec.peer_id::text);

        IF to_regclass('public.chats') IS NOT NULL THEN
          INSERT INTO chats (id, is_group, created_by)
          VALUES (expected_dm_id, false, new_uid)
          ON CONFLICT (id) DO NOTHING;
        END IF;

        IF to_regclass('public.chat_members') IS NOT NULL THEN
          INSERT INTO chat_members (chat_id, user_id)
          VALUES (expected_dm_id, new_uid), (expected_dm_id, rec.peer_id)
          ON CONFLICT (chat_id, user_id) DO NOTHING;
        END IF;

        UPDATE messages
        SET chat_id = expected_dm_id
        WHERE COALESCE(chat_id, '') NOT LIKE 'grp_%'
          AND (
            (sender_id = new_uid AND receiver_id = rec.peer_id)
            OR (sender_id = rec.peer_id AND receiver_id = new_uid)
          )
          AND COALESCE(chat_id, '') <> expected_dm_id;
      END IF;
    END LOOP;
  END IF;

  -- 5. Keep ONLY the canonical Bruce Bernard profile on new_uid (safe after moving all data)
  IF old_uid IS NOT NULL AND new_uid IS NOT NULL AND old_uid <> new_uid THEN
    DELETE FROM profiles WHERE id = old_uid;
  END IF;

  DELETE FROM profiles
  WHERE LOWER(COALESCE(username, '')) IN ('letchat', 'letchat_seed', 'letchat_official', 'letchat_app')
    AND (new_uid IS NULL OR id <> new_uid);

  IF new_uid IS NOT NULL THEN
    INSERT INTO profiles (
      id, username, display_name, full_name, name, email,
      bio, about, status_text, avatar_url, date_of_birth,
      is_verified, role
    )
    VALUES (
      new_uid,
      'brucebernard635',
      'Bruce Bernard',
      'Bruce Bernard',
      'Bruce Bernard',
      'brucebernard635@gmail.com',
      COALESCE(kept_bio, ''),
      COALESCE(kept_about, ''),
      COALESCE(NULLIF(kept_status, ''), 'On LetChat FLOW'),
      COALESCE(kept_avatar, ''),
      COALESCE(kept_dob, ''),
      true,
      'admin'
    )
    ON CONFLICT (id) DO UPDATE SET
      username = 'brucebernard635',
      display_name = 'Bruce Bernard',
      full_name = 'Bruce Bernard',
      name = 'Bruce Bernard',
      email = 'brucebernard635@gmail.com',
      bio = CASE WHEN COALESCE(NULLIF(TRIM(EXCLUDED.bio), ''), '') <> '' THEN EXCLUDED.bio ELSE profiles.bio END,
      about = CASE WHEN COALESCE(NULLIF(TRIM(EXCLUDED.about), ''), '') <> '' THEN EXCLUDED.about ELSE profiles.about END,
      status_text = CASE WHEN COALESCE(NULLIF(TRIM(EXCLUDED.status_text), ''), '') <> '' THEN EXCLUDED.status_text ELSE profiles.status_text END,
      avatar_url = CASE WHEN COALESCE(NULLIF(TRIM(EXCLUDED.avatar_url), ''), '') <> '' THEN EXCLUDED.avatar_url ELSE profiles.avatar_url END,
      date_of_birth = CASE WHEN COALESCE(NULLIF(TRIM(EXCLUDED.date_of_birth), ''), '') <> '' THEN EXCLUDED.date_of_birth ELSE profiles.date_of_birth END,
      is_verified = true,
      role = 'admin';
  END IF;
END $$;

UPDATE profiles
SET is_verified = true, role = 'admin', username = 'brucebernard635', display_name = 'Bruce Bernard', full_name = 'Bruce Bernard', name = 'Bruce Bernard', email = 'brucebernard635@gmail.com'
WHERE id IN (
  SELECT id FROM auth.users WHERE LOWER(email) = 'brucebernard635@gmail.com'
);`;

export const SETUP_SQL = `-- LETCHAT FLOW DATABASE SETUP (Project: lqgixqbciaperisapfnm)
-- Run this script in your Supabase SQL Editor

-- 1. PROFILES
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT DEFAULT '',
  full_name TEXT DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  email TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  date_of_birth TEXT DEFAULT '',
  about TEXT DEFAULT 'On LetChat FLOW',
  bio TEXT DEFAULT '',
  status_text TEXT DEFAULT 'On LetChat FLOW',
  role TEXT DEFAULT 'user',
  is_verified BOOLEAN DEFAULT false,
  is_banned BOOLEAN DEFAULT false,
  is_muted BOOLEAN DEFAULT false,
  last_seen TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS display_name TEXT DEFAULT '';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS full_name TEXT DEFAULT '';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS name TEXT DEFAULT '';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS email TEXT DEFAULT '';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS date_of_birth TEXT DEFAULT '';
ALTER TABLE profiles DROP COLUMN IF EXISTS phone;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS about TEXT DEFAULT 'On LetChat FLOW';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT '';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS status_text TEXT DEFAULT 'On LetChat FLOW';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'user';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_banned BOOLEAN DEFAULT false;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_muted BOOLEAN DEFAULT false;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_seen TIMESTAMP WITH TIME ZONE DEFAULT NOW();

CREATE OR REPLACE FUNCTION sync_flow_profile_fields() RETURNS TRIGGER AS $$
DECLARE
  resolved_name TEXT;
BEGIN
  resolved_name := COALESCE(
    NULLIF(TRIM(NEW.display_name), ''),
    NULLIF(TRIM(NEW.full_name), ''),
    NULLIF(TRIM(NEW.name), ''),
    ''
  );
  IF resolved_name <> '' THEN
    IF COALESCE(NULLIF(TRIM(NEW.display_name), ''), '') = '' THEN
      NEW.display_name := resolved_name;
    END IF;
    IF COALESCE(NULLIF(TRIM(NEW.full_name), ''), '') = '' THEN
      NEW.full_name := resolved_name;
    END IF;
    IF COALESCE(NULLIF(TRIM(NEW.name), ''), '') = '' THEN
      NEW.name := resolved_name;
    END IF;
  END IF;
  IF COALESCE(NEW.about, '') <> '' AND COALESCE(NEW.bio, '') = '' THEN
    NEW.bio := NEW.about;
  ELSIF COALESCE(NEW.bio, '') <> '' AND COALESCE(NEW.about, '') = '' THEN
    NEW.about := NEW.bio;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_flow_profile_fields ON profiles;
CREATE TRIGGER trg_sync_flow_profile_fields
  BEFORE INSERT OR UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION sync_flow_profile_fields();

-- Migrate & link legacy brucebernard635@letchat.app -> brucebernard635@gmail.com, preserve ALL chat history/bio/data, remove fake LetChat seed, and set Bruce Bernard + blue badge + admin
${CHAT_MIGRATION_SQL}

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "profiles_all" ON profiles;
CREATE POLICY "profiles_all" ON profiles FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 1B. USER SETTINGS (Persisted Preferences Across Devices & Logouts)
CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  theme TEXT DEFAULT 'glassy_dark',
  privacy JSONB DEFAULT '{}'::jsonb,
  notifications JSONB DEFAULT '{}'::jsonb,
  chats_backup JSONB DEFAULT '{}'::jsonb,
  storage JSONB DEFAULT '{}'::jsonb,
  language TEXT DEFAULT 'English',
  accessibility JSONB DEFAULT '{}'::jsonb,
  extra JSONB DEFAULT '{}'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "user_settings_owner_all" ON user_settings;
CREATE POLICY "user_settings_owner_all" ON user_settings
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 2. FRIENDS
CREATE TABLE IF NOT EXISTS friends (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  friend_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  is_muted BOOLEAN DEFAULT false,
  is_blocked BOOLEAN DEFAULT false,
  is_archived BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(user_id, friend_id)
);
ALTER TABLE friends ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "friends_all" ON friends;
CREATE POLICY "friends_all" ON friends FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 3. CHATS & DIRECT MESSAGES
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  name TEXT,
  is_group BOOLEAN DEFAULT false,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE chats ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "chats_all" ON chats;
CREATE POLICY "chats_all" ON chats FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS chat_members (
  chat_id TEXT REFERENCES chats(id) ON DELETE CASCADE,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (chat_id, user_id)
);
ALTER TABLE chat_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "chat_members_all" ON chat_members;
CREATE POLICY "chat_members_all" ON chat_members FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id TEXT DEFAULT '',
  sender_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  receiver_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  content TEXT DEFAULT '',
  text TEXT DEFAULT '',
  type TEXT DEFAULT 'text',
  media_type TEXT,
  media_url TEXT,
  image_url TEXT,
  video_url TEXT,
  sticker_url TEXT,
  voice_url TEXT,
  file_url TEXT,
  file_name TEXT,
  file_size BIGINT DEFAULT 0,
  duration INTEGER DEFAULT 0,
  reply_to_id UUID,
  forwarded BOOLEAN DEFAULT false,
  is_edited BOOLEAN DEFAULT false,
  edited_at TIMESTAMP WITH TIME ZONE,
  deleted_for_everyone BOOLEAN DEFAULT false,
  is_flagged BOOLEAN DEFAULT false,
  report_count INTEGER DEFAULT 0,
  is_read BOOLEAN DEFAULT false,
  read_by JSONB DEFAULT '[]'::jsonb,
  read_at TIMESTAMP WITH TIME ZONE,
  reactions JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE messages ADD COLUMN IF NOT EXISTS chat_id TEXT DEFAULT '';
ALTER TABLE messages ADD COLUMN IF NOT EXISTS receiver_id UUID REFERENCES profiles(id) ON DELETE CASCADE;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS content TEXT DEFAULT '';
ALTER TABLE messages ADD COLUMN IF NOT EXISTS text TEXT DEFAULT '';
ALTER TABLE messages ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'text';
ALTER TABLE messages ADD COLUMN IF NOT EXISTS media_type TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS media_url TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS video_url TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS sticker_url TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS voice_url TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS file_url TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS file_name TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS file_size BIGINT DEFAULT 0;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS duration INTEGER DEFAULT 0;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_to_id UUID;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS forwarded BOOLEAN DEFAULT false;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_edited BOOLEAN DEFAULT false;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted_for_everyone BOOLEAN DEFAULT false;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_flagged BOOLEAN DEFAULT false;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS report_count INTEGER DEFAULT 0;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT false;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS read_by JSONB DEFAULT '[]'::jsonb;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS reactions JSONB DEFAULT '{}'::jsonb;
ALTER TABLE messages ALTER COLUMN receiver_id DROP NOT NULL;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_text_len;

CREATE OR REPLACE FUNCTION sync_flow_message_fields() RETURNS TRIGGER AS $$
BEGIN
  IF COALESCE(NEW.content, '') <> '' AND COALESCE(NEW.text, '') = '' THEN
    NEW.text := NEW.content;
  ELSIF COALESCE(NEW.text, '') <> '' AND COALESCE(NEW.content, '') = '' THEN
    NEW.content := NEW.text;
  END IF;
  IF NEW.is_read = true AND NEW.read_at IS NULL THEN
    NEW.read_at := NOW();
  ELSIF NEW.read_at IS NOT NULL THEN
    NEW.is_read := true;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_flow_message_fields ON messages;
CREATE TRIGGER trg_sync_flow_message_fields
  BEFORE INSERT OR UPDATE ON messages
  FOR EACH ROW EXECUTE FUNCTION sync_flow_message_fields();

ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "messages_all" ON messages;
CREATE POLICY "messages_all" ON messages FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 4. MOMENTS (TikTok-style Real Posts + Follows + Saves + News Reactions)
CREATE TABLE IF NOT EXISTS moments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  media_url TEXT,
  caption TEXT DEFAULT '',
  text TEXT DEFAULT '',
  image_url TEXT,
  video_url TEXT,
  duration INTEGER DEFAULT 0,
  category TEXT DEFAULT 'General',
  hashtags TEXT[] DEFAULT '{}',
  music_name TEXT DEFAULT 'Original Sound',
  sound_id UUID,
  audio_url TEXT,
  visibility TEXT DEFAULT 'everyone' CHECK (visibility IN ('everyone', 'friends', 'only_me')),
  is_draft BOOLEAN DEFAULT false,
  is_pinned BOOLEAN DEFAULT false,
  views_count INTEGER DEFAULT 0,
  likes_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE moments ADD COLUMN IF NOT EXISTS media_url TEXT;
ALTER TABLE moments ADD COLUMN IF NOT EXISTS caption TEXT DEFAULT '';
ALTER TABLE moments ADD COLUMN IF NOT EXISTS text TEXT DEFAULT '';
ALTER TABLE moments ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE moments ADD COLUMN IF NOT EXISTS video_url TEXT;
ALTER TABLE moments ADD COLUMN IF NOT EXISTS duration INTEGER DEFAULT 0;
ALTER TABLE moments ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'General';
ALTER TABLE moments ADD COLUMN IF NOT EXISTS hashtags TEXT[] DEFAULT '{}';
ALTER TABLE moments ADD COLUMN IF NOT EXISTS music_name TEXT DEFAULT 'Original Sound';
ALTER TABLE moments ADD COLUMN IF NOT EXISTS sound_id UUID;
ALTER TABLE moments ADD COLUMN IF NOT EXISTS audio_url TEXT;
ALTER TABLE moments ADD COLUMN IF NOT EXISTS visibility TEXT DEFAULT 'everyone';
ALTER TABLE moments ADD COLUMN IF NOT EXISTS is_draft BOOLEAN DEFAULT false;
ALTER TABLE moments ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN DEFAULT false;
ALTER TABLE moments ADD COLUMN IF NOT EXISTS views_count INTEGER DEFAULT 0;
ALTER TABLE moments ADD COLUMN IF NOT EXISTS likes_count INTEGER DEFAULT 0;
ALTER TABLE moments DROP CONSTRAINT IF EXISTS moments_content_present;
ALTER TABLE moments ADD CONSTRAINT moments_content_present CHECK (
  COALESCE(is_draft, false) = true
  OR COALESCE(TRIM(caption), '') <> ''
  OR COALESCE(TRIM(text), '') <> ''
  OR COALESCE(TRIM(media_url), '') <> ''
  OR COALESCE(TRIM(video_url), '') <> ''
  OR COALESCE(TRIM(image_url), '') <> ''
);

CREATE OR REPLACE FUNCTION sync_flow_moment_fields() RETURNS TRIGGER AS $$
BEGIN
  IF COALESCE(NEW.caption, '') <> '' AND COALESCE(NEW.text, '') = '' THEN
    NEW.text := NEW.caption;
  ELSIF COALESCE(NEW.text, '') <> '' AND COALESCE(NEW.caption, '') = '' THEN
    NEW.caption := NEW.text;
  END IF;
  IF COALESCE(NEW.media_url, '') = '' THEN
    NEW.media_url := COALESCE(NEW.video_url, NEW.image_url);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_flow_moment_fields ON moments;
CREATE TRIGGER trg_sync_flow_moment_fields
  BEFORE INSERT OR UPDATE ON moments
  FOR EACH ROW EXECUTE FUNCTION sync_flow_moment_fields();

ALTER TABLE moments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "moments_all" ON moments;
CREATE POLICY "moments_all" ON moments FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS moment_likes (
  moment_id UUID REFERENCES moments(id) ON DELETE CASCADE,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (moment_id, user_id)
);
ALTER TABLE moment_likes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "moment_likes_all" ON moment_likes;
CREATE POLICY "moment_likes_all" ON moment_likes FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS moment_saves (
  moment_id UUID REFERENCES moments(id) ON DELETE CASCADE,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (moment_id, user_id)
);
ALTER TABLE moment_saves ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "moment_saves_all" ON moment_saves;
CREATE POLICY "moment_saves_all" ON moment_saves FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  moment_id UUID REFERENCES moments(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  sticker_url TEXT,
  voice_url TEXT,
  duration INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE comments ADD COLUMN IF NOT EXISTS content TEXT DEFAULT '';
ALTER TABLE comments ADD COLUMN IF NOT EXISTS sticker_url TEXT;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS voice_url TEXT;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS duration INTEGER DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_comments_moment_id ON comments(moment_id, created_at);
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "comments_all" ON comments;
CREATE POLICY "comments_all" ON comments FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS moment_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  moment_id UUID REFERENCES moments(id) ON DELETE CASCADE,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  text TEXT DEFAULT '',
  sticker_url TEXT,
  voice_url TEXT,
  duration INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE moment_comments ADD COLUMN IF NOT EXISTS voice_url TEXT;
ALTER TABLE moment_comments ADD COLUMN IF NOT EXISTS duration INTEGER DEFAULT 0;
ALTER TABLE moment_comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "moment_comments_all" ON moment_comments;
CREATE POLICY "moment_comments_all" ON moment_comments FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS follows (
  follower_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  following_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (follower_id, following_id)
);
ALTER TABLE follows ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "follows_all" ON follows;
CREATE POLICY "follows_all" ON follows FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS news_likes (
  news_id TEXT NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (news_id, user_id)
);
ALTER TABLE news_likes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "news_likes_all" ON news_likes;
CREATE POLICY "news_likes_all" ON news_likes FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS news_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  news_id TEXT NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  text TEXT NOT NULL DEFAULT '',
  voice_url TEXT,
  duration INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE news_comments ADD COLUMN IF NOT EXISTS voice_url TEXT;
ALTER TABLE news_comments ADD COLUMN IF NOT EXISTS duration INTEGER DEFAULT 0;
ALTER TABLE news_comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "news_comments_all" ON news_comments;
CREATE POLICY "news_comments_all" ON news_comments FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 5. CHATROOM GROUPS (groups, group_members, group_messages)
CREATE TABLE IF NOT EXISTS groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  photo_url TEXT DEFAULT '',
  is_public BOOLEAN DEFAULT false,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE groups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "groups_all" ON groups;
CREATE POLICY "groups_all" ON groups FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS group_members (
  group_id UUID REFERENCES groups(id) ON DELETE CASCADE,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  last_read_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id)
);
ALTER TABLE group_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "group_members_all" ON group_members;
CREATE POLICY "group_members_all" ON group_members FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS group_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID REFERENCES groups(id) ON DELETE CASCADE NOT NULL,
  sender_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  content TEXT DEFAULT '',
  type TEXT DEFAULT 'text',
  media_url TEXT,
  file_name TEXT,
  file_size BIGINT DEFAULT 0,
  duration INTEGER DEFAULT 0,
  reply_to_id UUID,
  reactions JSONB DEFAULT '{}'::jsonb,
  is_edited BOOLEAN DEFAULT false,
  edited_at TIMESTAMP WITH TIME ZONE,
  deleted_for_everyone BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS is_edited BOOLEAN DEFAULT false;
ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE group_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "group_messages_all" ON group_messages;
CREATE POLICY "group_messages_all" ON group_messages FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 6. CALLS (Real WebRTC Signaling & History)
CREATE TABLE IF NOT EXISTS calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  receiver_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  type TEXT DEFAULT 'voice' CHECK (type IN ('voice', 'video')),
  status TEXT DEFAULT 'ringing',
  offer JSONB,
  answer JSONB,
  started_at TIMESTAMP WITH TIME ZONE,
  ended_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE calls ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "calls_all" ON calls;
CREATE POLICY "calls_all" ON calls FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 7. REPORTS, ADMIN LOGS & STICKERS
CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  reported_user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  content_type TEXT,
  content_id TEXT,
  content_text TEXT,
  reason TEXT,
  status TEXT DEFAULT 'pending',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "reports_all" ON reports;
CREATE POLICY "reports_all" ON reports FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS admin_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  action TEXT,
  target_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  reason TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE admin_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin_logs_all" ON admin_logs;
CREATE POLICY "admin_logs_all" ON admin_logs FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS stickers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  pack_name TEXT DEFAULT 'Custom',
  is_public BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE stickers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "stickers_all" ON stickers;
CREATE POLICY "stickers_all" ON stickers FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS sticker_favourites (
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  sticker_id UUID REFERENCES stickers(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (user_id, sticker_id)
);
ALTER TABLE sticker_favourites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sticker_fav_all" ON sticker_favourites;
CREATE POLICY "sticker_fav_all" ON sticker_favourites FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 8. STORAGE BUCKETS
INSERT INTO storage.buckets (id, name, public)
VALUES ('letchat-media', 'letchat-media', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-media', 'chat-media', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "public_media_read" ON storage.objects;
CREATE POLICY "public_media_read" ON storage.objects FOR SELECT TO authenticated, anon USING (bucket_id IN ('letchat-media', 'chat-media'));

DROP POLICY IF EXISTS "auth_media_insert" ON storage.objects;
CREATE POLICY "auth_media_insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id IN ('letchat-media', 'chat-media'));

DROP POLICY IF EXISTS "auth_media_update" ON storage.objects;
CREATE POLICY "auth_media_update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id IN ('letchat-media', 'chat-media'));

-- 8B. ORIGINAL SOUNDS, AUTOMATED TRIGGER & NOTIFICATIONS
DO $$ BEGIN CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions; EXCEPTION WHEN OTHERS THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS original_sounds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT,
  creator_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  moment_id UUID,
  audio_url TEXT NOT NULL,
  cover_url TEXT,
  use_count INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_original_sounds_moment_id
  ON original_sounds(moment_id)
  WHERE moment_id IS NOT NULL;
ALTER TABLE original_sounds ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "original_sounds_all" ON original_sounds;
CREATE POLICY "original_sounds_all" ON original_sounds FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION increment_sound_use(sound_id UUID)
RETURNS VOID AS $$
BEGIN
  UPDATE original_sounds
  SET use_count = COALESCE(use_count, 0) + 1
  WHERE id = sound_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION trigger_extract_audio_on_moment_insert()
RETURNS TRIGGER AS $$
DECLARE
  clean_handle TEXT := 'creator';
  creator_avatar TEXT := NULL;
  resolved_title TEXT;
  derived_audio_url TEXT;
BEGIN
  IF COALESCE(TRIM(NEW.video_url), '') = '' THEN
    RETURN NEW;
  END IF;

  -- 1. Invoke the 'extract-audio' Supabase Edge Function via pg_net if enabled
  BEGIN
    PERFORM net.http_post(
      url := 'https://lqgixqbciaperisapfnm.supabase.co/functions/v1/extract-audio',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object(
        'type', 'INSERT',
        'table', 'moments',
        'momentId', NEW.id,
        'videoUrl', NEW.video_url,
        'userId', NEW.user_id,
        'musicName', NEW.music_name,
        'record', to_jsonb(NEW)
      )
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- 2. Automatically register the new track in original_sounds for discovery
  IF NEW.sound_id IS NULL THEN
    SELECT
      COALESCE(NULLIF(TRIM(username), ''), 'creator'),
      NULLIF(TRIM(avatar_url), '')
    INTO clean_handle, creator_avatar
    FROM profiles
    WHERE id = NEW.user_id;

    resolved_title := COALESCE(
      NULLIF(TRIM(NEW.music_name), ''),
      'Original Sound - @' || REPLACE(COALESCE(clean_handle, 'creator'), '@', '')
    );

    IF COALESCE(TRIM(NEW.audio_url), '') <> '' THEN
      derived_audio_url := TRIM(NEW.audio_url);
    ELSIF POSITION('/upload/' IN NEW.video_url) > 0 THEN
      derived_audio_url := REGEXP_REPLACE(
        REPLACE(NEW.video_url, '/upload/', '/upload/vc_auto,ac_aac/'),
        '\\.(mp4|mov|webm)(\\?.*)?$',
        '.mp3\\2',
        'i'
      );
    ELSE
      derived_audio_url := TRIM(NEW.video_url);
    END IF;

    INSERT INTO original_sounds (title, creator_id, moment_id, audio_url, cover_url, use_count)
    VALUES (resolved_title, NEW.user_id, NEW.id, derived_audio_url, creator_avatar, 0)
    ON CONFLICT (moment_id) WHERE moment_id IS NOT NULL DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_moments_auto_extract_audio ON moments;
CREATE TRIGGER trg_moments_auto_extract_audio
  AFTER INSERT ON moments
  FOR EACH ROW EXECUTE FUNCTION trigger_extract_audio_on_moment_insert();

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  type TEXT NOT NULL,
  title TEXT DEFAULT '',
  message TEXT DEFAULT '',
  data JSONB DEFAULT '{}'::jsonb,
  is_read BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "notifications_all" ON notifications;
CREATE POLICY "notifications_all" ON notifications FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 9. ENABLE REALTIME
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE messages; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE friends; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE moments; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE comments; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE moment_comments; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE moment_likes; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE follows; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE groups; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE group_members; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE group_messages; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE calls; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE profiles; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE original_sounds; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE notifications; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
`;
