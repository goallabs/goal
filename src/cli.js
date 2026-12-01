// goal build [app] | goal start [app] [--port N] | goal dev [app] [--port N] | goal check [app]
// | goal add [tool] [app] | goal create [app] [--template name] [--db drizzle|prisma] [--tailwind]

import { build, serve, dev, check } from './build.js';
import { add } from './add.js';
import { create } from './create.js';

const USAGE =
  'usage: goal build|start|dev|check [app folder] [--port 5648]\n       goal add [tool] [app folder]\n       goal create [app folder] [--template starter|notes|api|minimal] [--db none|drizzle|prisma] [--tailwind]';

function takeVal(rest, names) {
  for (const flag of names) {
    const i = rest.indexOf(flag);
    if (i >= 0) return rest.splice(i, 2)[1];
  }
}

function takeFlag(rest, names) {
  let hit = false;
  for (const flag of names) {
    const i = rest.indexOf(flag);
    if (i >= 0) {
      rest.splice(i, 1);
      hit = true;
    }
  }
  return hit;
}

/** The command, the app's folder (the current one by default), the port (5648 by default), and subcommand options. */
export function args(argv) {
  const [cmd, ...rest] = argv;
  const i = rest.indexOf('--port');
  const port = i < 0 ? 5648 : Number(rest.splice(i, 2)[1]);
  if (cmd === 'create') {
    const template = takeVal(rest, ['--template', '-t']);
    const db = takeVal(rest, ['--db']);
    const tailwind = takeFlag(rest, ['--tailwind']) ? true : takeFlag(rest, ['--no-tailwind']) ? false : undefined;
    const yes = takeFlag(rest, ['--yes', '-y']) || undefined;
    const install = takeFlag(rest, ['--no-install']) ? false : undefined;
    const list = takeFlag(rest, ['--list', '-l']) || undefined;
    return { cmd, app: rest[0], port, template, db, tailwind, yes, install, list };
  }
  const tool = cmd === 'add' ? rest.shift() : undefined;
  return { cmd, app: rest[0] ?? '.', port, tool };
}

export async function main(argv, log = console.log, opts = {}) {
  const { cmd, app, port, tool, ...createOpts } = args(argv);
  if (cmd === 'create') {
    try {
      await create(app, { ...createOpts, log, ...opts });
      return 0;
    } catch (e) {
      log(e.format?.() ?? e.message);
      return 1;
    }
  }
  if (cmd === 'add') {
    try {
      await add(app, tool, { log, ...opts });
      return 0;
    } catch (e) {
      log(e.format?.() ?? e.message);
      return 1;
    }
  }
  if (cmd === 'build') {
    try {
      const r = await build(app);
      for (const route of r.routes) log(route);
      for (const c of r.chunks) log(`${c.url}  ${c.bytes} B, ${c.gzip} B gzipped`);
      if (r.styles) log(`${r.styles.url.split('?')[0]}  ${r.styles.bytes} B, ${r.styles.gzip} B gzipped (the style blocks)`);
      log(`loader  ${r.loader} B gzipped, inline`);
      return 0;
    } catch (e) {
      log(e.format?.() ?? e.message);
      return 1;
    }
  }
  if (cmd === 'check') {
    try {
      const errors = check(app);
      for (const e of errors) log(e);
      log(errors.length ? `${errors.length} file${errors.length === 1 ? '' : 's'} with errors` : 'no errors');
      return errors.length ? 1 : 0;
    } catch (e) {
      log(e.message); // a file that doesn't parse
      return 1;
    }
  }
  if (cmd === 'start' || cmd === 'dev') {
    const server = await (cmd === 'dev' ? dev(app, { port, log }) : serve(app, { port }));
    log(`http://localhost:${server.address().port}`);
    return server;
  }
  log(USAGE);
  return 1;
}
