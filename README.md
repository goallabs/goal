<img src="https://goallabs.github.io/goal/assets/goal.svg" alt="" width="72" height="72">

# goal.js — the developer ultimate reactive framework goal

A compiled JavaScript framework where **`var` is state** and **`let`/`const` are computed**. Pages are
rendered on the server and the browser **resumes** them instead of hydrating: no component code runs at
load, and each component's code, in a small chunk of its own, loads on its first event. Keyed lists
match `vanillajs` within 3% overall (`1.03x` geometric mean on `js-framework-benchmark`), components
reach the server through **server functions**, with no `async` and no `fetch`, and it is **secure by
default**.

**Documentation: <https://goallabs.github.io/goal/>**

```jsx
// app.goal
import { Counter } from './Counter.goal';

route GET / {
  return <main><h1>Hello</h1><Counter start={1} /></main>;
}
```

```jsx
// Counter.goal
export function Counter({ start }) {
  var count = start;                         // state
  const double = count * 2;                  // computed

  return (
    <div>
      <button onclick={() => count++}>+</button>
      <p>{double}</p>
      {if (count > 9) <b>big</b> else <span>small</span>}
    </div>
  );
}
```

## Install

```bash
npx goal create my-app                                    # interactive setup (template, Drizzle/Prisma, Tailwind)
npx goal create my-app -t notes --db drizzle --tailwind   # or pass options directly
```

Or add `goaljs` to an existing project:

```bash
npm install goaljs
npx goal dev .        # build the app in this folder, serve it on http://localhost:5648, update live on save
```

[Getting started](https://goallabs.github.io/goal/getting-started) walks through a first app. The docs
also cover [routes](https://goallabs.github.io/goal/routes),
[components](https://goallabs.github.io/goal/components),
[server functions](https://goallabs.github.io/goal/server-functions),
[types](https://goallabs.github.io/goal/types),
[security](https://goallabs.github.io/goal/security),
[how it works](https://goallabs.github.io/goal/how-it-works),
[performance](https://goallabs.github.io/goal/performance), working in
[Vite](https://goallabs.github.io/goal/vite), and [tools](https://goallabs.github.io/goal/tools):
`goal add` sets up Tailwind CSS, Prisma, Drizzle, ESLint, Prettier, Vitest, Playwright and Sentry.
For AI assistants, [llms.txt](https://goallabs.github.io/goal/llms.txt) sums goal.js up, and
[llms-full.txt](https://goallabs.github.io/goal/llms-full.txt) has all the docs in one file.

## Working on goal.js

```bash
npm install
npm run demo            # builds examples/demo, serves it on http://localhost:5648, updates live on save
npm test                # the tests, with 100% coverage of src/ required
npm run bench:virtual   # a 100,000-row virtual list in headless Chrome: speed and memory
npm run test:recipes    # sets up each goal add recipe in a new app, for real, and tests it
```

The docs site is the `docs/` folder, published by GitHub Pages. `editors/vscode` is the VS Code
extension. `recipes/` holds the `goal add` recipes: pull requests that add a tool or a version are
welcome (see [recipes/README.md](recipes/README.md)).

## License

MIT
