import { describe, it, expect } from 'vitest';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { create, makeAsk, TEMPLATES, DBS } from '../src/create.js';
import { main, args } from '../src/cli.js';
import { check, build } from '../src/build.js';
import { TMP } from './helpers.js';

let n = 0;
function nextDir(name = `create${process.pid}-${n++}`) {
  const dir = join(TMP, name);
  rmSync(dir, { recursive: true, force: true });
  return dir;
}
const read = (dir, f) => readFileSync(join(dir, f), 'utf8');

describe('goal create', () => {
  it('lists templates, database options, and flags', async () => {
    const log = [];
    const res = await create(undefined, { list: true, log: (m) => log.push(m) });
    expect(res).toEqual({ listed: true });
    const out = log.join('\n');
    for (const tpl of TEMPLATES) expect(out).toContain(tpl.name);
    for (const db of Object.keys(DBS)) expect(out).toContain(db);
  });

  it.each(TEMPLATES)('scaffolds $name across db x tailwind options with zero check errors', async (tpl) => {
    for (const db of Object.keys(DBS)) {
      for (const tailwind of [false, true]) {
        const dir = nextDir();
        const ran = [];
        const res = await create(dir, {
          template: tpl.name,
          db,
          tailwind,
          yes: true,
          run: (cmd, cwd) => ran.push([cmd, cwd]),
          log: () => {},
        });
        expect(res).toMatchObject({ dir, template: tpl.name, db, tailwind });
        expect(ran[0]).toEqual(['npm install', dir]);
        const pkg = JSON.parse(read(dir, 'package.json'));
        expect(pkg.type).toBe('module');
        expect(pkg.dependencies.goaljs).toMatch(/^\^/);
        expect(read(dir, '.gitignore')).toContain('node_modules');
        if (tailwind) {
          expect(existsSync(join(dir, 'postcss.config.js'))).toBe(true);
          expect(read(dir, 'public/style.css')).toContain('@import "tailwindcss"');
        } else {
          expect(existsSync(join(dir, 'postcss.config.js'))).toBe(false);
          expect(read(dir, 'public/style.css')).toContain('.page');
        }
        if (db === 'drizzle') expect(existsSync(join(dir, 'db/schema.js'))).toBe(true);
        if (db === 'prisma') expect(existsSync(join(dir, 'prisma/schema.prisma'))).toBe(true);
        expect(check(dir)).toEqual([]);
        if (!tailwind && db === 'none') expect((await build(dir)).routes.length).toBeGreaterThan(0);
      }
    }
  }, 15000);

  it('supports interactive prompts with numbers, names, and defaults', async () => {
    const d1 = nextDir();
    const prompts = [];
    const answers = [d1, '2', 'drizzle', 'yes'];
    const r1 = await create(undefined, {
      install: false,
      log: () => {},
      ask: async (q) => (prompts.push(q), answers.shift()),
    });
    expect(r1).toMatchObject({ dir: d1, template: 'notes', db: 'drizzle', tailwind: true });
    expect(prompts).toHaveLength(4);
    expect(existsSync(join(d1, 'node_modules'))).toBe(false);

    // Defaults on empty answers
    const d2 = nextDir();
    const r2 = await create(d2, {
      install: false,
      log: () => {},
      ask: async () => '',
    });
    expect(r2).toMatchObject({ dir: d2, template: 'starter', db: 'none', tailwind: false });

    // Prompts for folder -> default my-app when empty
    const prev = process.cwd();
    const base = nextDir();
    mkdirSync(base, { recursive: true });
    process.chdir(base);
    try {
      const r3 = await create(undefined, { install: false, log: () => {}, ask: async () => '' });
      expect(r3.name).toBe('my-app');
      expect(existsSync(join(base, 'my-app/app.goal'))).toBe(true);
    } finally {
      process.chdir(prev);
    }

    // Default folder without tty uses my-app; tty: true with explicit flags covers makeAsk branch
    const base2 = nextDir();
    mkdirSync(base2, { recursive: true });
    process.chdir(base2);
    try {
      const r4 = await create(undefined, { install: false, tty: false, log: () => {} });
      expect(r4.name).toBe('my-app');
      const r5 = await create(nextDir(), { template: 'minimal', db: 'prisma', tailwind: true, install: false, tty: true });
      expect(r5.db).toBe('prisma');
      expect(await create(nextDir(), { list: true })).toEqual({ listed: true });
      await expect(create()).rejects.toThrow("already exists and isn't empty");
      const bin = nextDir();
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, 'npm'), '#!/bin/sh\nexit 0\n');
      chmodSync(join(bin, 'npm'), 0o755);
      const oldPath = process.env.PATH;
      process.env.PATH = `${bin}:${oldPath}`;
      try {
        const r6 = await create(nextDir(), { template: 'minimal', db: 'none', tailwind: false, yes: true, log: () => {} });
        expect(r6.template).toBe('minimal');
      } finally {
        process.env.PATH = oldPath;
      }
    } finally {
      process.chdir(prev);
    }
  });

  it('reads answers through makeAsk using node readline', async () => {
    let out = '';
    const ask = makeAsk(
      Readable.from(['  api  \n']),
      new Writable({
        write(chunk, _enc, cb) {
          out += chunk.toString();
          cb();
        },
      }),
    );
    expect(await ask('Template? ')).toBe('api');
    expect(out).toBe('Template? ');
  });

  it('works with an existing empty directory and rejects non-empty or invalid choices', async () => {
    const empty = nextDir();
    mkdirSync(empty, { recursive: true });
    await create(empty, { install: false, yes: true, log: () => {} });
    expect(existsSync(join(empty, 'app.goal'))).toBe(true);

    await expect(create(empty, { install: false, yes: true, log: () => {} })).rejects.toThrow("already exists and isn't empty");
    await expect(create(nextDir(), { template: 'unknown', install: false, log: () => {} })).rejects.toThrow('Unknown template: unknown');
    await expect(create(nextDir(), { template: 'notess', install: false, log: () => {} })).rejects.toThrow('Unknown template: notess (did you mean notes?)');
    await expect(create(nextDir(), { db: 'mongo', install: false, log: () => {} })).rejects.toThrow('Unknown database: mongo');
    await expect(create(nextDir(), { install: false, log: () => {}, ask: async () => '99' })).rejects.toThrow('Unknown template: 99');
  });

  it('parses CLI flags and runs goal create from main()', async () => {
    expect(args(['create', 'my-site', '-t', 'notes', '--db', 'prisma', '--tailwind', '-y', '--no-install'])).toEqual({
      cmd: 'create',
      app: 'my-site',
      port: 5648,
      template: 'notes',
      db: 'prisma',
      tailwind: true,
      yes: true,
      install: false,
      list: undefined,
    });
    expect(args(['create', '--no-tailwind', '--list'])).toEqual({
      cmd: 'create',
      app: undefined,
      port: 5648,
      template: undefined,
      db: undefined,
      tailwind: false,
      yes: undefined,
      install: undefined,
      list: true,
    });

    const dir = nextDir();
    const log = [];
    expect(await main(['create', dir, '--template', 'minimal', '--no-install'], (m) => log.push(m))).toBe(0);
    expect(log[0]).toContain('(minimal)');
    expect(await main(['create', dir, '--no-install'], (m) => log.push(m))).toBe(1);
    expect(log.at(-1)).toContain("already exists and isn't empty");
  });
});
