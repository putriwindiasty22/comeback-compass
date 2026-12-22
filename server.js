'use strict';
/* Comeback Compass server: static frontend + Hevy OAuth + analysis API.
   Node stdlib only. Secrets come from environment variables and never
   reach the browser. Stateless encrypted session cookie, so it runs on
   serverless hosts. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { analyze } = require('./src/analysis');

const PORT = Number(process.env.PORT || 3000);
const CLIENT_ID = process.env.HEVY_CLIENT_ID || '';
const CLIENT_SECRET = process.env.HEVY_CLIENT_SECRET || '';
const REDIRECT_URI = process.env.HEVY_REDIRECT_URI || `http://localhost:${PORT}/oauth/callback`;
const API_BASE = 'https://api.hevyapp.com/v1';
const TOKEN_URL = 'https://hevy.com/api/token';
const AUTHORIZE_URL = 'https://hevy.com/oauth/authorize';
const sessions = new Map(); // same-instance cache for refresh locking
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png' };

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function redirect(res, location, extraHeaders = {}) {
  res.writeHead(302, { Location: location, ...extraHeaders }); res.end();
}
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function cookieKey() {
  const secret = process.env.SESSION_SECRET || CLIENT_SECRET || 'comeback-compass-dev-secret';
  return crypto.createHash('sha256').update(secret).digest();
}
function seal(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', cookieKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}
function unseal(value) {
  try {
    const buf = Buffer.from(value, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', cookieKey(), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8'));
  } catch { return null; }
}
function cookieFlags(maxAge) {
  const secure = REDIRECT_URI.startsWith('https://') ? '; Secure' : '';
  return `HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
function sessionCookie(s) {
  return `cc_session=${seal({ sid: s.sid, tokens: s.tokens, user: s.user,
    expiresAt: s.expiresAt })}; ${cookieFlags(86400)}`;
}
function getSession(req) {
  const raw = parseCookies(req).cc_session;
  if (!raw) return null;
  const data = unseal(raw);
  if (!data || !data.tokens || data.expiresAt < Date.now()) return null;
  const cached = sessions.get(data.sid);
  if (cached && cached.tokens.expiresAt > data.tokens.expiresAt) return { sid: data.sid, ...cached };
  sessions.set(data.sid, data);
  return { sid: data.sid, ...data };
}
async function tokenRequest(params) {
  const res = await fetch(TOKEN_URL, { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...params }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`token exchange failed (${res.status})`);
  return data;
}
async function freshAccessToken(session) {
  const stored = sessions.get(session.sid) || session;
  if (stored.tokens.expiresAt > Date.now() + 60000) return stored.tokens.access_token;
  /* Hevy refresh tokens are single-use and rotate: share one refresh. */
  if (!stored.refreshPromise) {
    stored.refreshPromise = (async () => {
      const data = await tokenRequest({ grant_type: 'refresh_token',
        refresh_token: stored.tokens.refresh_token });
      stored.tokens = { access_token: data.access_token, refresh_token: data.refresh_token,
        expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
      sessions.set(session.sid, stored);
      session.tokens = stored.tokens; session.dirty = true;
      return stored.tokens.access_token;
    })().finally(() => { stored.refreshPromise = null; });
  }
  return stored.refreshPromise;
}
async function apiGet(session, pathname) {
  const token = await freshAccessToken(session);
  const res = await fetch(`${API_BASE}${pathname}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Hevy API ${pathname} failed (${res.status})`);
  return res.json();
}
async function paginate(session, pathname, key, pageSize, maxPages) {
  const rows = [];
  for (let page = 1; page <= maxPages; page++) {
    const data = await apiGet(session, `${pathname}?page=${page}&pageSize=${pageSize}`);
    const batch = data[key] || data.data || [];
    rows.push(...batch);
    const pageCount = data.page_count || data.pageCount;
    if (!batch.length || (pageCount && page >= pageCount)) break;
  }
  return rows;
}
async function handleAnalyze(req, res) {
  const session = getSession(req);
  if (!session) return sendJson(res, 401, { error: 'not_connected' });
  try {
    const [workouts, templates, measurements] = await Promise.all([
      paginate(session, '/workouts', 'workouts', 10, 40),
      paginate(session, '/exercise_templates', 'exercise_templates', 100, 10),
      paginate(session, '/body_measurements', 'body_measurements', 10, 20).catch(() => []),
    ]);
    if (session.dirty) res.setHeader('Set-Cookie', sessionCookie(session));
    sendJson(res, 200, { user: session.user, result: analyze({ workouts, templates, measurements }) });
  } catch (err) {
    sendJson(res, 502, { error: 'hevy_api_error', message: String(err.message || err) });
  }
}
function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const roots = [path.join(__dirname, 'public'), path.join(__dirname, 'src')];
  for (const root of roots) {
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root)) continue;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      return res.end(fs.readFileSync(file));
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found');
}
async function handler(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const routeMap = { '/api/auth-login': '/auth/login', '/api/auth-logout': '/auth/logout',
    '/api/oauth-callback': '/oauth/callback', '/api/healthz': '/healthz' };
  if (routeMap[url.pathname]) url.pathname = routeMap[url.pathname];
  try {
    if (url.pathname === '/healthz') return sendJson(res, 200, { ok: true,
      oauthConfigured: Boolean(CLIENT_ID && CLIENT_SECRET) });
    if (url.pathname === '/auth/login') {
      if (!CLIENT_ID || !CLIENT_SECRET) return redirect(res, '/?error=oauth_not_configured');
      const state = crypto.randomBytes(24).toString('hex');
      const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, state });
      return redirect(res, `${AUTHORIZE_URL}?${q}`,
        { 'Set-Cookie': `cc_state=${seal({ state, exp: Date.now() + 600000 })}; ${cookieFlags(600)}` });
    }
    if (url.pathname === '/oauth/callback') {
      const state = url.searchParams.get('state');
      const code = url.searchParams.get('code');
      if (url.searchParams.get('error')) return redirect(res, '/?error=access_denied');
      const stateCookie = unseal(parseCookies(req).cc_state || '');
      if (!state || !code || !stateCookie || stateCookie.state !== state ||
          stateCookie.exp < Date.now()) return redirect(res, '/?error=invalid_state');
      const data = await tokenRequest({ grant_type: 'authorization_code', code });
      const session = { sid: crypto.randomBytes(32).toString('hex'),
        tokens: { access_token: data.access_token, refresh_token: data.refresh_token,
          expiresAt: Date.now() + (data.expires_in || 3600) * 1000 },
        user: { id: data.user_id, username: data.username, profilePic: data.profile_pic },
        expiresAt: Date.now() + 86400000 };
      sessions.set(session.sid, session);
      return redirect(res, '/?connected=1', { 'Set-Cookie': [
        sessionCookie(session), `cc_state=; ${cookieFlags(0)}`] });
    }
    if (url.pathname === '/auth/logout') {
      const s = getSession(req);
      if (s) sessions.delete(s.sid);
      return redirect(res, '/', { 'Set-Cookie': 'cc_session=; HttpOnly; Path=/; Max-Age=0' });
    }
    if (url.pathname === '/api/me') {
      const s = getSession(req);
      return sendJson(res, 200, { connected: Boolean(s), user: s ? s.user : null,
        oauthConfigured: Boolean(CLIENT_ID && CLIENT_SECRET) });
    }
    if (url.pathname === '/api/analyze') return handleAnalyze(req, res);
    return serveStatic(req, res, url.pathname);
  } catch (err) {
    return sendJson(res, 500, { error: 'server_error', message: String(err.message || err) });
  }
}
const server = http.createServer(handler);
if (require.main === module) {
  server.listen(PORT, () => console.log(`Comeback Compass listening on http://localhost:${PORT}`));
}
handler.server = server; handler.handler = handler;
handler.sessions = sessions; handler.freshAccessToken = freshAccessToken;
module.exports = handler;
