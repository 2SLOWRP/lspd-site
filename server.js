#!/usr/bin/env node
/* ============================================================
   server.js — static site + Discord OAuth + applications API
   - Serves the site on http://127.0.0.1:3000
   - Links Discord accounts (OAuth2) so the bot can DM applicants
   - Sends applications to admins, accepts/rejects from panel.html
   No dependencies: Node built-ins only.
   ============================================================ */
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = __dirname;

/* ---------- .env loader ---------- */
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const s = line.trim();
    if (!s || s.startsWith("#")) continue;
    const eq = s.indexOf("=");
    if (eq < 1) continue;
    const key = s.slice(0, eq).trim();
    let val = s.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (process.env[key] == null) process.env[key] = val;
  }
}
loadEnv(path.join(ROOT, ".env"));

const envPort = Number(process.env.PORT);
const CFG = {
  port: Number.isInteger(envPort) && envPort > 0 ? envPort : 3000,
  host: process.env.HOST || "127.0.0.1",
  clientId: (process.env.DISCORD_CLIENT_ID || "").trim(),
  clientSecret: (process.env.DISCORD_CLIENT_SECRET || "").trim(),
  botToken: (process.env.DISCORD_BOT_TOKEN || "").trim(),
  redirectUri: (process.env.DISCORD_REDIRECT_URI || "").trim(),
  adminIds: (process.env.ADMIN_IDS || "").split(",").map((s) => s.trim()).filter(Boolean),
  adminChannelId: (process.env.ADMIN_CHANNEL_ID || "").trim(),
  adminRoleId: (process.env.ADMIN_ROLE_ID || "").trim(),
  acceptedRoleId: (process.env.ACCEPTED_ROLE_ID || "").trim(),
  guildId: (process.env.DISCORD_GUILD_ID || "").trim(),
  publicUrl: (process.env.PUBLIC_URL || "").trim(),
  apiBase: (process.env.DISCORD_API_BASE || "https://discord.com/api/v10").replace(/\/+$/, ""),
  oauthBase: (process.env.DISCORD_OAUTH_BASE || "https://discord.com/oauth2/authorize").trim(),
};
if (!CFG.redirectUri) CFG.redirectUri = `http://127.0.0.1:${CFG.port}/auth/discord/callback`;
if (!CFG.publicUrl) CFG.publicUrl = `http://127.0.0.1:${CFG.port}`;
const CONFIGURED = !!(CFG.clientId && CFG.clientSecret && CFG.botToken);

/* ---------- data store ---------- */
const DATA_DIR = path.join(ROOT, "data");
const APPS_FILE = path.join(DATA_DIR, "applications.json");
const SESS_FILE = path.join(DATA_DIR, "sessions.json");
fs.mkdirSync(DATA_DIR, { recursive: true });

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function writeJson(file, data) {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}
let apps = readJson(APPS_FILE, []);
if (!Array.isArray(apps)) apps = [];
let sessions = readJson(SESS_FILE, {});
if (!sessions || typeof sessions !== "object") sessions = {};
const pendingStates = new Map(); // state -> { next, exp }
const saveApps = () => writeJson(APPS_FILE, apps);
const saveSessions = () => writeJson(SESS_FILE, sessions);

/* ---------- settings (apply open/closed) ---------- */
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
let _settings = readJson(SETTINGS_FILE, { applyOpen: true });
if (!_settings || typeof _settings !== "object") _settings = { applyOpen: true };
if (typeof _settings.applyOpen !== "boolean") _settings.applyOpen = true;
let applyOpen = _settings.applyOpen;
const saveSettings = () => { _settings.applyOpen = applyOpen; writeJson(SETTINGS_FILE, _settings); };

/* ---------- helpers ---------- */
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}
function sendText(res, code, text) {
  res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || "").split(";").forEach((p) => {
    const i = p.indexOf("=");
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}
function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new Error("too_large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error("bad_json")); }
    });
    req.on("error", reject);
  });
}
function safeNext(v, fallback = "/apply.html") {
  if (typeof v !== "string" || !v.startsWith("/") || v.startsWith("//") || v.includes("\\")) return fallback;
  return v;
}
function getSession(req) {
  const sid = parseCookies(req).pd_sid;
  if (!sid || !sessions[sid]) return null;
  const s = sessions[sid];
  s.sid = sid;
  return s;
}
function isAdmin(s) {
  if (!s) return false;
  if (CFG.guildId && CFG.adminRoleId) return s.admin === true;
  return CFG.adminIds.includes(s.userId);
}
async function refreshRole(s) {
  if (!s || !CFG.guildId || !CFG.adminRoleId || !s.accessToken) return s ? s.admin === true : false;
  const now = Date.now();
  if (s.roleCheckedAt && now - s.roleCheckedAt < 60 * 1000) return s.admin === true;
  s.roleCheckedAt = now;
  try {
    const r = await fetch(`${CFG.apiBase}/users/@me/guilds/${CFG.guildId}/member`, { headers: { Authorization: `Bearer ${s.accessToken}` } });
    if (r.ok) { const m = await r.json(); s.admin = Array.isArray(m.roles) && m.roles.includes(CFG.adminRoleId); }
    else if (r.status === 404) s.admin = false;
  } catch (e) {
    console.error("[role] check failed:", e.message);
  }
  saveSessions();
  return s.admin === true;
}
function publicUser(s) {
  if (!s) return null;
  return { id: s.userId, username: s.username, globalName: s.globalName || s.username, avatar: s.avatar || null };
}
function short(s, n) { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
function jsonHeaders() { return { Authorization: `Bot ${CFG.botToken}`, "Content-Type": "application/json" }; }

/* ---------- Discord API ---------- */
async function discordBot(method, endpoint, body) {
  try {
    const r = await fetch(CFG.apiBase + endpoint, {
      method,
      headers: jsonHeaders(),
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { ok: r.ok, status: r.status, data };
  } catch (e) {
    console.error("[discord] " + method + " " + endpoint + " failed:", e.message);
    return { ok: false, status: 0, data: { message: e.message } };
  }
}
async function dmUser(userId, content) {
  if (!CONFIGURED || !userId) return false;
  const ch = await discordBot("POST", "/users/@me/channels", { recipient_id: userId });
  if (!ch.ok || !ch.data || !ch.data.id) { console.error("[discord] open DM failed for", userId, ch.status); return false; }
  const msg = await discordBot("POST", `/channels/${ch.data.id}/messages`, { content: short(content, 1900) });
  if (!msg.ok) console.error("[discord] send DM failed for", userId, msg.status);
  return msg.ok;
}
async function dmAdmins(content) {
  if (!CONFIGURED) return;
  await Promise.allSettled(CFG.adminIds.map((id) => dmUser(id, content)));
}
const EMBED_COLORS = { pending: 0xff3348, accepted: 0x3d68b0, rejected: 0xe5484d };
function appEmbed(app) {
  const ans = app.answers || {};
  const title = app.status === "accepted" ? "✅ طلب تقديم مقبول" : app.status === "rejected" ? "❌ طلب تقديم مرفوض" : "📋 طلب تقديم جديد";
  const fields = [
    { name: "المتقدم", value: `<@${app.userId}> · @${short(app.username, 40)}`, inline: true },
    { name: "رقم الطلب", value: "`" + app.id + "`", inline: true },
    { name: "الاسم الكامل", value: short(ans.fullName || "—", 200), inline: true },
    { name: "اسم الشخصية", value: short(ans.charName || "—", 200), inline: true },
    { name: "العمر", value: String(ans.age || "—"), inline: true },
    { name: "الخبرة", value: short(ans.experience || "—", 1000), inline: false },
    { name: "سبب الانضمام", value: short(ans.motivation || "—", 1000), inline: false },
  ];
  if (app.status !== "pending") {
    fields.push({ name: "القرار", value: `${appStatusText(app)} — بواسطة ${short(app.decidedByName || app.decidedBy || "—", 60)}`, inline: false });
    if (app.note) fields.push({ name: "السبب / الملاحظة", value: short(app.note, 1000), inline: false });
  }
  return {
    title,
    color: EMBED_COLORS[app.status] || EMBED_COLORS.pending,
    fields,
    footer: { text: "LSPD Recruitment · " + app.id },
    timestamp: app.decidedAt || app.createdAt,
  };
}
function appComponents(app) {
  if (app.status !== "pending") return [];
  return [{
    type: 1,
    components: [
      { type: 2, style: 3, label: "قبول", emoji: { name: "✅" }, custom_id: `dec:a:${app.id}` },
      { type: 2, style: 4, label: "رفض", emoji: { name: "❌" }, custom_id: `dec:r:${app.id}` },
    ],
  }];
}
async function postAppMessage(app) {
  if (!CONFIGURED || !CFG.adminChannelId) return;
  const body = { content: CFG.adminRoleId ? `<@&${CFG.adminRoleId}>` : "", embeds: [appEmbed(app)], components: appComponents(app), allowed_mentions: { parse: [], roles: CFG.adminRoleId ? [CFG.adminRoleId] : [] } };
  const r = await discordBot("POST", `/channels/${CFG.adminChannelId}/messages`, body);
  if (r.ok && r.data && r.data.id) { app.messageId = r.data.id; app.channelId = CFG.adminChannelId; saveApps(); }
  else console.error("[discord] post application message failed:", r.status, r.data && r.data.message);
}
async function updateAppMessage(app) {
  if (!CONFIGURED || !app.channelId || !app.messageId) return;
  const r = await discordBot("PATCH", `/channels/${app.channelId}/messages/${app.messageId}`, { content: "", embeds: [appEmbed(app)], components: appComponents(app) });
  if (!r.ok) console.error("[discord] update application message failed:", r.status, r.data && r.data.message);
}
async function notifyAdmins(app) {
  if (!CONFIGURED) return;
  await Promise.allSettled([postAppMessage(app), ...CFG.adminIds.map((id) => dmUser(id, appSummary(app)))]);
}
async function applyDecision(app, decision, note, decider) {
  app.status = decision;
  app.note = String(note == null ? "" : note).trim().slice(0, 600);
  app.decidedAt = new Date().toISOString();
  app.decidedBy = decider.id;
  app.decidedByName = decider.name;
  saveApps();
  const dm = decision === "accepted"
    ? `مبروك لقد تم قبولك ،\nتوجه الآن لسيرفر الديسكورد وتابع أوقات المُقابلات.`
    : `لقد تم رفضك\n**السبب : ${app.note || "غير مذكور"}**`;
  const jobs = [dmUser(app.userId, dm), updateAppMessage(app)];
  if (decision === "accepted" && CFG.acceptedRoleId && CFG.guildId) {
    jobs.push(addMemberRole(app.userId, CFG.acceptedRoleId));
  }
  await Promise.allSettled(jobs);
  return app;
}
async function addMemberRole(userId, roleId) {
  const r = await discordBot("PUT", `/guilds/${CFG.guildId}/members/${userId}/roles/${roleId}`);
  if (!r.ok) console.error("[discord] add accepted role failed:", r.status, r.data && r.data.message);
  return r.ok;
}
function interactionIsAdmin(data) {
  const uid = (data.member && data.member.user && data.member.user.id) || (data.user && data.user.id) || "";
  if (CFG.guildId && CFG.adminRoleId) return ((data.member && data.member.roles) || []).includes(CFG.adminRoleId);
  return CFG.adminIds.includes(uid);
}
async function handleInteraction(data) {
  if (data.type !== 2 && data.type !== 5) return;
  const cb = (body) => discordBot("POST", `/interactions/${data.id}/${data.token}/callback`, body);
  const ephemeral = (content) => cb({ type: 4, data: { content, flags: 64 } });
  const mu = (data.member && data.member.user) || data.user || {};
  const who = { id: mu.id || "", name: mu.global_name || mu.username || "" };

  /* slash commands: open/close applications */
  if (data.type === 2 && data.data && data.data.name) {
    const name = data.data.name;
    if (name === "close-applications" || name === "open-applications") {
      if (!interactionIsAdmin(data)) return ephemeral("❌ هذا الأمر مخصص لفريق المراجعة فقط.");
      if (name === "close-applications") { applyOpen = false; saveSettings(); return ephemeral("✅ تم إغلاق التقديم. لن يتمكن أحد من إرسال طلب جديد."); }
      applyOpen = true; saveSettings(); return ephemeral("✅ تم فتح التقديم. يمكن للجميع إرسال طلبات جديدة.");
    }
    return ephemeral("أمر غير معروف.");
  }

  const cid = (data.data && data.data.custom_id) || "";
  if (!cid.startsWith("dec:") && !cid.startsWith("decm:")) return;
  if (!interactionIsAdmin(data)) return ephemeral("❌ هذا الزر مخصص لفريق المراجعة فقط.");

  if (data.type === 2) {
    const parts = cid.split(":");
    const act = parts[1], id = parts.slice(2).join(":");
    const app = apps.find((a) => a.id === id);
    if (!app) return ephemeral("الطلب غير موجود.");
    if (app.status !== "pending") { updateAppMessage(app); return ephemeral("تم البت في هذا الطلب مسبقاً."); }
    if (act === "r") {
      return cb({
        type: 9,
        data: {
          custom_id: `decm:${app.id}`,
          title: "سبب رفض الطلب",
          components: [{ type: 1, components: [{ type: 4, custom_id: "reason", label: "سبب الرفض (يظهر للمتقدم)", style: 2, required: true, max_length: 500, placeholder: "اكتب سبب الرفض..." }] }],
        },
      });
    }
    await ephemeral(`✅ تم قبول الطلب \`${app.id}\` وإرسال إشعار للمتقدم.`);
    await applyDecision(app, "accepted", "", who);
    return;
  }

  const id = cid.slice("decm:".length);
  const app = apps.find((a) => a.id === id);
  let reason = "";
  for (const row of (data.data && data.data.components) || []) for (const c of row.components || []) if (c.custom_id === "reason") reason = String(c.value || "").trim();
  if (!app) return ephemeral("الطلب غير موجود.");
  if (app.status !== "pending") { updateAppMessage(app); return ephemeral("تم البت في هذا الطلب مسبقاً."); }
  if (!reason) return ephemeral("اكتب سبب الرفض أولاً.");
  await ephemeral(`❌ تم رفض الطلب \`${app.id}\` وإرسال السبب للمتقدم.`);
  await applyDecision(app, "rejected", reason, who);
}

/* ---------- Discord gateway (buttons + modals) ---------- */
function startGateway() {
  if (!CONFIGURED) return;
  if (typeof WebSocket === "undefined") { console.warn("[gateway] WebSocket is not available in this Node version"); return; }
  let ws = null, seq = null, hb = null, acked = true, sessionId = null, retry = 3000, stopped = false;
  const send = (obj) => { try { ws.send(JSON.stringify(obj)); } catch {} };
  function connect(resume) {
    ws = new WebSocket("wss://gateway.discord.gg/?v=10&encoding=json");
    ws.addEventListener("message", (ev) => {
      let p; try { p = JSON.parse(ev.data); } catch { return; }
      if (p.s != null) seq = p.s;
      if (p.op === 10) {
        acked = true;
        clearInterval(hb);
        hb = setInterval(() => { if (!acked) { try { ws.close(); } catch {} return; } acked = false; send({ op: 1, d: seq }); }, p.d.heartbeat_interval);
        if (resume && sessionId) send({ op: 6, d: { token: CFG.botToken, session_id: sessionId, seq } });
        else send({ op: 2, d: { token: CFG.botToken, intents: 1 << 0, properties: { os: "windows", browser: "lspd", device: "lspd" }, presence: { since: null, activities: [{ name: "التقديمات", type: 3 }], status: "online" } } });
      } else if (p.op === 11) acked = true;
      else if (p.op === 1) send({ op: 1, d: seq });
      else if (p.op === 7) { try { ws.close(); } catch {} }
      else if (p.op === 9) { sessionId = null; try { ws.close(); } catch {} }
      else if (p.op === 0) {
        if (p.t === "READY") { sessionId = p.d.session_id; retry = 3000; console.log(`[gateway] online as ${p.d.user && p.d.user.username}`); }
        else if (p.t === "RESUMED") { retry = 3000; }
        else if (p.t === "INTERACTION_CREATE") handleInteraction(p.d).catch((e) => console.error("[interaction] error:", e.message));
      }
    });
    ws.addEventListener("close", () => {
      clearInterval(hb);
      if (stopped) return;
      setTimeout(() => connect(true), retry);
      retry = Math.min(retry * 2, 30000);
    });
    ws.addEventListener("error", () => {});
  }
  connect(false);
}

function appSummary(a) {
  const ans = a.answers || {};
  return [
    "📥 **طلب تقديم جديد**",
    `الرقم: \`${a.id}\``,
    `الديسكورد: <@${a.userId}> (${a.username})`,
    `الاسم الكامل: ${short(ans.fullName, 80)}`,
    `اسم الشخصية: ${short(ans.charName, 80)}`,
    `العمر: ${short(ans.age, 10)}`,
    `الخبرة: ${short(ans.experience, 400)}`,
    `سبب الانضمام: ${short(ans.motivation, 400)}`,
    `للمراجعة (قبول / رفض): ${CFG.publicUrl}/panel.html`,
  ].join("\n");
}
function appStatusText(a) {
  if (a.status === "accepted") return "مقبول ✅";
  if (a.status === "rejected") return "مرفوض ❌";
  return "قيد المراجعة ⏳";
}

/* ---------- OAuth ---------- */
async function handleAuthStart(req, res, url) {
  const next = safeNext(url.searchParams.get("next"));
  if (!CONFIGURED) {
    res.writeHead(302, { Location: next + (next.includes("?") ? "&" : "?") + "error=not_configured" });
    return res.end();
  }
  const state = crypto.randomBytes(18).toString("hex");
  pendingStates.set(state, { next, exp: Date.now() + 10 * 60 * 1000 });
  for (const [k, v] of pendingStates) if (v.exp < Date.now()) pendingStates.delete(k);
  const q = new URLSearchParams({
    client_id: CFG.clientId,
    redirect_uri: CFG.redirectUri,
    response_type: "code",
    scope: CFG.guildId && CFG.adminRoleId ? "identify guilds.members.read" : "identify",
    state,
    prompt: "consent",
  });
  res.writeHead(302, {
    Location: `${CFG.oauthBase}?${q.toString()}`,
    "Set-Cookie": cookie("pd_oauth_state", state, 600),
  });
  res.end();
}
async function handleAuthCallback(req, res, url) {
  const next = safeNext(url.searchParams.get("next"));
  const fail = (code) => { res.writeHead(302, { Location: next + (next.includes("?") ? "&" : "?") + "error=" + code }); res.end(); };
  if (!CONFIGURED) return fail("not_configured");
  const state = url.searchParams.get("state") || "";
  const saved = pendingStates.get(state);
  const stCookie = parseCookies(req).pd_oauth_state;
  if (!saved || stCookie !== state || saved.exp < Date.now() || url.searchParams.get("error")) return fail("state");
  pendingStates.delete(state);
  const code = url.searchParams.get("code");
  if (!code) return fail("no_code");

  try {
    const form = new URLSearchParams({
      client_id: CFG.clientId,
      client_secret: CFG.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: CFG.redirectUri,
    });
    const tr = await fetch(CFG.apiBase + "/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const token = await tr.json();
    if (!tr.ok || !token.access_token) { console.error("[oauth] token exchange failed", tr.status, token); return fail("token"); }
    const ur = await fetch(CFG.apiBase + "/users/@me", { headers: { Authorization: `Bearer ${token.access_token}` } });
    const u = await ur.json();
    if (!ur.ok || !u.id) { console.error("[oauth] user fetch failed", ur.status, u); return fail("user"); }

    let hasRole = false;
    if (CFG.guildId && CFG.adminRoleId) {
      try {
        const mr = await fetch(`${CFG.apiBase}/users/@me/guilds/${CFG.guildId}/member`, { headers: { Authorization: `Bearer ${token.access_token}` } });
        const member = await mr.json();
        if (mr.ok && Array.isArray(member.roles)) hasRole = member.roles.includes(CFG.adminRoleId);
      } catch (e) {
        console.error("[oauth] role check failed:", e.message);
      }
    }

    const sid = crypto.randomBytes(24).toString("hex");
    sessions[sid] = {
      userId: String(u.id),
      username: u.username || "",
      globalName: u.global_name || "",
      avatar: u.avatar || null,
      admin: hasRole,
      roleCheckedAt: Date.now(),
      accessToken: token.access_token || null,
      createdAt: new Date().toISOString(),
    };
    saveSessions();
    const target = saved.next;
    res.writeHead(302, {
      Location: target,
      "Set-Cookie": [cookie("pd_sid", sid, 60 * 60 * 24 * 7), cookie("pd_oauth_state", "", 0)],
    });
    res.end();
  } catch (e) {
    console.error("[oauth] error:", e.message);
    return fail("oauth");
  }
}

/* ---------- Applications ---------- */
function validateApplication(body) {
  const errors = [];
  const clean = (v) => String(v == null ? "" : v).trim();
  const data = {
    fullName: clean(body.fullName),
    charName: clean(body.charName),
    age: clean(body.age),
    experience: clean(body.experience),
    motivation: clean(body.motivation),
    agree: body.agree === true || body.agree === "true" || body.agree === "on",
  };
  if (data.fullName.length < 2 || data.fullName.length > 80) errors.push({ field: "fullName", msg: "الاسم الكامل مطلوب (2 إلى 80 حرفاً)." });
  if (data.charName.length < 2 || data.charName.length > 80) errors.push({ field: "charName", msg: "اسم الشخصية مطلوب (2 إلى 80 حرفاً)." });
  const ageNum = Number(data.age);
  if (!data.age || !Number.isFinite(ageNum) || ageNum < 18 || ageNum > 99 || Math.floor(ageNum) !== ageNum) {
    errors.push({ field: "age", msg: "العمر يجب أن يكون 18 أو أكثر." });
  }
  if (data.experience.length < 10 || data.experience.length > 1500) errors.push({ field: "experience", msg: "اكتب خبرتك (10 أحرف على الأقل)." });
  if (data.motivation.length < 10 || data.motivation.length > 1500) errors.push({ field: "motivation", msg: "اكتب سبب الانضمام (10 أحرف على الأقل)." });
  if (!data.agree) errors.push({ field: "agree", msg: "يجب الموافقة على الشروط والقوانين." });
  return { data, errors };
}

async function handleCreateApplication(req, res) {
  const s = getSession(req);
  if (!s) return sendJson(res, 401, { error: "not_logged_in", message: "اربط حسابك بالديسكورد أولاً." });
  if (!applyOpen) return sendJson(res, 403, { error: "closed", message: "التقديم مغلق حالياً." });
  let body;
  try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
  if (apps.some((a) => a.userId === s.userId && a.status === "pending")) {
    return sendJson(res, 409, { error: "pending_exists", message: "لديك طلب قيد المراجعة بالفعل." });
  }
  const { data, errors } = validateApplication(body);
  if (errors.length) return sendJson(res, 422, { error: "validation", errors, message: errors[0].msg });

  const ageNum = Number(data.age);
  const app = {
    id: "APP-" + Date.now().toString(36).toUpperCase() + "-" + crypto.randomBytes(2).toString("hex").toUpperCase(),
    userId: s.userId,
    username: s.username,
    globalName: s.globalName || s.username,
    answers: { fullName: data.fullName, charName: data.charName, age: ageNum, experience: data.experience, motivation: data.motivation, agree: true },
    status: "pending",
    createdAt: new Date().toISOString(),
    decidedAt: null,
    decidedBy: null,
    decidedByName: null,
    note: "",
  };
  apps.push(app);
  saveApps();

  /* Notify the applicant and the admins (do not fail the request if Discord is down) */
  await Promise.allSettled([
    dmUser(s.userId,
      `✅ **تم استلام طلب التقديم الخاص بك**\n` +
      `الرقم: \`${app.id}\`\n` +
      `الحالة: قيد المراجعة ⏳\n` +
      `أرسلنا طلبك للمسؤولين، وسيصلك إشعار هنا عند القبول أو الرفض.`),
    notifyAdmins(app),
  ]);
  return sendJson(res, 201, { application: app });
}

async function handleDecision(req, res, id) {
  const s = getSession(req);
  if (!s) return sendJson(res, 401, { error: "not_logged_in" });
  await refreshRole(s);
  if (!isAdmin(s)) return sendJson(res, 403, { error: "not_admin", message: "هذا البانل للمسؤولين فقط." });
  let body;
  try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
  const decision = body.decision;
  if (decision !== "accepted" && decision !== "rejected") return sendJson(res, 422, { error: "bad_decision" });
  const app = apps.find((a) => a.id === id);
  if (!app) return sendJson(res, 404, { error: "not_found" });
  if (app.status !== "pending") return sendJson(res, 409, { error: "already_decided", message: "تم البت في هذا الطلب مسبقاً." });
  const note = String(body.note == null ? "" : body.note).trim().slice(0, 600);
  const decided = await applyDecision(app, decision, note, { id: s.userId, name: s.globalName || s.username });
  return sendJson(res, 200, { application: decided });
}

/* ---------- Static files ---------- */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const BLOCKED = new Set(["server.js", ".env", ".env.example", "data", "node_modules", ".git", ".freebuff", ".cloud-attachments"]);
function serveStatic(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") return sendText(res, 405, "Method not allowed");
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return sendText(res, 400, "Bad request"); }
  if (rel === "/") rel = "/index.html";
  const first = rel.split("/").filter(Boolean)[0] || "";
  if (BLOCKED.has(first) || rel.includes("..") || rel.includes("\0") || first.startsWith(".")) return sendText(res, 403, "Forbidden");
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep)) return sendText(res, 403, "Forbidden");
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return sendText(res, 404, "Not found");
    const ext = path.extname(file).toLowerCase();
    const headers = { "Content-Type": MIME[ext] || "application/octet-stream", "Content-Length": st.size };
    if (ext === ".html" || ext === ".css" || ext === ".js") headers["Cache-Control"] = "no-cache";
    res.writeHead(200, headers);
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------- Router ---------- */
const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, CFG.publicUrl); } catch { return sendText(res, 400, "Bad request"); }
  const p = url.pathname;

  try {
    if (p === "/api/config" && req.method === "GET") {
      return sendJson(res, 200, { configured: CONFIGURED, applyOpen: applyOpen, publicUrl: CFG.publicUrl });
    }
    if (p === "/api/me" && req.method === "GET") {
      const s = getSession(req);
      if (s) await refreshRole(s);
      return sendJson(res, 200, { user: publicUser(s), admin: isAdmin(s), configured: CONFIGURED, applyOpen: applyOpen });
    }
    if (p === "/api/logout" && req.method === "POST") {
      const s = getSession(req);
      if (s) { delete sessions[s.sid]; saveSessions(); }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Set-Cookie": cookie("pd_sid", "", 0) });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (p === "/auth/discord" && req.method === "GET") return await handleAuthStart(req, res, url);
    if (p === "/auth/discord/callback" && req.method === "GET") return await handleAuthCallback(req, res, url);

    if (p === "/api/applications" && req.method === "POST") return await handleCreateApplication(req, res);
    if (p === "/api/applications/mine" && req.method === "GET") {
      const s = getSession(req);
      if (!s) return sendJson(res, 401, { error: "not_logged_in" });
      const list = apps.filter((a) => a.userId === s.userId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return sendJson(res, 200, { applications: list });
    }
    if (p === "/api/admin/applications" && req.method === "GET") {
      const s = getSession(req);
      if (!s) return sendJson(res, 401, { error: "not_logged_in" });
      await refreshRole(s);
      if (!isAdmin(s)) return sendJson(res, 403, { error: "not_admin" });
      const list = apps.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return sendJson(res, 200, { applications: list, admins: CFG.adminIds.length });
    }
    const m = p.match(/^\/api\/admin\/applications\/([^/]+)\/decision$/);
    if (m && req.method === "POST") return await handleDecision(req, res, decodeURIComponent(m[1]));

    if (p.startsWith("/api/") || p.startsWith("/auth/")) return sendJson(res, 404, { error: "not_found" });
    return serveStatic(req, res, p);
  } catch (e) {
    console.error("[server] " + p + " error:", e);
    if (!res.headersSent) sendJson(res, 500, { error: "server_error" });
    else res.end();
  }
});

async function registerCommands() {
  if (!CONFIGURED || !CFG.clientId) return;
  const cmds = [
    { name: "close-applications", description: "إغلاق التقديم (للمسؤولين فقط)", type: 1 },
    { name: "open-applications", description: "فتح التقديم (للمسؤولين فقط)", type: 1 },
  ];
  const endpoint = CFG.guildId
    ? `/applications/${CFG.clientId}/guilds/${CFG.guildId}/commands`
    : `/applications/${CFG.clientId}/commands`;
  const r = await discordBot("PUT", endpoint, cmds);
  if (r.ok) console.log("[commands] registered:", cmds.map((c) => c.name).join(", "));
  else console.error("[commands] register failed:", r.status, r.data && r.data.message);
}

server.listen(CFG.port, CFG.host, () => {
  console.log(`Police site running at http://${CFG.host}:${CFG.port}`);
  console.log(`Discord: ${CONFIGURED ? "configured" : "NOT configured — create .env from .env.example"}`);
  console.log(`Admins: ${CFG.adminIds.length || 0} user(s)` + (CFG.adminRoleId ? ` + role ${CFG.adminRoleId}` : ""));
  startGateway();
  registerCommands().catch((e) => console.error("[commands] error:", e.message));
});
