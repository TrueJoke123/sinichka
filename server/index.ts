import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "https://truejoke123.github.io", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const LOCAL = "http://localhost:8147";
const MAX_DEVICES = 50;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

class Bad extends Error { constructor(m: string, public status = 400) { super(m); } }
const ok = (r: { error: unknown; data?: any }) => { if (r.error) throw r.error; return r.data; };
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
const conf = async (key: string) => ok(await db.from("sinichka_config").select("value").eq("key", key).maybeSingle())?.value as string | undefined;

// Ключи уведомлений создаются здесь один раз и наружу (кроме открытого) не выходят
async function vapid(): Promise<{ publicKey: string; privateKey: string }> {
  let v = await conf("vapid");
  if (!v) {
    ok(await db.from("sinichka_config").upsert({ key: "vapid", value: JSON.stringify(webpush.generateVAPIDKeys()) }, { onConflict: "key", ignoreDuplicates: true }));
    v = await conf("vapid");
  }
  return JSON.parse(v!);
}

const realDate = (s: unknown) => typeof s === "string" && DATE.test(s) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
function reminder(r: any) {
  if (!r || !/^[\w-]{8,40}$/.test(r.id) || typeof r.title !== "string" || !["once", "daily", "weekly"].includes(r.type) || !TIME.test(r.time) ||
    ![0, 10, 30, 60, 1440].includes(r.before) || !Number.isSafeInteger(r.since) || r.since < 0 || r.since > 4e12 || !realDate(r.start) || (r.type === "once" && !realDate(r.date))) throw new Bad("reminder");
  return { id: r.id, title: r.title.slice(0, 120), type: r.type, time: r.time, before: r.before, since: r.since, start: r.start, date: r.type === "once" ? r.date : null, days: [1, 2, 3, 4, 5, 6, 7].filter((n) => Array.isArray(r.days) && r.days.includes(n)) };
}
function subscription(s: any) {
  let u: URL;
  try { u = new URL(s.endpoint); } catch { throw new Bad("sub"); }
  if (u.protocol !== "https:" || u.port || !HOSTS.test(u.hostname) || s.endpoint.length > 1000 || !/^[\w-]{80,100}=*$/.test(s.keys?.p256dh) || !/^[\w-]{20,30}=*$/.test(s.keys?.auth)) throw new Bad("sub");
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}
async function push(sub: any, data: unknown) {
  const v = await vapid();
  const d = webpush.generateRequestDetails(sub, JSON.stringify(data), { vapidDetails: { subject: "https://truejoke123.github.io/sinichka/", ...v }, TTL: 3600, urgency: "high" });
  const headers = { ...d.headers } as Record<string, string>;
  delete headers["Content-Length"];
  const r = await fetch(d.endpoint, { method: "POST", headers, body: d.body, redirect: "manual", signal: AbortSignal.timeout(10000) });
  if (!r.ok) console.error("push", r.status, (await r.text()).slice(0, 200)); else await r.body?.cancel();
  return r.status;
}
async function device(b: any) {
  if (!UUID.test(b.id) || typeof b.secret !== "string" || b.secret.length < 32 || b.secret.length > 200) throw new Bad("auth", 403);
  const row = ok(await db.from("sinichka_devices").select("id,secret_hash,sub").eq("id", b.id).maybeSingle());
  const hash = await sha(b.secret);
  if (row && row.secret_hash !== hash) throw new Bad("auth", 403);
  return { row, hash };
}

async function handle(req: Request) {
  const text = await req.text();
  if (text.length > 200000) throw new Bad("size", 413);
  let b: any;
  try { b = JSON.parse(text); } catch { throw new Bad("json"); }
  if (!b || typeof b !== "object") throw new Bad("json");

  if (b.action === "key") return { key: (await vapid()).publicKey };

  if (b.action === "send") {
    const s = await conf("cron_secret");
    if (!s || req.headers.get("x-cron-secret") !== s) throw new Bad("auth", 403);
    const list = ok(await db.rpc("sinichka_claim")) as any[];
    await Promise.all(list.map(async (x) => {
      const st = await push(x.sub, { title: x.title, body: x.body, tag: x.key }).catch((e) => { console.error(e); return 0; });
      if (st === 404 || st === 410) ok(await db.from("sinichka_devices").update({ sub: null }).eq("id", x.device_id));
      else if (st < 200 || st > 299) ok(await db.from("sinichka_sent").delete().eq("device_id", x.device_id).eq("key", x.key)); // повторим через минуту
    }));
    return { sent: list.length };
  }

  if (b.action === "sync") {
    const { row, hash } = await device(b);
    if (!row) {
      const { count, error } = await db.from("sinichka_devices").select("id", { count: "exact", head: true });
      if (error) throw error;
      if ((count ?? 0) >= MAX_DEVICES) throw new Bad("full", 403);
    }
    if (!Array.isArray(b.reminders) || b.reminders.length > 300 || !Array.isArray(b.done) || b.done.length > 2000 || typeof b.tz !== "string" || !/^[\w+\-/]{1,50}$/.test(b.tz)) throw new Bad("data");
    ok(await db.from("sinichka_devices").upsert({ id: b.id, secret_hash: hash, sub: subscription(b.sub), tz: b.tz, reminders: b.reminders.map(reminder), done: b.done.filter((x: unknown) => typeof x === "string" && x.length < 60), updated_at: new Date().toISOString() }));
    return { ok: true };
  }
  if (b.action === "test") {
    const { row } = await device(b);
    if (!row?.sub) throw new Bad("no sub", 404);
    const st = await push(row.sub, { title: "Синичка", body: "Уведомления работают!", tag: "test" });
    if (st < 200 || st > 299) throw new Bad("push " + st, 502);
    return { ok: true };
  }
  if (b.action === "off") {
    const { row } = await device(b);
    if (row) ok(await db.from("sinichka_devices").delete().eq("id", b.id));
    return { ok: true };
  }
  throw new Bad("action");
}

Deno.serve(async (req) => {
  const o = req.headers.get("origin");
  const h = { ...CORS, "Content-Type": "application/json", ...(o === LOCAL ? { "Access-Control-Allow-Origin": LOCAL } : {}) };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return new Response('{"error":"method"}', { status: 405, headers: h });
  try { return new Response(JSON.stringify(await handle(req)), { headers: h }); }
  catch (e) {
    if (e instanceof Bad) return new Response(JSON.stringify({ error: e.message }), { status: e.status, headers: h });
    console.error(e);
    return new Response('{"error":"server"}', { status: 500, headers: h });
  }
});
