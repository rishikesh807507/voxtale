/**
 * VoxTale Free Serverless AI Worker (Cloudflare Workers AI).
 *
 * Zero downloads for every user. Runs strictly on Cloudflare's free tier
 * (10,000 Neurons/day, resets 00:00 UTC):
 *   - POST /rewrite  -> @cf/qwen/qwen3-30b-a3b-fp8 (fallback: @cf/meta/llama-3.2-3b-instruct)
 *   - POST /analyze  -> @cf/meta/llama-3.2-3b-instruct (structured JSON intent/emotion/speaker)
 *   - POST /tts      -> @cf/myshell-ai/melotts (18.63 neurons/audio min — ~9 hrs/day FREE)
 *   - GET  /health   -> live status
 */

const ALLOWED_ORIGINS = new Set([
  "https://voxtale.pages.dev",
  "https://rishikesh807507.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:8000",
]);

const REWRITE_MODEL_PRIMARY = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
const REWRITE_MODEL_FALLBACK = "@cf/zai-org/glm-4.7-flash";
const ANALYZE_MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
const TTS_MODEL = "@cf/deepgram/aura-1";
const AURA_THEME_SPEAKERS = {
  original: "asteria",
  cinematic: "orion",
  horror: "zeus",
  fantasy: "arcas",
  educational: "orpheus",
  calm: "luna",
  documentary: "angus",
  conversational: "athena",
  dramatic_dialogue: "orion",
};

const MAX_REWRITE_CHARS = 6500;
const MAX_ANALYZE_CHARS = 1800;
const MAX_TTS_CHARS = 900;

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const allowed =
    ALLOWED_ORIGINS.has(origin) || origin.endsWith(".voxtale.pages.dev")
      ? origin
      : "https://voxtale.pages.dev";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

function json(data, status, request) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(request),
    },
  });
}

function cleanLlmText(raw) {
  let out = String(raw || "")
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/[#*_`]+/g, "")
    .trim();
  const lines = out.split(/\r?\n/);
  if (
    lines.length > 1 &&
    /^(?:sure|okay|ok|certainly|here(?:'s| is| are)|below is|the following)[^.\n]{0,110}:$/i.test(
      lines[0].trim()
    )
  ) {
    out = lines.slice(1).join("\n").trim();
  }
  if (out.length > 20 && ['"', "“"].includes(out[0]) && ['"', "”"].includes(out[out.length - 1])) {
    out = out.slice(1, -1).trim();
  }
  return out;
}

function extractAiText(res) {
  if (!res) return "";
  if (typeof res === "string") return res;
  if (typeof res.response === "string") return res.response;
  if (res.choices?.[0]?.message?.content) return res.choices[0].message.content;
  return "";
}

function base64ToBytes(b64) {
  const clean = b64.includes(",") ? b64.split(",")[1] : b64;
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    try {
      if (url.pathname === "/health" && request.method === "GET") {
        return json(
          {
            status: "ok",
            service: "VoxTale Workers AI",
            models: {
              rewrite: REWRITE_MODEL_PRIMARY,
              analyze: ANALYZE_MODEL,
              tts: TTS_MODEL,
            },
          },
          200,
          request
        );
      }

      if (url.pathname === "/rewrite" && request.method === "POST") {
        const body = await request.json();
        const text = String(body.text || "").slice(0, MAX_REWRITE_CHARS).trim();
        const chapterTitle = String(body.chapter_title || "Chapter").slice(0, 120);
        const contentFormat = String(body.content_format || "summary").toLowerCase();
        const detailLevel = String(body.detail_level || "balanced").toLowerCase();
        const language = String(body.language || "English").slice(0, 40);

        if (!text) return json({ error: "Missing text" }, 400, request);
        if (contentFormat === "complete") {
          return json({ text, engine: "original_preserved" }, 200, request);
        }

        const detailMap = {
          very_short: "Keep it very brief (about 25-35% of original length).",
          short: "Keep it short and crisp (about 45-55% of original length).",
          balanced: "Use a balanced, clear length suited for natural audio listening.",
          detailed: "Preserve rich explanations, examples, and nuance.",
          very_detailed: "Be thorough while still improving clarity for listening.",
        };

        const formatGuide = {
          concise: `Rewrite concisely in ${language}, removing repetition while keeping every key argument. ${detailMap[detailLevel] || ""}`,
          summary: `Write a genuinely SHORT spoken summary in ${language}: strictly 3 to 5 crisp sentences covering ONLY main ideas and conclusions. Much shorter than the original. ${detailMap[detailLevel] || ""}`,
          simplified: `Rewrite into super simple, beginner-friendly spoken ${language}. Replace jargon with everyday words and add brief analogies where helpful. Keep factual accuracy. ${detailMap[detailLevel] || ""}`,
          study: `Transform into a spoken Study Edition in ${language}: explain key concepts and definitions clearly in flowing prose, ending with a short Section Recap. ${detailMap[detailLevel] || ""}`,
          revision: `Transform into a rapid spoken Revision Edition in ${language}: highlight only essential facts, definitions, formulas, and quick takeaways. ${detailMap[detailLevel] || ""}`,
        };

        const instruction = formatGuide[contentFormat] || formatGuide.summary;
        const messages = [
          {
            role: "system",
            content:
              "You are VoxTale, an AI audiobook editor. Output ONLY the final clean spoken narration prose. Never use markdown symbols, bullet glyphs, or introductory phrases like 'Here is...'.",
          },
          {
            role: "user",
            content: `${instruction}\n\nChapter: ${chapterTitle}\n\nSource text:\n${text}`,
          },
        ];

        let usedModel = REWRITE_MODEL_PRIMARY;
        let out = "";
        try {
          const res = await env.AI.run(REWRITE_MODEL_PRIMARY, {
            messages,
            temperature: 0.3,
            max_tokens: 850,
          });
          out = cleanLlmText(extractAiText(res));
        } catch (err) {
          console.log(JSON.stringify({ event: "rewrite_fallback", err: String(err) }));
          usedModel = REWRITE_MODEL_FALLBACK;
          const res = await env.AI.run(REWRITE_MODEL_FALLBACK, {
            messages,
            temperature: 0.3,
            max_tokens: 750,
          });
          out = cleanLlmText(extractAiText(res));
        }

        if (!out) {
          return json({ error: "Empty AI rewrite output" }, 502, request);
        }
        return json({ text: out, engine: `cf-ai:${usedModel}` }, 200, request);
      }

      if (url.pathname === "/analyze" && request.method === "POST") {
        const body = await request.json();
        const text = String(body.text || "").slice(0, MAX_ANALYZE_CHARS).trim();
        const prevContext = String(body.prev_context || "").slice(0, 300);
        const atmosphere = String(body.atmosphere || "cinematic").slice(0, 40);
        if (!text) return json({ error: "Missing text" }, 400, request);

        const res = await env.AI.run(ANALYZE_MODEL, {
          messages: [
            {
              role: "system",
              content:
                "You are VoxTale's narration director. Analyze the author's intent, subtext, speaker, and emotion. Respond with ONLY valid JSON with keys: speaker ('narrator' or character name), emotion (neutral|happy|sad|anger|scared|excited|surprised|sarcastic), intensity (number 0.3-1.0), delivery (whispered|dramatic|confrontational|suspenseful|informative|calm|conversational|energetic), speed (slow|normal|fast), emphasis (array of 0-3 short phrases from text, max 4 words each), pause_before (number 0.1-0.9), context_note (1 short sentence explaining the author's intent and emotional tone).",
            },
            {
              role: "user",
              content: `Atmosphere: ${atmosphere}\nPrevious context: ${prevContext || "Opening passage"}\nPassage:\n${text}`,
            },
          ],
          temperature: 0.15,
          max_tokens: 240,
        });

        const raw = cleanLlmText(extractAiText(res));
        let parsed = null;
        try {
          const match = raw.match(/\{[\s\S]*\}/);
          parsed = JSON.parse(match ? match[0] : raw);
        } catch {
          parsed = null;
        }
        if (!parsed || typeof parsed.emotion !== "string") {
          return json({ error: "Model did not return valid JSON", raw }, 502, request);
        }

        const allowedEmotions = new Set([
          "neutral", "happy", "sad", "anger", "scared", "excited", "surprised", "sarcastic",
        ]);
        const emo = allowedEmotions.has(String(parsed.emotion).toLowerCase())
          ? String(parsed.emotion).toLowerCase()
          : "neutral";
        const intensity = Math.max(
          emo === "neutral" ? 0.25 : 0.48,
          Math.min(1.0, Number(parsed.intensity) || 0.65)
        );
        const emphasis = Array.isArray(parsed.emphasis)
          ? parsed.emphasis
              .map((e) => String(e || "").trim())
              .filter((e) => e && e.split(/\s+/).length <= 4 && text.toLowerCase().includes(e.toLowerCase()))
              .slice(0, 3)
          : [];

        return json(
          {
            speaker: String(parsed.speaker || "narrator").slice(0, 60),
            emotion: emo,
            intensity: Number(intensity.toFixed(2)),
            delivery: String(parsed.delivery || "conversational"),
            speed: String(parsed.speed || "normal"),
            emphasis,
            pause_before: Math.max(0.1, Math.min(0.9, Number(parsed.pause_before) || 0.2)),
            context_note: String(parsed.context_note || "").slice(0, 180),
            engine: `cf-ai:${ANALYZE_MODEL}`,
          },
          200,
          request
        );
      }

      if (url.pathname === "/tts" && request.method === "POST") {
        const body = await request.json();
        const text = String(body.text || "").slice(0, MAX_TTS_CHARS).trim();
        const atmosphere = String(body.atmosphere || "original").toLowerCase();
        const speaker = AURA_THEME_SPEAKERS[atmosphere] || "asteria";
        if (!text) return json({ error: "Missing text" }, 400, request);

        const res = await env.AI.run(TTS_MODEL, { text, speaker, encoding: "mp3" });
        if (res instanceof ReadableStream || res instanceof ArrayBuffer || res instanceof Uint8Array) {
          return new Response(res, {
            status: 200,
            headers: {
              "Content-Type": "audio/mpeg",
              "X-VoxTale-Engine": `cf-ai:${TTS_MODEL}:${speaker}`,
              ...corsHeaders(request),
            },
          });
        }
        const audioB64 = typeof res === "string" ? res : res?.audio;
        if (!audioB64) return json({ error: "No audio returned by Aura TTS" }, 502, request);
        const bytes = base64ToBytes(audioB64);
        return new Response(bytes, {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "X-VoxTale-Engine": `cf-ai:${TTS_MODEL}:${speaker}`,
            ...corsHeaders(request),
          },
        });
      }

      return json({ error: "Not found" }, 404, request);
    } catch (err) {
      const msg = String(err || "Worker error");
      console.log(JSON.stringify({ event: "worker_error", path: url.pathname, error: msg }));
      const isQuota = /429|quota|limit|capacity/i.test(msg);
      return json(
        { error: isQuota ? "Daily free AI quota reached — falling back to on-device mode." : msg },
        isQuota ? 429 : 500,
        request
      );
    }
  },
};
