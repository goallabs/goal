// goal create [folder] [--template name] [--db none|drizzle|prisma] [--tailwind] [--yes]
// Scaffolds a new goal.js app from a template, optionally adding Drizzle or Prisma (SQLite) and
// Tailwind CSS using the same recipes as goal add.

import { mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, basename, resolve, dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { add, sh } from './add.js';
import { near } from './syntax.js';

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export const DBS = {
  none: 'No database',
  drizzle: 'Drizzle ORM + SQLite',
  prisma: 'Prisma ORM + SQLite',
};

const THEME = {
  css: {
    main: 'page',
    card: 'card',
    row: 'row',
    btn: 'btn',
    btnMuted: 'btn muted',
    input: 'input',
    list: 'list',
    item: 'item',
    muted: 'muted',
  },
  tw: {
    main: 'mx-auto max-w-2xl p-8 font-sans text-slate-900',
    card: 'mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm',
    row: 'flex items-center gap-3',
    btn: 'rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50',
    btnMuted: 'rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100',
    input: 'flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-slate-900',
    list: 'mt-4 divide-y divide-slate-100',
    item: 'flex items-center justify-between py-2',
    muted: 'mt-2 text-sm text-slate-500',
  },
};

const BASE_CSS = `body { font-family: system-ui, sans-serif; margin: 0; color: #111827; background: #f8fafc; }
.page { max-width: 42rem; margin: 2.5rem auto; padding: 0 1.25rem; }
.card { margin-top: 1.25rem; padding: 1.25rem; border: 1px solid #e2e8f0; border-radius: 0.75rem; background: #fff; }
.row { display: flex; align-items: center; gap: 0.75rem; }
.btn { padding: 0.45rem 0.85rem; border: 0; border-radius: 0.5rem; background: #0f172a; color: #fff; cursor: pointer; }
.btn:disabled { opacity: 0.5; cursor: default; }
.btn.muted { background: #f1f5f9; color: #334155; }
.input { flex: 1; padding: 0.45rem 0.75rem; border: 1px solid #cbd5e1; border-radius: 0.5rem; font: inherit; }
.list { list-style: none; padding: 0; margin: 1rem 0 0; }
.item { display: flex; align-items: center; justify-content: space-between; padding: 0.5rem 0; border-top: 1px solid #f1f5f9; }
.muted { color: #64748b; font-size: 0.9rem; }
`;

function notesStore(db, rel) {
  if (db === 'prisma')
    return {
      imports: `import { db } from '${rel}/db.js';\n\n`,
      state: '',
      list: `return db.note.findMany({ orderBy: { id: 'asc' } });`,
      add: `if (clean) await db.note.create({ data: { text: clean } });\n  return db.note.findMany({ orderBy: { id: 'asc' } });`,
      remove: `await db.note.delete({ where: { id } }).catch(() => {});\n  return db.note.findMany({ orderBy: { id: 'asc' } });`,
    };
  if (db === 'drizzle')
    return {
      imports: `import { eq } from 'drizzle-orm';\nimport { db } from '${rel}/db/index.js';\nimport { notes } from '${rel}/db/schema.js';\n\n`,
      state: '',
      list: `return db.select().from(notes);`,
      add: `if (clean) await db.insert(notes).values({ text: clean });\n  return db.select().from(notes);`,
      remove: `await db.delete(notes).where(eq(notes.id, id));\n  return db.select().from(notes);`,
    };
  return {
    imports: '',
    state: `const store = [];\nlet nextId = 1;\n\n`,
    list: `return store;`,
    add: `if (clean) store.push({ id: nextId++, text: clean });\n  return store;`,
    remove: `const i = store.findIndex((n) => n.id === id);\n  if (i >= 0) store.splice(i, 1);\n  return store;`,
  };
}

const layoutFn = (t, title = 'My app') => `function layout(title, body) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        <link rel="stylesheet" href="/style.css" />
      </head>
      <body>
        <main class="${t.main}">{body}</main>
      </body>
    </html>
  );
}
`;

function counterGoal(t) {
  return `export function Counter({ start = 0 }) {
  var count = start;
  const double = count * 2;

  return (
    <section class="${t.card}">
      <div class="${t.row}">
        <button class="${t.btn}" onclick={() => count--}>-</button>
        <strong>{count}</strong>
        <button class="${t.btn}" onclick={() => count++}>+</button>
        <span class="${t.muted}">double: {double}</span>
      </div>
    </section>
  );
}
`;
}

function notesGoal(t, db) {
  const s = notesStore(db, '..');
  return `${s.imports}${s.state}export server function listNotes() {
  ${s.list}
}

export server function addNote(text) {
  const clean = String(text).trim().slice(0, 200);
  ${s.add}
}

export server function removeNote(id) {
  ${s.remove}
}

export function Notes({ initial }) {
  var items = initial;
  var text = '';
  var saving = false;

  function submit() {
    saving = true;
    items = addNote(text);
    text = '';
    saving = false;
  }

  return (
    <section class="${t.card}">
      <form class="${t.row}" onsubmit={submit}>
        <input class="${t.input}" value={text} oninput={(e) => (text = e.target.value)} placeholder="Write a note..." />
        <button class="${t.btn}" disabled={saving}>{if (saving) 'Saving...' else 'Add'}</button>
      </form>
      <p class="${t.muted}">{if (items.length === 0) 'No notes yet.' else \`\${items.length} note\${items.length === 1 ? '' : 's'}\`}</p>
      <ul class="${t.list}">
        {items.map((n) => (
          <li key={n.id} class="${t.item}">
            <span>{n.text}</span>
            <button type="button" class="${t.btnMuted}" onclick={() => (items = removeNote(n.id))}>Delete</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
`;
}

export const TEMPLATES = [
  {
    name: 'starter',
    about: 'Full-stack starter with Counter component and optional database notes',
    files({ name, db, t }) {
      const hasDb = db !== 'none';
      const files = {
        'components/Counter.goal': counterGoal(t),
        'app.goal': `import { Counter } from './components/Counter.goal';
${hasDb ? `import { Notes, listNotes } from './components/Notes.goal';\n` : ''}
${layoutFn(t, name)}
route GET / {
  return layout(
    '${name}',
    <div>
      <h1>${name}</h1>
      <p class="${t.muted}">Rendered on the server. Each component loads on its first event.</p>
      <Counter start={0} />${hasDb ? `\n      <Notes initial={await listNotes()} />` : ''}
    </div>,
  );
}

route GET /about {
  return layout('About', <div><h1>About</h1><p class="${t.muted}">Static route with zero client JavaScript.</p></div>);
}
`,
      };
      if (hasDb) files['components/Notes.goal'] = notesGoal(t, db);
      return files;
    },
  },
  {
    name: 'notes',
    about: 'Server-function CRUD notes app (in-memory, Drizzle, or Prisma)',
    files({ name, db, t }) {
      return {
        'components/Notes.goal': notesGoal(t, db),
        'app.goal': `import { Notes, listNotes } from './components/Notes.goal';

${layoutFn(t, name)}
route GET / {
  return layout(
    '${name} — Notes',
    <div>
      <h1>Notes</h1>
      <p class="${t.muted}">Saved on the server through server functions.</p>
      <Notes initial={await listNotes()} />
    </div>,
  );
}

group /api api {
  route GET /notes {
    return await listNotes();
  }
}
`,
      };
    },
  },
  {
    name: 'api',
    about: 'Strict typed JSON API (#strict) with health and item endpoints',
    files({ name, db, t }) {
      const s = notesStore(db, '.');
      return {
        'app.goal': `#strict
${s.imports}type NewItem = { text: string };

${s.state}export server function listItems() {
  ${s.list}
}

export server function createItem(text: string) {
  const clean = text.trim().slice(0, 200);
  ${s.add}
}

${layoutFn(t, name)}
route GET / {
  return layout(
    '${name} — API',
    <div>
      <h1>${name} API</h1>
      <p class="${t.muted}">Endpoints: <code>GET /api/health</code>, <code>GET /api/items</code>, <code>POST /api/items</code></p>
      <p class="${t.muted}"><a href="/_docs">API docs</a> · <a href="/_docs/openapi.json">OpenAPI JSON</a> (in dev)</p>
    </div>,
  );
}

group /api api {
  route GET /health {
    return { ok: true };
  }

  route GET /items {
    return await listItems();
  }

  route POST /items (json: NewItem) {
    return json(await createItem(request.json.text), 201);
  }
}
`,
      };
    },
  },
  {
    name: 'minimal',
    about: 'Single-file app with a home route and inline interactive state',
    files({ name, t }) {
      return {
        'app.goal': `function Greeting() {
  var count = 0;

  return (
    <section class="${t.card}">
      <button class="${t.btn}" onclick={() => count++}>Clicked {count} {if (count === 1) 'time' else 'times'}</button>
    </section>
  );
}

${layoutFn(t, name)}
route GET / {
  return layout(
    '${name}',
    <div>
      <h1>Hello, ${name}</h1>
      <Greeting />
    </div>,
  );
}
`,
      };
    },
  },
];

/** Default terminal prompt using Node's built-in readline. */
export function makeAsk(input = process.stdin, output = process.stdout) {
  return async (question) => {
    const rl = createInterface({ input, output });
    try {
      return (await rl.question(question)).trim();
    } finally {
      rl.close();
    }
  };
}

function pickChoice(raw, choices, kind) {
  if (/^\d+$/.test(raw)) {
    const item = choices[Number(raw) - 1];
    if (item) return item;
  }
  if (choices.includes(raw)) return raw;
  const guess = near(raw, choices);
  throw new Error(`Unknown ${kind}: ${raw}${guess ? ` (did you mean ${guess}?)` : ''}. Choose one of: ${choices.join(', ')}`);
}

async function promptChoice(ask, label, entries, fallback, kind) {
  const lines = entries.map(([name, about], i) => `  ${i + 1}. ${name.padEnd(10)} ${about}`);
  const answer = await ask(`${label}:\n${lines.join('\n')}\nChoose ${kind} [1]: `);
  return answer ? pickChoice(answer, entries.map(([name]) => name), kind) : fallback;
}

/**
 * Scaffolds a new goal.js app in `target` from a template, optional database (`drizzle` / `prisma`),
 * and optional Tailwind CSS.
 */
export async function create(target, opts = {}) {
  const log = opts.log ?? console.log;
  if (opts.list) {
    log('goal create [folder] [options]\n\nTemplates:');
    for (const tpl of TEMPLATES) log(`  ${tpl.name.padEnd(12)} ${tpl.about}`);
    log('\nDatabases (--db):');
    for (const [k, v] of Object.entries(DBS)) log(`  ${k.padEnd(12)} ${v}`);
    log('\nOptions:\n  --template, -t <name>   Template (default: starter)\n  --db <name>             Database: none, drizzle, prisma (default: none)\n  --tailwind              Add Tailwind CSS\n  --yes, -y               Use defaults without prompting\n  --no-install            Skip npm install and recipe setup commands');
    return { listed: true };
  }

  const tty = opts.tty ?? Boolean(process.stdin.isTTY);
  const ask = opts.ask ?? (tty && !opts.yes ? makeAsk() : null);

  let folder = target;
  if (!folder) folder = ask ? (await ask('Project folder [my-app]: ')) || 'my-app' : 'my-app';

  const templateName = opts.template
    ? pickChoice(opts.template, TEMPLATES.map((x) => x.name), 'template')
    : ask
      ? await promptChoice(ask, 'Template', TEMPLATES.map((x) => [x.name, x.about]), 'starter', 'template')
      : 'starter';

  const db = opts.db
    ? pickChoice(opts.db, Object.keys(DBS), 'database')
    : ask
      ? await promptChoice(ask, 'Database', Object.entries(DBS), 'none', 'database')
      : 'none';

  const tailwind =
    opts.tailwind !== undefined
      ? Boolean(opts.tailwind)
      : ask
        ? /^y(es)?$/i.test(await ask('Add Tailwind CSS? (y/N): '))
        : false;

  const dir = resolve(folder);
  if (existsSync(dir) && readdirSync(dir).length > 0) throw new Error(`${folder} already exists and isn't empty`);
  mkdirSync(dir, { recursive: true });

  const name = basename(dir);
  const pkg = {
    name,
    private: true,
    type: 'module',
    scripts: { dev: 'goal dev .', build: 'goal build .', start: 'goal start .', check: 'goal check .' },
    dependencies: { goaljs: `^${VERSION}` },
  };
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  writeFileSync(join(dir, '.gitignore'), 'node_modules\ndist\n.env\n');

  const tpl = TEMPLATES.find((x) => x.name === templateName);
  const t = THEME[tailwind ? 'tw' : 'css'];
  const files = tpl.files({ name, db, t });
  if (!tailwind) files['public/style.css'] = BASE_CSS;

  log(`Creating ${name} (${templateName}${db === 'none' ? '' : `, ${db}`}${tailwind ? ', tailwind' : ''})`);
  for (const [f, text] of Object.entries(files)) {
    const dest = join(dir, f);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text);
    log(`  created ${f}`);
  }

  const install = opts.install !== false;
  const run = install ? (opts.run ?? sh) : () => {};
  if (install) {
    log('  $ npm install');
    run('npm install', dir);
  }
  if (db !== 'none') await add(dir, db, { log, run, dir: opts.dir });
  if (tailwind) await add(dir, 'tailwindcss', { log, run, dir: opts.dir });

  log(`\nNext:\n  cd ${folder}${install ? '' : '\n  npm install'}\n  npm run dev`);
  return { dir, name, template: templateName, db, tailwind };
}
