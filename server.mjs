import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { createStore } from './lib/supabase.mjs';
import { memoryStore } from './lib/demo-store.mjs';
import { AppError, dateRange, leadInput, isUuid, statuses, csvCell } from './lib/validation.mjs';
import { notifyTelegram } from './lib/telegram.mjs';

const base = path.dirname(fileURLToPath(import.meta.url));
const assets = new Map([
  ['/', ['public/index.html', 'text/html; charset=utf-8']], ['/index.html', ['public/index.html', 'text/html; charset=utf-8']],
  ['/app.css', ['public/app.css', 'text/css; charset=utf-8']], ['/app.js', ['public/app.js', 'text/javascript; charset=utf-8']],
  ['/notifications.js', ['public/notifications.js', 'text/javascript; charset=utf-8']],
  ['/assets/veromed-logo.svg', ['public/assets/veromed-logo.svg', 'image/svg+xml']], ['/assets/fonts.css', ['public/assets/fonts.css', 'text/css; charset=utf-8']],
  ...Array.from({ length: 5 }, (_, i) => [`/assets/montserrat-${i}.woff2`, [`public/assets/montserrat-${i}.woff2`, 'font/woff2']]),
]);
const secureHeaders = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); response.end(JSON.stringify(body));
}
async function readJson(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) throw new AppError(415, 'Очікується JSON.');
  if (Number(request.headers['content-length'] || 0) > 16384) throw new AppError(413, 'Завеликий запит.');
  const buffer = await new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    const cleanup = () => { clearTimeout(timer); request.off('data', data); request.off('end', end); request.off('error', error); request.off('aborted', error); };
    const fail = reason => { cleanup(); request.pause(); reject(reason); };
    const data = chunk => { size += chunk.length; if (size > 16384) return fail(new AppError(413, 'Завеликий запит.')); chunks.push(chunk); };
    const end = () => { cleanup(); resolve(Buffer.concat(chunks, size)); };
    const error = () => fail(new AppError(400, 'Запит перервано.'));
    const timer = setTimeout(() => fail(new AppError(408, 'Час очікування минув.')), 8000); timer.unref();
    request.on('data', data); request.on('end', end); request.on('error', error); request.on('aborted', error);
  });
  try { return JSON.parse(buffer.toString('utf8')); } catch { throw new AppError(400, 'Некоректний запит.'); }
}
export function createCrmServer({ env = process.env, store: suppliedStore, send = fetch, demo = false } = {}) {
  const production = env.NODE_ENV === 'production' || Boolean(env.RENDER_EXTERNAL_URL);
  if (demo && production) throw new Error('Demo mode is local only.');
  const store = suppliedStore || (demo ? memoryStore(true) : createStore(env, send));
  const username = env.CRM_USERNAME || '';
  if (!demo && (!username || !env.CRM_PASSWORD || env.CRM_PASSWORD.length < 12)) throw new Error('Set CRM_USERNAME and a CRM_PASSWORD of at least 12 characters.');
  const originValue = env.PUBLIC_BASE_URL || env.RENDER_EXTERNAL_URL;
  let fixedOrigin;
  if (originValue) {
    const parsed = new URL(originValue);
    if (parsed.username || parsed.password || parsed.search || parsed.hash || !['','/'].includes(parsed.pathname) || !['http:','https:'].includes(parsed.protocol) || (production && parsed.protocol !== 'https:')) throw new Error('Invalid public CRM origin.');
    fixedOrigin = parsed.origin;
  }
  if (production && !fixedOrigin) throw new Error('Set PUBLIC_BASE_URL or RENDER_EXTERNAL_URL.');
  const salt = randomBytes(16), passwordHash = scryptSync(env.CRM_PASSWORD || '', salt, 32);
  const sessions = new Map(); let failures = { start: Date.now(), count: 0 };
  const server = http.createServer({ maxHeaderSize: 16384 }, async (request, response) => {
    for (const [name, value] of Object.entries(secureHeaders)) response.setHeader(name, value);
    const url = new URL(request.url || '/', 'http://internal');
    const method = request.method || 'GET', route = url.pathname;
    const origin = request.headers.origin;
    const port = server.address()?.port;
    const validOrigin = fixedOrigin ? origin === fixedOrigin : [`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin);
    for (const [token, session] of sessions) if (session.expires <= Date.now()) sessions.delete(token);
    const token = (request.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('veromed_session='))?.slice(16);
    const session = token && sessions.get(token);
    const authenticated = demo || Boolean(session);
    const setCookie = (value, age) => response.setHeader('Set-Cookie', `veromed_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${production ? '; Secure' : ''}`);
    try {
      if (route === '/healthz' && ['GET','HEAD'].includes(method)) { response.writeHead(200, { 'Content-Type': 'text/plain' }); return response.end(method === 'HEAD' ? undefined : 'ok'); }
      if (assets.has(route) && ['GET','HEAD'].includes(method)) {
        const [file, contentType] = assets.get(route), contents = await readFile(path.join(base, file));
        response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': contents.length }); return response.end(method === 'HEAD' ? undefined : contents);
      }
      if (!route.startsWith('/api/')) throw new AppError(404, 'Не знайдено.');
      if (!['GET','HEAD'].includes(method) && !validOrigin) throw new AppError(403, 'Недозволене джерело запиту. Оновіть сторінку.');
      if (route === '/api/session' && method === 'GET') return json(response, 200, { authenticated, demo, username: authenticated ? (demo ? 'Демо' : username) : null });
      if (route === '/api/login' && method === 'POST') {
        if (demo) return json(response, 200, { ok: true });
        if (Date.now() - failures.start > 900000) failures = { start: Date.now(), count: 0 };
        if (failures.count >= 12) { response.setHeader('Retry-After', '900'); throw new AppError(429, 'Забагато спроб входу. Спробуйте через 15 хвилин.'); }
        const input = await readJson(request); failures.count++;
        const candidate = typeof input?.password === 'string' && input.password.length <= 256 ? input.password : '';
        const match = timingSafeEqual(passwordHash, scryptSync(candidate, salt, 32));
        if (!match || input?.username !== username) throw new AppError(401, 'Неправильний логін або пароль.');
        if (sessions.size >= 100) sessions.delete(sessions.keys().next().value);
        const fresh = randomBytes(32).toString('hex'); sessions.set(fresh, { expires: Date.now() + 43200000 }); failures.count = 0;
        setCookie(fresh, 43200); return json(response, 200, { ok: true });
      }
      if (!authenticated) throw new AppError(401, 'Увійдіть, щоб переглянути заявки.');
      if (route === '/api/logout' && method === 'POST') { sessions.delete(token); setCookie('', 0); return json(response, 200, { ok: true }); }
      if (route === '/api/lead-count' && method === 'GET') return json(response, 200, { total: await store.count() });
      if (route === '/api/leads' && method === 'GET') {
        const range = dateRange(url.searchParams), status = url.searchParams.get('status') || '', q = (url.searchParams.get('q') || '').trim();
        const page = Number(url.searchParams.get('page') || 1);
        if ((status && !Object.hasOwn(statuses, status)) || q.length > 80 || !Number.isSafeInteger(page) || page < 1 || page > 10000) throw new AppError(400, 'Перевірте фільтри.');
        return json(response, 200, await store.list({ ...range, status, q, offset: (page - 1) * 25, limit: 25 }));
      }
      if (route === '/api/stats' && method === 'GET') return json(response, 200, { days: await store.stats(dateRange(url.searchParams)) });
      if (route === '/api/leads' && method === 'POST') {
        const input = leadInput(await readJson(request));
        const saved = await store.insert({ ...input, id: randomUUID(), source: 'manual', telegram_state: 'not_required' });
        return json(response, 201, { lead: saved });
      }
      const match = route.match(/^\/api\/leads\/([^/]+)(\/notify)?$/);
      if (match && isUuid(match[1])) {
        const id = match[1];
        if (method === 'GET' && !match[2]) { const lead = await store.get(id); if (!lead) throw new AppError(404, 'Заявку не знайдено.'); return json(response, 200, { lead }); }
        if (method === 'PATCH' && !match[2]) return json(response, 200, { lead: await store.update(id, leadInput(await readJson(request), true)) });
        if (method === 'POST' && match[2]) {
          if (!await store.get(id)) throw new AppError(404, 'Заявку не знайдено.');
          const state = demo ? 'sent' : await notifyTelegram(store, id, env, send, true);
          if (demo) await store.setTelegram(id, 'sent');
          if (state === 'unconfigured') throw new AppError(503, 'Для повторного надсилання додайте Telegram-змінні до сервісу CRM.');
          return json(response, 200, { state, lead: await store.get(id) });
        }
      }
      if (route === '/api/export' && method === 'GET') {
        const range = dateRange(url.searchParams), records = [];
        for (let offset = 0; ; offset += 500) {
          const result = await store.list({ ...range, offset, limit: 500 });
          if (result.total > 10000) throw new AppError(413, 'Звузьте період: експорт містить понад 10 000 заявок.');
          records.push(...result.leads); if (records.length >= result.total || !result.leads.length) break;
        }
        const rows = [['Дата заявки (Київ)','Ім’я','Телефон','Статус','Прийом (Київ)','Коментар','Джерело'], ...records.map(r => [new Date(r.created_at).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' }), r.name, r.phone, statuses[r.status], r.appointment_local || '', r.notes, r.source === 'website' ? 'Сайт' : 'Вручну'])];
        response.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="veromed-${range.from}-${range.to}.csv"` });
        return response.end('\uFEFF' + rows.map(row => row.map(csvCell).join(';')).join('\r\n'));
      }
      throw new AppError(404, 'Не знайдено.');
    } catch (error) {
      if (response.headersSent || response.destroyed) return response.destroy();
      if (!request.complete) response.setHeader('Connection', 'close');
      json(response, error instanceof AppError ? error.status : 500, { ok: false, message: error instanceof AppError ? error.message : 'Не вдалося виконати дію. Спробуйте ще раз.' });
    }
  });
  server.requestTimeout = 12000; server.headersTimeout = 8000; server.keepAliveTimeout = 5000;
  server.setTimeout(20000, socket => socket.destroy());
  return server;
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const demo = process.argv.includes('--demo'), port = Number(process.env.PORT || 3100);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.');
  createCrmServer({ demo }).listen(port, demo ? '127.0.0.1' : '0.0.0.0', () => console.log(`VeroMed CRM${demo ? ' (demo)' : ''}: http://localhost:${port}`));
}
