import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function isValidHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function extractAudioFromVideoUrl(rawUrl: string): string {
  return rawUrl.includes("/upload/")
    ? rawUrl
        .replace("/upload/", "/upload/vc_auto,ac_aac/")
        .replace(/\.(mp4|mov|webm)(\?.*)?$/i, ".mp3$2")
    : rawUrl;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = (await req.json()) as {
      type?: unknown;
      videoUrl?: unknown;
      momentId?: unknown;
      userId?: unknown;
      musicName?: unknown;
      isMuted?: unknown;
      record?: {
        id?: string;
        user_id?: string;
        video_url?: string | null;
        audio_url?: string | null;
        sound_id?: string | null;
        music_name?: string | null;
      };
    };

    const record = body?.record;
    const momentId = (body?.momentId ?? record?.id ?? null) as string | null;
    const rawVideoUrl = (body?.videoUrl ?? record?.video_url ?? "") as unknown;
    const userId = (body?.userId ?? record?.user_id ?? null) as string | null;
    const musicName = (body?.musicName ?? record?.music_name ?? null) as string | null;

    if (body?.isMuted === true) {
      return new Response(
        JSON.stringify({ audioUrl: null, momentId }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!isValidHttpUrl(rawVideoUrl)) {
      return new Response(
        JSON.stringify({ audioUrl: null, momentId, skipped: "no_video_url" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const audioUrl =
      typeof record?.audio_url === "string" && record.audio_url.trim()
        ? record.audio_url.trim()
        : extractAudioFromVideoUrl(rawVideoUrl.trim());

    // When triggered automatically on moment insert and service credentials are configured,
    // ensure the track is registered in original_sounds for discovery.
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    let registeredSoundId: string | null = record?.sound_id ?? null;

    if (supabaseUrl && serviceKey && momentId && userId && !record?.sound_id) {
      const headers = {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      };

      const existingRes = await fetch(
        `${supabaseUrl}/rest/v1/original_sounds?moment_id=eq.${encodeURIComponent(momentId)}&select=id&limit=1`,
        { headers }
      ).catch(() => null);

      const existingRows =
        existingRes && existingRes.ok
          ? ((await existingRes.json()) as Array<{ id: string }>)
          : [];

      if (existingRows.length > 0) {
        registeredSoundId = existingRows[0].id;
      } else {
        const profRes = await fetch(
          `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=username,avatar_url&limit=1`,
          { headers }
        ).catch(() => null);
        const profRows =
          profRes && profRes.ok
            ? ((await profRes.json()) as Array<{ username?: string; avatar_url?: string }>)
            : [];
        const cleanHandle = (profRows[0]?.username || "creator").replace(/^@+/, "").trim() || "creator";
        const coverUrl = profRows[0]?.avatar_url || null;
        const resolvedTitle =
          (typeof musicName === "string" && musicName.trim()) ||
          `Original Sound - @${cleanHandle}`;

        const insertRes = await fetch(`${supabaseUrl}/rest/v1/original_sounds`, {
          method: "POST",
          headers: { ...headers, Prefer: "return=representation,resolution=ignore-duplicates" },
          body: JSON.stringify({
            title: resolvedTitle,
            creator_id: userId,
            moment_id: momentId,
            audio_url: audioUrl,
            cover_url: coverUrl,
            use_count: 0,
          }),
        }).catch(() => null);

        if (insertRes && insertRes.ok) {
          const inserted = (await insertRes.json()) as Array<{ id?: string }>;
          registeredSoundId = inserted[0]?.id ?? null;
        }
      }
    }

    return new Response(
      JSON.stringify({ audioUrl, momentId, soundId: registeredSoundId }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch {
    return new Response(
      JSON.stringify({ error: "Invalid request payload" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
