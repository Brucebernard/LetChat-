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

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = (await req.json()) as {
      videoUrl?: unknown;
      momentId?: unknown;
      isMuted?: unknown;
    };

    if (body?.isMuted === true) {
      return new Response(
        JSON.stringify({ audioUrl: null, momentId: body.momentId ?? null }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!isValidHttpUrl(body?.videoUrl)) {
      return new Response(
        JSON.stringify({ error: "Invalid videoUrl" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const rawUrl = body.videoUrl.trim();
    // Use Cloudinary transform when videoUrl is hosted on Cloudinary; otherwise return playable media URL
    const audioUrl = rawUrl.includes("/upload/")
      ? rawUrl
          .replace("/upload/", "/upload/vc_auto,ac_aac/")
          .replace(/\.(mp4|mov|webm)(\?.*)?$/i, ".mp3$2")
      : rawUrl;

    return new Response(
      JSON.stringify({ audioUrl, momentId: body.momentId ?? null }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch {
    return new Response(
      JSON.stringify({ error: "Invalid request payload" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
