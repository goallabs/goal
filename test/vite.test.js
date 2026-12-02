import { describe, it, expect, afterAll } from 'vitest';
import { mkdirSync, symlinkSync, writeFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { createServer } from 'vite';
import { goal } from '../src/vite.js';
import { TMP, fakePostcss } from './helpers.js';
import { scopeName } from '../src/style.js';

const dir = join(TMP, `vite${process.pid}`);
const files = {
  'app.goal': "import { Panel } from './ui/Panel.goal';\nroute GET / { return <html><body><Panel /></body></html>; }",
  'ui/Panel.goal':
    "import { Counter } from './Counter.goal';\nimport { save } from './store.goal';\nexport function Panel() { var open = true; var n = 0; return <div onclick={() => (open = !open)}>{if (open) <Counter start={1} />}<button onclick={() => (n = save(n + 1))}>{n}</button></div>; }",
  'ui/Counter.goal': 'export function Counter({ start }) { var n = start; return <b onclick={() => n++}>{n}</b>; }',
  'ui/store.goal': 'export server function save(v) { return v * 10; }',
  'typed/T.goal': '#strict\nimport { U } from "./U.goal";\nexport function T() { return <div><U n={1} /></div>; }\nroute GET /typed { return <main><T /></main>; }',
  'typed/U.goal': '#strict\nexport function U({ n }: { n: number }) { return <b>{n}</b>; }',
  'node_modules/x/skip.goal': 'not goal',
  'notes.txt': 'not a source',
  'public/style.css': 'p {}',
  'env.goal': 'route GET /env { return json(process.env.GOAL_VITE_ENV); }',
  '.env': 'GOAL_VITE_ENV=from .env',
};
rmSync(dir, { recursive: true, force: true });
for (const [f, text] of Object.entries(files)) {
  mkdirSync(join(dir, f, '..'), { recursive: true });
  writeFileSync(join(dir, f), text);
}

const plugin = goal();
const errors = [];
const server = await createServer({
  root: dir,
  configFile: false,
  logLevel: 'silent',
  plugins: [plugin],
  server: { port: 0, hmr: false, watch: null },
  customLogger: { info() {}, warn() {}, warnOnce() {}, error: (m) => errors.push(m), clearScreen() {}, hasErrorLogged: () => false, hasWarned: false },
});
await server.listen();
const url = `http://localhost:${server.httpServer.address().port}`;
afterAll(() => server.close());

describe('the Vite plugin', () => {
  it("answers pages from the app's routes, and serves each component's code as a module", async () => {
    const res = await fetch(url + '/');
    const html = await res.text();
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self' 'nonce-");
    expect(html).toContain('m-c="/ui/Panel.goal.Panel.client.js?v=1"');
    expect(html).toContain('<meta name="goal-events"'); // live updates, as in goal dev
    const panel = await (await fetch(url + '/ui/Panel.goal.Panel.client.js?v=1')).text();
    expect(panel).toContain('/ui/Counter.goal.render.js?v=1'); // renders Counter from its render module
    expect(panel).toContain('_$sf("/_m/ui/store/save"');
    expect(panel).not.toContain('<div'); // compiled, not the source
    const render = await (await fetch(url + '/ui/Counter.goal.render.js?v=1')).text();
    expect(render).toContain('export function Counter(_$p = {}, _$c = _$ctx())');
    for (const source of ['/ui/Panel.goal', '/ui/Panel.GOAL', '/ui/store.goal?raw', '/app.goal?import', '/app.goal%3fraw', '/.env', '/.env.local', '/%5c.env', '/.git/config', '/%00style.css'])
      expect((await fetch(url + source)).status).toBe(404); // the sources and .env stay on the server
    expect((await fetch(url + '/%E0%A4%A')).status).toBe(400);
    expect(await (await fetch(url + '/style.css')).text()).toBe('p {}'); // Vite serves the public folder
    expect(await (await fetch(url + '/typed')).text()).toContain('<b>1</b>'); // #strict files checked against each other
    expect(await (await fetch(url + '/env')).json()).toBe('from .env'); // the app's .env, as goal dev reads it
  });

  it('answers server functions behind the CSRF check', async () => {
    const page = await fetch(url + '/');
    const cookie = page.headers.get('set-cookie').split(';')[0];
    const call = (headers) => fetch(url + '/_m/ui/store/save', { method: 'POST', headers: { 'content-type': 'application/json', cookie, ...headers }, body: '[4]' });
    expect(await (await call({ 'x-csrf-token': cookie.split('=')[1] })).json()).toEqual({ v: 40 });
    expect((await call({})).status).toBe(403);
  });

  it('tells the open pages what changed, and leaves other files to Vite', async () => {
    const res = await fetch(url + '/_goal/hmr');
    const reader = res.body.getReader();
    let text = '';
    const message = async () => {
      for (;;) {
        const m = /data: (.*)\n\n/.exec(text);
        if (m) {
          text = text.slice(m.index + m[0].length);
          return JSON.parse(m[1]);
        }
        text += new TextDecoder().decode((await reader.read()).value);
      }
    };
    expect(plugin.handleHotUpdate({ file: join(dir, 'ui/Counter.goal'), server })).toEqual([]);
    expect(await message()).toEqual({ type: 'update', version: 2 });
    plugin.handleHotUpdate({ file: join(dir, 'public/style.css'), server });
    expect(await message()).toEqual({ type: 'css', version: 3 });
    expect(plugin.handleHotUpdate({ file: join(dir, 'notes.txt'), server })).toBe(undefined);
    expect(plugin.handleHotUpdate({ file: join(dir, 'node_modules/x/a.js'), server })).toBe(undefined);
    reader.cancel();
  });

  it('shows a compile error, and refuses browser code that imports a .goal file', async () => {
    writeFileSync(join(dir, 'ui/Counter.goal'), 'export function Counter() { var n = 1; n = 2; return <b>{n}</b>; }');
    plugin.handleHotUpdate({ file: join(dir, 'ui/Counter.goal'), server });
    const res = await fetch(url + '/');
    expect(res.status).toBe(500);
    expect(await res.text()).toContain('`n` is state: change it in an event handler');
    writeFileSync(join(dir, 'ui/Counter.goal'), files['ui/Counter.goal']);
    plugin.handleHotUpdate({ file: join(dir, 'ui/Counter.goal'), server });
    expect((await fetch(url + '/')).status).toBe(200);
    expect(() => plugin.transform('export function A() { return <p/>; }', join(dir, 'ui/A.goal'), {})).toThrow("browser code can't import the .goal file ui/A.goal");
    expect(plugin.transform('const x = 1;', join(dir, 'a.js'))).toBe(undefined);
    expect(plugin.load(join(dir, 'a.js'))).toBe(undefined);
    expect(plugin.resolveId(join(dir, 'ui/Panel.goal.Panel.client.js'))).toBe(join(dir, 'ui/Panel.goal.Panel.client.js')); // already a path
    expect(plugin.resolveId('./x.js')).toBe(undefined);
  });

  it("runs the stylesheets in public/ through the app's PostCSS, and tells the pages they change with the code", async () => {
    fakePostcss(dir);
    writeFileSync(join(dir, 'postcss.config.js'), 'export default { plugins: { mark: {} } };');
    const res = await fetch(url + '/style.css?v=2');
    expect(res.headers.get('content-type')).toBe('text/css; charset=utf-8');
    expect(await res.text()).toBe('p {}/* {} map style.css */');
    expect((await fetch(url + '/missing.css')).status).toBe(404);
    writeFileSync(join(dir, 'secret.css'), 'secret{}');
    symlinkSync(join(dir, 'secret.css'), join(dir, 'public/escape.css'));
    expect((await fetch(url + '/escape.css')).status).not.toBe(200);
    const outside = await new Promise((ok) => request(url + '/../app.goal.css', (r) => ok(r.statusCode)).end()); // not out of public/
    expect(outside).not.toBe(200);
    const events = await fetch(url + '/_goal/hmr');
    const reader = events.body.getReader();
    let text = '';
    plugin.handleHotUpdate({ file: join(dir, 'ui/Counter.goal'), server });
    while ((text.match(/data: /g) ?? []).length < 2) text += new TextDecoder().decode((await reader.read()).value);
    expect(text.match(/"type":"\w+"/g)).toEqual(['"type":"update"', '"type":"css"']);
    reader.cancel();
    writeFileSync(join(dir, 'postcss.config.js'), 'export default { plugins: [() => { throw new Error("bad css"); }] };');
    expect((await fetch(url + '/style.css')).status).toBe(500); // Vite shows the error
    rmSync(join(dir, 'postcss.config.js'));
  });

  it('links one stylesheet of the style blocks, through PostCSS, and tells the pages it changes with the code', async () => {
    writeFileSync(join(dir, 'styled.goal'), 'style {\n  p { margin: 0 }\n}\nroute GET /styled { return <html><head></head><body><p>s</p></body></html>; }');
    const g = scopeName('styled.goal');
    expect(await (await fetch(url + '/styled')).text()).toMatch(new RegExp(`<link rel="stylesheet" href="/_goal/style.css\\?v=\\d+"></head><body ${g}><p ${g}>s</p>`));
    const res = await fetch(url + '/_goal/style.css?v=1');
    expect(res.headers.get('content-type')).toBe('text/css; charset=utf-8');
    expect(await res.text()).toBe(`/* styled.goal */\np:where([${g}]) { margin: 0 }\n`);
    const events = await fetch(url + '/_goal/hmr');
    const reader = events.body.getReader();
    let text = '';
    plugin.handleHotUpdate({ file: join(dir, 'styled.goal'), server });
    while ((text.match(/data: /g) ?? []).length < 2) text += new TextDecoder().decode((await reader.read()).value);
    expect(text.match(/"type":"\w+"/g)).toEqual(['"type":"update"', '"type":"css"']);
    fakePostcss(dir);
    writeFileSync(join(dir, 'postcss.config.js'), 'export default { plugins: { mark: {} } };');
    expect(await (await fetch(url + '/_goal/style.css')).text()).toBe(`/* styled.goal */\np:where([${g}]) { margin: 0 }\n/* {} map style.css */`);
    writeFileSync(join(dir, 'postcss.config.js'), 'export default { plugins: [() => { throw new Error("bad css"); }] };');
    const bad = await fetch(url + '/_goal/style.css');
    expect([bad.status, await bad.text()]).toEqual([500, 'bad css']);
    rmSync(join(dir, 'postcss.config.js'));
    rmSync(join(dir, 'styled.goal')); // gone: no more stylesheet, and an update doesn't say it changed
    server.moduleGraph.invalidateAll();
    expect(await (await fetch(url + '/')).text()).not.toContain('/_goal/style.css');
    plugin.handleHotUpdate({ file: join(dir, 'ui/Counter.goal'), server });
    text = '';
    while (!text.includes('data: ')) text += new TextDecoder().decode((await reader.read()).value);
    expect(text.match(/"type":"\w+"/g)).toEqual(['"type":"update"']);
    reader.cancel();
  });

  it("works without a .env", () => {
    const other = join(TMP, `vite-noenv${process.pid}`);
    mkdirSync(other, { recursive: true });
    goal().configResolved({ root: other });
  });

  it('logs what fails in a route', async () => {
    writeFileSync(join(dir, 'boom.goal'), 'route GET /boom { throw new Error("boom"); }');
    plugin.handleHotUpdate({ file: join(dir, 'boom.goal'), server });
    expect((await fetch(url + '/boom')).status).toBe(500);
    expect(errors.join('\n')).toContain('Error: boom');
  });

  it('resolves cross-file #strict type aliases and guards circular imports', async () => {
    writeFileSync(join(dir, 'types.goal'), '#strict\nexport type Item = { name: string };\n');
    writeFileSync(join(dir, 'Card.goal'), "#strict\nimport { Item } from './types.goal';\nimport { Top } from './entry.goal';\ntype Box = { item: Item };\nexport function Card({ box }: { box: Box }) { return <p>{box.item.name}</p>; }\n");
    writeFileSync(join(dir, 'entry.goal'), "#strict\nimport { Item } from './types.goal';\nimport { Card } from './Card.goal';\nexport function Top() { return <b />; }\nroute GET /typed { const it: Item = { name: 'ok' }; return <Card box={{ item: it }} />; }\n");
    plugin.handleHotUpdate({ file: join(dir, 'entry.goal'), server });
    const res = await fetch(url + '/typed');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('ok');
  });
});
