// Telegram relay for the node box's monitor and canary scripts
// (infra/txc-stack/scripts). The bot token stays in this server's
// environment; the scripts POST here with a shared secret instead of holding
// a copy of the token.

import { timingSafeEqual } from "node:crypto";
import { boundedJson } from "@/lib/api/body";

/** The quiet alerts group the box scripts have always posted to. */
const DEFAULT_CHAT = "-5101771348";

const NO_STORE = { "Cache-Control": "no-store" };

function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function sendTelegramNotice(request: Request): Promise<Response> {
  const expected = process.env.TELEGRAM_NOTIFY_SECRET;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const defaultChat = process.env.TELEGRAM_NOTIFY_CHAT || DEFAULT_CHAT;
  if (!expected || !token) return reply({ ok: false, error: "not configured" }, 503);

  let body: Record<string, unknown>;
  try {
    body = await boundedJson(request, 16_000);
  } catch {
    return reply({ ok: false, error: "bad request" }, 400);
  }
  const secret = typeof body.secret === "string" ? body.secret : "";
  const text = typeof body.text === "string" ? body.text : "";
  const chat = typeof body.chat === "string" && body.chat ? body.chat : defaultChat;
  if (!secret || !text || text.length > 4000)
    return reply({ ok: false, error: "bad request" }, 400);

  const a = Buffer.from(secret);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return reply({ ok: false, error: "unauthorized" }, 401);
  }

  let telegram: Response;
  try {
    telegram = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return reply({ ok: false, error: "telegram unreachable" }, 502);
  }
  if (!telegram.ok) {
    const detail = (await telegram.json().catch(() => ({}))) as { description?: string };
    return reply({ ok: false, error: detail.description ?? `telegram ${telegram.status}` }, 502);
  }
  return reply({ ok: true }, 200);
}
