import { describe, it, expect, afterAll } from 'vitest';
import { createServer } from 'node:http';
import { openapi, schema, docsHtml } from '../src/openapi.js';
import { createApp } from '../src/app.js';
import { load } from './helpers.js';

const APP = `#strict
type Item = { id: number, tags: string[], kind: 'a' | 'b', flag?: boolean, meta: unknown, empty?: null };
type NewItem = { title: string, count?: number };

route GET / { return <p>home</p>; }
route GET /health api { return { ok: true }; }

group /api api {
  route GET /items/{id: number} (query: { q?: string, limit: number }, headers: { 'x-key': string }) {
    return { id, query: request.query, key: request.headers['x-key'] };
  }
  route POST /items (json: NewItem) { return json(request.json, 201); }
  route POST /form (form: { name: string }) { return request.form; }
  route GET /items/{slug} { return { slug }; }
}
`;

const servers = [];
afterAll(() => Promise.all(servers.map((s) => new Promise((ok) => s.close(ok)))));
async function start(opts = {}) {
  const { server } = await load(APP);
  const s = createServer(createApp(server._$routes, { log: () => {}, ...opts }));
  servers.push(s);
  await new Promise((ok) => s.listen(0, ok));
  return `http://localhost:${s.address().port}`;
}

describe('openapi', () => {
  it('turns goal.js types into JSON Schema', () => {
    expect(schema(null)).toEqual({});
    expect(schema({ k: 'unknown' })).toEqual({});
    expect(schema({ k: 'string' })).toEqual({ type: 'string' });
    expect(schema({ k: 'lit', v: 'a' })).toEqual({ const: 'a' });
    expect(schema({ k: 'array', of: { k: 'number' } })).toEqual({ type: 'array', items: { type: 'number' } });
    expect(schema({ k: 'union', of: [{ k: 'lit', v: 'a' }, { k: 'null' }] })).toEqual({ anyOf: [{ const: 'a' }, { type: 'null' }] });
    expect(
      schema({
        k: 'object',
        fields: {
          a: { type: { k: 'string' }, optional: false },
          b: { type: { k: 'boolean' }, optional: true },
        },
      }),
    ).toEqual({
      type: 'object',
      properties: { a: { type: 'string' }, b: { type: 'boolean' } },
      required: ['a'],
    });
    expect(schema({ k: 'object', fields: { opt: { type: { k: 'number' }, optional: true } } })).toEqual({
      type: 'object',
      properties: { opt: { type: 'number' } },
    });
  });

  it('builds OpenAPI 3.1 specs from api routes or all routes', () => {
    const routes = [
      { method: 'GET', path: '/' },
      { method: 'POST', path: '/_m/App/save', handler() {} },
      { method: 'GET', path: '/health', api: '/health' },
      {
        method: 'GET',
        path: '/api/items/{id}',
        api: '/api',
        types: { id: 'number' },
        input: {
          query: { k: 'object', fields: { q: { type: { k: 'string' }, optional: true } } },
          headers: { k: 'object', fields: { 'x-key': { type: { k: 'string' }, optional: false } } },
        },
      },
      {
        method: 'POST',
        path: '/api/items',
        api: '/api',
        input: { json: { k: 'object', fields: { title: { type: { k: 'string' }, optional: false } } } },
      },
      {
        method: 'POST',
        path: '/api/form',
        api: '/api',
        input: { form: { k: 'object', fields: { name: { type: { k: 'string' }, optional: false } } } },
      },
      { method: 'GET', path: '/api/tags/{slug}', api: '/api', input: {} },
    ];
    const apiOnly = openapi(routes, { title: 'My API', version: '2.0.0' });
    expect(apiOnly.openapi).toBe('3.1.0');
    expect(apiOnly.info).toEqual({ title: 'My API', version: '2.0.0' });
    expect(Object.keys(apiOnly.paths)).toEqual(['/health', '/api/items/{id}', '/api/items', '/api/form', '/api/tags/{slug}']);
    expect(apiOnly.paths['/api/items/{id}'].get.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'number' } },
      { name: 'q', in: 'query', required: false, schema: { type: 'string' } },
      { name: 'x-key', in: 'header', required: true, schema: { type: 'string' } },
    ]);
    expect(apiOnly.paths['/api/items'].post.requestBody).toEqual({
      required: true,
      content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] } } },
    });
    expect(apiOnly.paths['/api/form'].post.requestBody).toEqual({
      required: true,
      content: { 'application/x-www-form-urlencoded': { schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } } },
    });
    expect(apiOnly.paths['/api/tags/{slug}'].get.parameters).toEqual([{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }]);
    const all = openapi(routes, { include: 'all' });
    expect(Object.keys(all.paths)).toContain('/');
    expect(Object.keys(all.paths)).not.toContain('/_m/App/save');
  });

  it('renders a CSP-compliant docs HTML page', () => {
    const html = docsHtml('/spec.json', { title: 'Test <API>', nonce: 'abc' });
    expect(html).toContain('<title>Test &lt;API&gt;</title>');
    expect(html).toContain('nonce="abc"');
    expect(html).toContain('"/spec.json"');
    expect(html).not.toContain('<style>');
    expect(docsHtml()).toContain('"/_docs/openapi.json"');
  });

  it('serves /_docs and /_docs/openapi.json automatically in dev for api apps, or via config.apiDocs', async () => {
    const devUrl = await start({ dev: true });
    const spec = await (await fetch(devUrl + '/_docs/openapi.json')).json();
    expect(spec.openapi).toBe('3.1.0');
    expect(Object.keys(spec.paths)).toEqual(['/health', '/api/items', '/api/form', '/api/items/{id}', '/api/items/{slug}']);
    const html = await fetch(devUrl + '/_docs');
    expect(html.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const csp = html.headers.get('content-security-policy');
    const nonce = /'nonce-([^']+)'/.exec(csp)[1];
    expect(await html.text()).toContain(`<script type="module" nonce="${nonce}">`);
    expect((await fetch(devUrl + '/unknown')).status).toBe(404);
    // Off in production by default, and respects apiDocs: false in dev
    const prodOff = await start({ dev: false });
    expect((await fetch(prodOff + '/_docs')).status).toBe(404);
    const devOff = await start({ dev: true, config: { apiDocs: false } });
    expect((await fetch(devOff + '/_docs')).status).toBe(404);

    // Custom config.apiDocs in production
    const custom = await start({ config: { csrf: false, apiDocs: { path: '/docs', spec: '/openapi.json', title: 'Custom API', version: '3.0.0', include: 'all' } } });
    expect((await fetch(custom + '/docs', { method: 'POST' })).status).toBe(404);
    const customSpec = await (await fetch(custom + '/openapi.json')).json();
    expect(customSpec.info).toEqual({ title: 'Custom API', version: '3.0.0' });
    expect(Object.keys(customSpec.paths)).toContain('/');
    expect(await (await fetch(custom + '/docs')).text()).toContain('"/openapi.json"');
  });
});
