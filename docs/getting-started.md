---
title: Getting started
nav_order: 2
---

# Getting started

## Create a new app

goal.js needs Node.js. Create a new app interactively, or pass flags directly:

```bash
npx goal create my-app
cd my-app && npm run dev
```

You can pick a template (`starter`, `notes`, `api`, or `minimal`), a database (`none`, `drizzle`, or `prisma`), and Tailwind CSS:

```bash
npx goal create my-app --template notes --db drizzle --tailwind
npx goal create --list    # list templates and options
```

Or add goal.js to an existing folder:

```bash
mkdir my-app && cd my-app
npm init -y
npm install goaljs
```

## Your first app

An app is a folder of `.goal` files. Create `app.goal`:

```jsx
import { Counter } from './Counter.goal';

route GET / {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>My app</title>
      </head>
      <body>
        <h1>Hello</h1>
        <Counter start={1} />
      </body>
    </html>
  );
}
```

And `Counter.goal`:

```jsx
export function Counter({ start }) {
  var count = start;
  return <button onclick={() => count++}>Clicked {count} times</button>;
}
```

Then start the development server:

```bash
npx goal dev .
```

Open <http://localhost:5648> and click the button. The page was rendered on the server; the
component's code loaded when you pointed at the button, and the click updated only the number.

Now change `Counter.goal`, say the button's text, and save. The page updates without reloading, and
the count stays where it was. A stylesheet change applies in place, and a compile error shows over
the page, with the file, line and column, until you fix it.

## Commands

```bash
goal create <app>   # scaffold a new app (--template, --db drizzle|prisma, --tailwind)
goal dev <app>      # build, serve with error details, update open pages when a file changes (--port 5648)
goal build <app>    # compile into <app>/dist; prints the routes and each chunk's size
goal start <app>    # serve a built app (--port 5648)
goal check <app>    # check every file, types too, and list the errors
goal add <tool>     # set up Tailwind CSS, Prisma, ESLint, Vitest and more (see Tools)
```

## What goes in an app

- `.goal` files, anywhere in the folder: [routes](routes) and [components](components), each with
  its own CSS in a [style block](components#styles) if it likes.
- `.js` and `.json` files for server code the `.goal` files import.
- A `public/` folder for CSS, images and fonts, served as they are. With a `postcss.config.js`, the
  stylesheets go through PostCSS first (see [Tools](tools)).
- An optional `goal.config.js` that changes the [security defaults](security) and can report
  [errors](security#errors).
- An optional `.env` file, read into `process.env` by `goal dev` and `goal start`. A variable that's
  already set in the environment wins.

Other folders are fine too: `goal build` skips `node_modules` and `dist`.
