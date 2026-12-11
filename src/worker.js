// Máy chủ cho trang "Phân bổ thời gian thủ thuật mắt" trên Cloudflare.
// - /api/*  : lưu dữ liệu chung (D1), đồng bộ giữa các máy, đọc ảnh bằng Claude (API key của khoa).
// - còn lại : trang tĩnh trong thư mục public/.
// Bí mật (đặt bằng `wrangler secret put` hoặc Settings > Variables and Secrets), tất cả tuỳ chọn:
//   ANTHROPIC_API_KEY, GEMINI_API_KEY (dự phòng)
//   Mã PIN theo vai trò: PIN_QUAN_TRI (sửa tất cả, gồm Cài đặt), PIN_QUET (điều dưỡng quét: lịch ca, phòng khám),
//   PIN_BAC_SI (bác sĩ: giờ bận), PIN_TRUONG (điều dưỡng trưởng: chấm công). APP_PIN cũ = PIN_QUAN_TRI.
//   Mọi vai trò đều xem được hết; chỉ được lưu phần của mình. Không đặt PIN nào thì ai cũng sửa được.
import Anthropic from "@anthropic-ai/sdk";

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
const okPath = (p) => typeof p === "string" && p.length > 0 && p.length < 300 && /^[A-Za-z0-9_\-./]+$/.test(p) && !p.includes("..") && !p.startsWith("/") && p.includes("/");
const parentOf = (p) => p.slice(0, p.lastIndexOf("/"));
const MAX_DOC = 256 * 1024;
const MAX_IMG = 6 * 1024 * 1024; // base64, mỗi ảnh
const IMG_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

// Mốc thời gian tăng dần trong một isolate (ms * 1000 + bộ đếm) để không trùng.
let lastT = 0;
const stamp = () => { const t = Date.now() * 1000; lastT = t > lastT ? t : lastT + 1; return lastT; };

const PIN_ROLES = [["PIN_QUAN_TRI", "admin"], ["APP_PIN", "admin"], ["PIN_QUET", "quet"], ["PIN_BAC_SI", "bacsi"], ["PIN_TRUONG", "truong"]];
// Phần dữ liệu mỗi vai trò được lưu (tiền tố đường dẫn). admin: tất cả.
const CAN_WRITE = { quet: ["day/", "room/"], bacsi: ["av/"], truong: ["att/"] };
function roleOf(req, env) {
  const set = PIN_ROLES.filter(([k]) => env[k]);
  if (!set.length) return "admin";
  const pin = req.headers.get("x-pin") || "";
  for (const [k, role] of set) if (samePin(pin, env[k])) return role;
  return null;
}
const mayWrite = (role, p) => role === "admin" || (CAN_WRITE[role] || []).some((pre) => p.startsWith(pre));

function samePin(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    const route = url.pathname.slice(5);

    const role = roleOf(req, env);
    if (!role) return json({ error: "pin" }, 401);

    try {
      if (route === "ping" && req.method === "GET")
        return json({ ok: true, ai: !!(env.ANTHROPIC_API_KEY || env.GEMINI_API_KEY), pin: PIN_ROLES.some(([k]) => env[k]), role });

      if (route === "doc" && req.method === "GET") {
        const p = url.searchParams.get("p");
        if (!okPath(p)) return json({ error: "path" }, 400);
        const row = await env.DB.prepare("SELECT d FROM docs WHERE p = ?").bind(p).first();
        return json({ d: row && row.d != null ? JSON.parse(row.d) : null });
      }

      if (route === "col" && req.method === "GET") {
        const p = url.searchParams.get("p");
        if (!okPath(p)) return json({ error: "path" }, 400);
        const { results } = await env.DB.prepare("SELECT p, d FROM docs WHERE par = ? AND d IS NOT NULL").bind(p).all();
        const items = {};
        for (const r of results) items[r.p.slice(p.length + 1)] = JSON.parse(r.d);
        return json({ items });
      }

      if (route === "changes" && req.method === "GET") {
        const since = Number(url.searchParams.get("since"));
        if (!Number.isFinite(since) || since < 0) {
          const row = await env.DB.prepare("SELECT MAX(t) AS t FROM docs").first();
          return json({ t: row?.t || 0, items: [] });
        }
        const { results } = await env.DB.prepare("SELECT p, d, t FROM docs WHERE t > ? ORDER BY t LIMIT 1000").bind(since).all();
        let t = since;
        const items = results.map((r) => { if (r.t > t) t = r.t; return { p: r.p, d: r.d != null ? JSON.parse(r.d) : null }; });
        return json({ t, items });
      }

      if (route === "doc" && req.method === "PUT") {
        const text = await req.text();
        if (text.length > MAX_DOC) return json({ error: "too_big" }, 413);
        const body = JSON.parse(text);
        if (!okPath(body.p)) return json({ error: "path" }, 400);
        if (!mayWrite(role, body.p)) return json({ error: "role" }, 403);
        const d = body.d == null ? null : JSON.stringify(body.d);
        const t = stamp();
        await env.DB.prepare(
          "INSERT INTO docs (p, par, d, t) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(p) DO UPDATE SET d = ?3, t = ?4"
        ).bind(body.p, parentOf(body.p), d, t).run();
        return json({ ok: true, t });
      }

      if (route === "ai" && req.method === "POST") return await readImage(req, env);

      return json({ error: "not_found" }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: "server" }, 500);
    }
  },
};

const SYSTEM = "Bạn đọc ảnh giấy tờ của khoa Mắt và chỉ trả lời bằng đúng một đối tượng JSON theo mẫu được yêu cầu, không thêm chữ nào khác.";

async function readImage(req, env) {
  if (!env.ANTHROPIC_API_KEY && !env.GEMINI_API_KEY) return json({ error: "no_key" }, 503);
  const body = await req.json();
  const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 20000) : "";
  const images = Array.isArray(body.images) ? body.images.slice(0, 2) : [];
  if (!prompt || !images.length) return json({ error: "bad_request" }, 400);
  for (const im of images)
    if (!IMG_TYPES.has(im?.media_type) || typeof im?.data !== "string" || im.data.length > MAX_IMG) return json({ error: "image" }, 400);

  // Thứ tự: Claude → Gemini. Bên nào không có key, hết hạn mức hoặc lỗi máy chủ thì chuyển bên kế tiếp.
  const order = [
    [env.ANTHROPIC_API_KEY, askClaude],
    [env.GEMINI_API_KEY, askGemini],
  ];
  let res = null;
  for (const [key, ask] of order) {
    if (!key) continue;
    try { res = await ask(env, prompt, images); } catch (e) { console.error(e); res = json({ error: "ai" }, 502); }
    if (![429, 502, 503].includes(res.status)) return res;
  }
  return res;
}

async function askClaude(env, prompt, images) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  try {
    const r = await client.beta.messages.create({
      model: env.AI_MODEL || "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: SYSTEM,
      messages: [{
        role: "user",
        content: [
          ...images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.media_type, data: im.data } })),
          { type: "text", text: prompt },
        ],
      }],
    });
    if (r.stop_reason === "refusal") return json({ error: "refused" }, 422);
    const text = r.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    return json({ text, via: "claude" });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "rate_limited" }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "no_key" }, 503);
    if (e instanceof Anthropic.BadRequestError) return json({ error: "image" }, 400);
    if (e instanceof Anthropic.APIError) { console.error(e.status, e.message); return json({ error: "ai" }, 502); }
    throw e;
  }
}

// Gemini (Google) qua REST generateContent. Model đặt ở biến GEMINI_MODEL trong wrangler.jsonc.
async function askGemini(env, prompt, images) {
  const model = env.GEMINI_MODEL || "gemini-3.8-flash";
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [...images.map((im) => ({ inline_data: { mime_type: im.media_type, data: im.data } })), { text: prompt }] }],
      generationConfig: { responseMimeType: "application/json" },
    }),
  });
  if (r.status === 429) return json({ error: "rate_limited" }, 429);
  if (r.status === 400) {
    const t = await r.text();
    console.error("gemini 400", t.slice(0, 500));
    return /API_KEY_INVALID|API key not valid/.test(t) ? json({ error: "no_key" }, 503) : json({ error: "image" }, 400);
  }
  if (r.status === 401 || r.status === 403) return json({ error: "no_key" }, 503);
  if (!r.ok) { console.error("gemini", r.status, (await r.text()).slice(0, 500)); return json({ error: "ai" }, 502); }
  const data = await r.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || "").join("");
  if (!text) return json({ error: "refused" }, 422);
  return json({ text, via: "gemini" });
}

