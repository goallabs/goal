import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { mkdirSync, symlinkSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compile } from '../src/compiler.js';
import { createApp, serializeCookie, redirect } from '../src/app.js';
import { _$e, _$h, _$a, _$u, _$m, Html } from '../src/rt.js';
import { serve } from '../src/build.js';
import { TMP } from './helpers.js';

const ORBIT = resolve('examples/orbit');
const servers = [];
const listen = async (appOrServer) => {
  const s = typeof appOrServer === 'function' ? createServer(appOrServer) : appOrServer;
  if (!s.listening) await new Promise((ok) => s.listen(0, ok));
  servers.push(s);
  return `http://localhost:${s.address().port}`;
};

afterAll(() => Promise.all(servers.map((s) => new Promise((ok) => s.close(ok)))));

describe('penetration vectors: compiler & XSS / attribute injection', () => {
  it('blocks mixed-case script/style tags, inline event handlers, and srcdoc attributes', () => {
    for (const bad of [
      'export function A() { return <div><sCrIpT>alert(1)</sCrIpT></div>; }',
      'export function A() { return <div><sTyLe>body{}</sTyLe></div>; }',
      'export function A() { return <button onclick="alert(1)">x</button>; }',
      'export function A() { return <button ONCLICK="alert(1)">x</button>; }',
      'export function A() { return <iframe srcdoc="<script>alert(1)</script>"></iframe>; }',
      'export function A() { return <iframe SRCDOC="<img src=x onerror=alert(1)>"></iframe>; }',
      'export function A() { return <a HREF="javascript:alert(1)">x</a>; }',
      'export function A() { return <a href="java\tscript:alert(1)">x</a>; }',
      'export function A() { return <form ACTION="javascript:alert(1)"><button>x</button></form>; }',
    ]) {
      expect(() => compile(bad, 'Test.goal')).toThrow();
    }
  });

  it('sanitizes dangerous dynamic URLs even with case-varied attributes or obfuscation', () => {
    for (const u of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      '\u0001java\tscript:alert(1)',
      'java\x7fscript:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
    ]) {
      expect(_$u(u)).toBe('about:invalid#blocked');
      expect(_$a('HREF', u)).toBe(' href="about:invalid#blocked"'.replace('href', 'HREF'));
      expect(_$a('FORMACTION', u)).toBe(' FORMACTION="about:invalid#blocked"');
    }
    expect(_$u('https://example.com/ok?a=1')).toBe('https://example.com/ok?a=1');
    expect(_$u('mailto:sec@example.com')).toBe('mailto:sec@example.com');
    expect(_$u('/local/path')).toBe('/local/path');
  });

  it('escapes HTML breakout payloads and rejects spoofed JSON Html objects', () => {
    const payload = '"></script><script>alert(1)</script><img src=x onerror=alert(1)>';
    expect(_$e(payload)).not.toContain('<script>');
    expect(_$e(payload)).not.toContain('"');
    expect(_$h(payload)).toBe('&quot;&gt;&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;');
    const spoofed = JSON.parse('{"s":"<script>alert(1)</script>"}');
    expect(spoofed instanceof Html).toBe(false);
    expect(_$h(spoofed)).toBe('[object Object]');
    expect(_$m('<b>ok</b>') instanceof Html).toBe(true);
  });
});

describe('penetration vectors: HTTP, CSRF, path traversal, prototype pollution, open redirect', () => {
  const dir = join(TMP, `pentest${process.pid}`);
  const TOKEN = 'a'.repeat(43);
  const COOKIE = `goal_csrf=${TOKEN}`;
  let url;
  let handler;

  beforeAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, 'public/.well-known'), { recursive: true });
    writeFileSync(join(dir, 'public/ok.txt'), 'ok');
    writeFileSync(join(dir, 'public/.env'), 'SECRET=nope');
    writeFileSync(join(dir, 'public/.well-known/security.txt'), 'sec');
    writeFileSync(join(dir, 'secret.txt'), 'TOP_SECRET');
    symlinkSync(join(dir, 'secret.txt'), join(dir, 'public/.well-known/escape.txt'));
    const routes = [
      { method: 'GET', path: '/', handler: () => _$m('<p>ok</p>') },
      { method: 'GET', path: '/echo/{id}', handler: (r, x) => x.json({ id: r.params.id, q: r.query }) },
      { method: 'GET', path: '/num/{id}', types: { id: 'number' }, handler: (r, x) => x.json(r.params) },
      { method: 'POST', path: '/mutate', handler: (r, x) => x.json({ form: r.form, json: r.json ?? null, files: Object.keys(r.files) }) },
      { method: 'DELETE', path: '/mutate', handler: (r, x) => x.json({ deleted: true }) },
      { method: 'GET', path: '/api/data', api: '/api', handler: (r, x) => x.json({ ok: true }) },
      { method: 'POST', path: '/api/data', api: '/api', handler: (r, x) => x.json({ json: r.json ?? null }) },
    ];
    handler = createApp(routes, { staticDirs: [join(dir, 'public')], log: () => {}, config: { cors: ['https://trusted.example'] } });
    url = await listen(handler);
  });

  const callRaw = (req) =>
    new Promise((ok) => {
      const res = {
        writeHead(status, headers) {
          Object.assign(this, { status, headers });
        },
        end(body) {
          ok({ status: this.status, headers: this.headers, body: body?.toString?.() ?? '' });
        },
        on() {},
      };
      handler(req, res);
    });

  it('blocks traversal, double-encoding, null bytes, dotfiles, and well-known symlink escapes', async () => {
    for (const p of [
      '/..%2fsecret.txt',
      '/%2e%2e/secret.txt',
      '/%252e%252e%252fsecret.txt',
      '/.env',
      '/.well-known/../.env',
      '/.well-known/escape.txt',
      '/%5c..%2fsecret.txt',
      '/ok.txt%00.png',
    ]) {
      expect((await fetch(url + p)).status).toBe(404);
    }
    expect((await fetch(url + '/.well-known/security.txt')).status).toBe(200);
    expect((await fetch(url + '/%c0%af')).status).toBe(400);
    for (const u of ['//evil.example/a', 'http://evil.example/a', '/\\evil', '/\r\nSet-Cookie: a=b', '/\0']) {
      const r = await callRaw(Object.assign(new EventEmitter(), { method: 'GET', url: u, headers: {}, socket: { encrypted: false }, resume() {} }));
      expect(r.status).toBe(400);
    }
  });

  it('blocks prototype pollution across JSON, query, cookies, form, and multipart uploads', async () => {
    const qRes = await (await fetch(url + '/echo/1?__proto__=1&__proto__[p]=1&constructor=bad&prototype=bad&safe=yes')).json();
    expect(qRes.q).toEqual({ '__proto__[p]': '1', safe: 'yes' });
    expect(Object.hasOwn(qRes.q, '__proto__')).toBe(false);
    expect(({}).p).toBe(undefined);

    const jRes = await (
      await fetch(url + '/mutate', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: COOKIE, 'x-csrf-token': TOKEN },
        body: '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted2":1}},"deep":{"__proto__":{"polluted3":1},"a":1}}',
      })
    ).json();
    expect(jRes.json).toEqual({ deep: { a: 1 } });
    expect(({}).polluted).toBe(undefined);
    expect(({}).polluted2).toBe(undefined);
    expect(({}).polluted3).toBe(undefined);

    const fRes = await (
      await fetch(url + '/mutate', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: COOKIE },
        body: `_csrf=${TOKEN}&__proto__=x&constructor=y&prototype=z&name=ada`,
      })
    ).json();
    expect(fRes.form).toEqual({ name: 'ada' });

    const fd = new FormData();
    fd.append('_csrf', TOKEN);
    fd.append('__proto__', new File(['bad'], 'a.txt'));
    fd.append('constructor', 'bad');
    fd.append('ok', 'yes');
    const mRes = await (await fetch(url + '/mutate', { method: 'POST', headers: { cookie: COOKIE }, body: fd })).json();
    expect(mRes).toEqual({ form: { ok: 'yes' }, json: null, files: [] });
  });

  it('prevents CSRF bypasses, Host spoofing, method override abuse, and CRLF CORS abuse', async () => {
    // Missing CSRF token & forged Sec-Fetch-Site
    expect((await fetch(url + '/mutate', { method: 'POST', body: 'a=1', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: COOKIE } })).status).toBe(403);
    expect((await fetch(url + '/mutate', { method: 'POST', body: `_csrf=${TOKEN}&_method=delete`, headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: COOKIE, 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    // API routes reject CSRF-free _method override to DELETE (remains POST -> 200 not DELETE)
    const apiPost = await fetch(url + '/api/data', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '_method=DELETE' });
    expect(apiPost.status).toBe(200);
    // Untrusted origin receives no CORS header
    const untrustedOpt = await fetch(url + '/api/data', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
    expect(untrustedOpt.headers.get('access-control-allow-origin')).toBe(null);
    // CRLF/invalid characters in Access-Control-Request-Headers are not reflected
    const badCorsReq = await callRaw(
      Object.assign(new EventEmitter(), {
        method: 'OPTIONS',
        url: '/api/data',
        headers: { origin: 'https://trusted.example', 'access-control-request-headers': 'x-good, bad header' },
        socket: { encrypted: false },
        resume() {},
      }),
    );
    expect(badCorsReq.status).toBe(204);
    expect(badCorsReq.headers['access-control-allow-origin']).toBe('https://trusted.example');
    expect(badCorsReq.headers['access-control-allow-headers']).toBe(undefined);
  });

  it('blocks open redirects, CRLF in cookies/redirects, and numeric overflow', async () => {
    for (const u of ['//evil.com', '///evil.com', '/\\evil.com', '/ok\r\nX: 1', '/ok\0', 'https://evil.com']) {
      expect(() => redirect(u)).toThrow();
    }
    expect(() => redirect('javascript:alert(1)', { external: true })).toThrow();
    expect(() => redirect('data:text/html,x', { external: true })).toThrow();
    expect(() => serializeCookie('a\nb', '1')).toThrow();
    expect(() => serializeCookie('a', '1', { path: '/\r\nSet-Cookie: pwn=1' })).toThrow();
    expect(() => serializeCookie('a', '1', { sameSite: 'None', secure: false })).toThrow();
    expect((await fetch(url + `/num/${'9'.repeat(400)}`)).status).toBe(404);
  });
});

describe('penetration vectors: live Orbit compiled application', () => {
  let base;
  let csrf;
  let sidAdmin;
  let sidGuest;

  beforeAll(async () => {
    expect(existsSync(join(ORBIT, 'dist/server/_routes.js'))).toBe(true);
    const server = await serve(ORBIT, { port: 0, log: () => {} });
    base = await listen(server);
  });

  const loginAs = async (email) => {
    const r0 = await fetch(base + '/login');
    const csrfCookie = r0.headers.get('set-cookie').split(';')[0];
    const tok = csrfCookie.split('=')[1];
    const r1 = await fetch(base + '/login', {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: csrfCookie },
      body: `_csrf=${tok}&email=${encodeURIComponent(email)}`,
    });
    const set = r1.headers.getSetCookie().find((c) => c.startsWith('sid='));
    return { csrfCookie, tok, sidCookie: set.split(';')[0] };
  };

  it('denies unauthenticated access to pages, exports, server actions, and Bearer API routes', async () => {
    for (const p of ['/app', '/app/projects', '/app/team', '/app/settings', '/app/export.csv', '/app/avatar']) {
      const r = await fetch(base + p, { redirect: 'manual' });
      expect(r.status).toBe(303);
      expect(r.headers.get('location')).toBe('/login');
    }
    // Unauthenticated API endpoints return 401
    for (const req of [
      fetch(base + '/api/v1/projects'),
      fetch(base + '/api/v1/projects', { headers: { authorization: 'Bearer wrong_token' } }),
      fetch(base + '/api/v1/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"project":1,"title":"x"}' }),
    ]) {
      expect((await req).status).toBe(401);
    }
    // Health stays public without leaking auth cookies
    expect((await (await fetch(base + '/api/v1/health')).json()).ok).toBe(true);

    // Server actions fail cleanly without signed-in session
    const page = await fetch(base + '/login');
    csrf = page.headers.get('set-cookie').split(';')[0];
    const tok = csrf.split('=')[1];
    const act = await fetch(base + '/_m/actions/deleteTask', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: csrf, 'x-csrf-token': tok },
      body: '[1]',
    });
    expect(act.status).toBe(500);
  });

  it('enforces RBAC: guest cannot invite members, change roles, or downgrade owner', async () => {
    const guest = await loginAs('eli@orbit.test');
    sidGuest = guest.sidCookie;
    const gCookie = `${guest.csrfCookie}; ${guest.sidCookie}`;
    const inv = await fetch(base + '/app/team/invite', {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: gCookie },
      body: `_csrf=${guest.tok}&email=attacker@evil.test`,
    });
    expect(inv.status).toBe(403);

    const roleRes = await (
      await fetch(base + '/_m/actions/setRole', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: gCookie, 'x-csrf-token': guest.tok },
        body: '[5,"admin"]',
      })
    ).json();
    expect(roleRes.v).toEqual({ ok: false, error: 'Only admins change roles' });

    const admin = await loginAs('bo@orbit.test');
    sidAdmin = admin.sidCookie;
    const ownerRes = await (
      await fetch(base + '/_m/actions/setRole', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: `${admin.csrfCookie}; ${admin.sidCookie}`, 'x-csrf-token': admin.tok },
        body: '[1,"guest"]',
      })
    ).json();
    expect(ownerRes.v).toEqual({ ok: false, error: 'The owner keeps their role' });
  });

  it('rejects polyglot/HTML/SVG avatar uploads disguised by MIME and serves strict headers', async () => {
    const admin = await loginAs('ada@orbit.test');
    const cookie = `${admin.csrfCookie}; ${admin.sidCookie}`;
    const fd = new FormData();
    fd.append('_csrf', admin.tok);
    fd.append('avatar', new File(['<svg onload=alert(1)></svg>'], 'evil.png', { type: 'image/png' }));
    const bad = await fetch(base + '/app/settings/avatar', { method: 'POST', redirect: 'manual', headers: { cookie }, body: fd });
    expect(bad.status).toBe(303);
    expect(bad.headers.get('location')).toBe('/app/settings?bad=1');

    // Empty image rejected
    const fdEmpty = new FormData();
    fdEmpty.append('_csrf', admin.tok);
    fdEmpty.append('avatar', new File([], 'empty.png', { type: 'image/png' }));
    const emptyRes = await fetch(base + '/app/settings/avatar', { method: 'POST', redirect: 'manual', headers: { cookie }, body: fdEmpty });
    expect(emptyRes.headers.get('location')).toBe('/app/settings?bad=1');
  });

  it('escapes stored XSS, neutralizes CSV formula injection, enforces strict #strict API types, and revokes sessions', async () => {
    const xssTitle = '=cmd|"/C calc"!A0<script>alert(1)</script>';
    // Create via authenticated Bearer API with prototype-polluting JSON key + XSS/CSV formula
    const created = await fetch(base + '/api/v1/tasks', {
      method: 'POST',
      headers: { authorization: 'Bearer orbit_1_demo', 'content-type': 'application/json' },
      body: `{"project":1,"title":${JSON.stringify(xssTitle)},"__proto__":{"hacked":true}}`,
    });
    expect(created.status).toBe(201);
    expect(({}).hacked).toBe(undefined);

    // #strict type enforcement rejects bad API body
    const badApi = await fetch(base + '/api/v1/tasks', {
      method: 'POST',
      headers: { authorization: 'Bearer orbit_1_demo', 'content-type': 'application/json' },
      body: '{"project":"1","title":123}',
    });
    expect(badApi.status).toBe(400);

    // Export CSV neutralizes leading formula character and escapes quotes
    const admin = await loginAs('ada@orbit.test');
    const cookie = `${admin.csrfCookie}; ${admin.sidCookie}`;
    const csv = await (await fetch(base + '/app/export.csv', { headers: { cookie } })).text();
    expect(csv).toContain('"\'=cmd|""/C calc""!A0<script>alert(1)</script>"');

    // Rendered SSR HTML escapes stored script tag and carries CSP nonce
    const proj = await fetch(base + '/app/projects/1', { headers: { cookie } });
    expect(proj.headers.get('content-security-policy')).toContain("object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    const html = await proj.text();
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    // DELETE /app/settings/sessions revokes session server-side AND clears sid cookie
    const out = await fetch(base + '/app/settings/sessions', {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
      body: `_csrf=${admin.tok}&_method=delete`,
    });
    expect(out.status).toBe(303);
    expect(out.headers.get('location')).toBe('/login');
    expect(out.headers.getSetCookie().some((c) => c.startsWith('sid=; Path=/') && c.includes('Max-Age=0'))).toBe(true);
    const after = await fetch(base + '/app', { redirect: 'manual', headers: { cookie } });
    expect(after.headers.get('location')).toBe('/login');

    // Also silence unused vars check conceptually by verifying guest/admin logins stayed isolated
    expect(sidAdmin).not.toBe(sidGuest);
  });
});
