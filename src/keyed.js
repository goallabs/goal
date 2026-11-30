// Keyed lists: `{items.map((x) => <tr key={x.id}>...</tr>)}` in a component. Each row is
// [key, item, index, ...values], and a row template turns a row into HTML. When the list changes,
// rows are matched by key: a kept row gets only its changed values written, new rows are made in
// one batch, rows that are gone are removed, and of the kept rows only those out of order are moved
// (the rest are the longest run already in order).

import { into } from './rt.js';

/**
 * A keyed list in the browser: its rows, and `h(item, index)`, the handlers of one row. The rows are
 * kept on the state `s`, under `k`, for the next run (_$lf): as a function, which JSON leaves out.
 * What's kept is a copy without the handlers: they hold this run's variables, the finder among them,
 * which holds the last run's rows, so keeping them would keep every run before.
 */
export const _$L = (rows, h, s, k) => {
  if (s) {
    const kept = rows.slice();
    s[k] = () => kept;
  }
  rows.h = h;
  return rows;
};

/**
 * Finds the last run's row for each row of this run, by its key: where it was, give or take the rows
 * added or taken out before it; else by looking through them, for the first few rows that moved (a
 * swap), and in a map of the keys after that.
 */
export const _$lf = (last) => {
  const rows = last ? last() : [];
  if (!rows.length) return () => undefined;
  let off = 0;
  let miss = 0;
  let at;
  return (key, i) => {
    const o = rows[i + off];
    if (o && o[0] === key) return o;
    const n = rows[i + off + 1];
    if (n && n[0] === key) {
      off++;
      return n;
    }
    if (off && rows[i]?.[0] === key) {
      off = 0;
      return rows[i];
    }
    if (!at && miss++ > 2) {
      at = new Map();
      for (let j = 0; j < rows.length; j++) at.set(rows[j][0], j);
    }
    let j;
    if (at) j = at.get(key);
    else {
      j = 0;
      while (j < rows.length && rows[j][0] !== key) j++;
      if (j === rows.length) j = undefined;
    }
    if (j === undefined) return; // not there: undefined
    off = j - i;
    return rows[j];
  };
};

/** Runs a list row's handler `h` ("r0"): which row is it, counting from the list's start marker? */
export function _$lh(el, root, x, h, e) {
  const row = el.closest('[m-r]');
  const n = row.getAttribute('m-r');
  const cached = root.$m?.[n]?.$r;
  let i;
  if (cached) i = cached.indexOf(row);
  else {
    const mark = `${(root.$i ??= root.getAttribute('m-i'))}.${n}`;
    i = 0;
    for (let s = row.previousSibling; s.data !== mark; s = s.previousSibling) i++; // rows are all elements
  }
  const list = x[0][n];
  return list.h(list[i][1], i)[h.slice(1)](e); // its index now: a kept row may have moved
}

const set = (el, name, v, off = v == null || v === false) => {
  if (name === 'value') el.value = off ? '' : v;
  else if (name === 'checked') el.checked = !off;
  else if (off) el.removeAttribute(name);
  else {
    const val = v === true ? '' : v;
    if (name === 'class') el.className = val;
    else el.setAttribute(name, val);
  }
};

/**
 * A function prop of a component in a row: handler `h` ("r0") of the row with key `key` in list `n`,
 * found by its key when the child calls it (its place may have changed since it rendered).
 */
export const _$lk = (x, [n, key], h, a) => {
  const list = x[0][n];
  const i = list.findIndex((r) => r[0] === key);
  return list.h(list[i][1], i)[h.slice(1)](...a);
};

const walk = (row, path) => {
  let el = row;
  for (let j = 0, len = path.length; j < len; j++) {
    el = el.firstElementChild;
    for (let p = path[j]; p--; ) el = el.nextElementSibling; // no live children list for each element
  }
  return el;
};

/**
 * Writes value `v` where `part` says, in `row`: a text (in place when it can be), an attribute, or a
 * component's HTML, into its element. A component's prop has no place of its own (kind 3).
 */
const put = (row, [kind, path, name], v, get) => {
  if (kind > 2) return;
  const el = get ? get(row) : path.length ? walk(row, path) : row;
  if (kind > 1) into(el.ownerDocument, el.parentNode, el, el.nextSibling, v);
  else if (kind) set(el, name, v);
  else if (typeof v === 'string' ? v.indexOf('<') < 0 && v.indexOf('&') < 0 : !/[<&]/.test(v)) {
    const x = el.firstChild;
    if (x?.nodeType === 3 && !x.nextSibling) x.data = v;
    else el.textContent = v;
  } else into(el.ownerDocument, el, el.firstChild, null, v); // markup: into the nodes there, keyed rows by key
};

const nav = (el, path) => {
  const cs = [];
  for (let j = 0; j < path.length; j++) {
    const want = el.children[path[j]];
    let c = 0;
    for (let x = el.firstChild; x !== want; x = x.nextSibling) c++;
    cs.push(c);
    el = want;
  }
  const len = cs.length;
  if (!len) return (n) => n;
  if (len === 1) {
    const a = cs[0];
    return a === 0
      ? (n) => n.firstChild
      : a === 1
        ? (n) => n.firstChild.nextSibling
        : (n) => {
            let p = n.firstChild;
            for (let i = a; i--; ) p = p.nextSibling;
            return p;
          };
  }
  if (len === 2 && cs[0] === 1 && cs[1] === 0) return (n) => n.firstChild.nextSibling.firstChild;
  return (n) => {
    for (let i = 0; i < len; i++) {
      n = n.firstChild;
      for (let c = cs[i]; c--; ) n = n.nextSibling;
    }
    return n;
  };
};

/**
 * New rows, put before `stop` in `parent` (when given) and pushed into `out`. With `parts`, each
 * is a copy of a blank row with its values written in (no HTML to parse); without, they are
 * parsed from the template.
 */
const make = (d, rows, tpl, parts, out, parent, stop, frag) => {
  if (!parts || parts.some((p) => p[0] === 2)) {
    // a component's HTML is markup to parse anyway
    const t = d.createElement('template');
    const html = rows.map(tpl).join('');
    if (html.includes('<!--$g ')) d.$gf = 1;
    t.innerHTML = html;
    const f = t.content;
    for (let n = f.firstChild; n; n = n.nextSibling) out.push(n);
    if (parent) parent.insertBefore(f, stop);
    return;
  }
  if (!tpl.$b) {
    // The blank row: a space in each text part, so the value goes in a text node already there.
    const t = d.createElement('template');
    t.innerHTML = tpl([, , , ...parts.map((p) => (p[0] ? null : ' '))]);
    tpl.$b = d.importNode(t.content.firstChild, true); // a node of the page
    tpl.$c = parts.map((p) => nav(tpl.$b, p[1]));
  }
  const f = frag && d.createDocumentFragment();
  const plen = parts.length;
  const base = out.length;
  out.length = base + rows.length;
  const blank = tpl.$b;
  const cps = tpl.$c;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const n = blank.cloneNode(true);
    for (let k = 0; k < plen; k++) {
      const part = parts[k];
      const v = r[k + 3];
      if (part[0]) {
        if (v != null && v !== false) set(cps[k](n), part[2], v);
      } else {
        const el = cps[k](n);
        if (typeof v === 'string' ? v.indexOf('<') < 0 && v.indexOf('&') < 0 : !/[<&]/.test(v)) el.firstChild.data = v;
        else into(d, el, el.firstChild, null, v);
      }
    }
    out[base + i] = n;
    if (f) f.appendChild(n);
    else if (parent) parent.insertBefore(n, stop);
  }
  if (f) parent.insertBefore(f, stop);
};

const replace = (els, s, ea, added) => {
  const next = els.slice(0, s);
  for (let i = 0; i < added.length; i++) next.push(added[i]);
  for (let i = ea; i < els.length; i++) next.push(els[i]);
  return next;
};

/**
 * Patches the keyed list after the comment `c`, from rows `a` to rows `b`. `parts` says where each
 * value goes in a row: [0, path] the text of an element, [1, path, name] an attribute; null means a
 * row whose values changed is made again from the template.
 */
export function _$lp(d, c, a, b, tpl, parts) {
  const a0 = a;
  const parent = c.parentNode;
  let end = c.$e;
  let els = c.$r;
  if (!end) {
    els = [];
    for (end = c.nextSibling; end.nodeType !== 8 || end.data !== '/'; end = end.nextSibling) els.push(end);
    c.$e = end;
    c.$r = els;
  }
  // Writes a kept row's changed values in place. A row whose values have no fixed place gets its new
  // markup put into its nodes (rt.js), so what stays the same, an input's focus too, is kept.
  const keep = (r, o, i) => {
    const cps = tpl.$c;
    for (let k = 3; k < r.length; k++)
      if (r[k] !== o[k]) {
        const n = els[i];
        if (!parts) {
          const prev = n.previousSibling;
          into(d, parent, n, n.nextSibling, tpl(r));
          els[i] = prev.nextSibling;
          return 1;
        }
        put(n, parts[k - 3], r[k], cps?.[k - 3]);
      }
    return 1;
  };
  // Rows that stay where they were, at the start and at the end, are patched where they are. Two
  // rows that changed places, the first and the last of the rest, change places in the page too.
  let s = 0;
  let ea = a.length;
  let eb = b.length;
  for (;;) {
    while (s < ea && s < eb && a[s][0] === b[s][0] && (b[s] === a[s] || keep(b[s], a[s], s))) s++;
    while (ea > s && eb > s && a[ea - 1][0] === b[eb - 1][0] && (b[eb - 1] === a[ea - 1] || keep(b[eb - 1], a[ea - 1], ea - 1))) (ea--, eb--);
    if (!(ea - s > 1 && eb - s > 1 && a[s][0] === b[eb - 1][0] && a[ea - 1][0] === b[s][0])) break;
    const [x, y] = [els[s], els[ea - 1]];
    const after = y.nextSibling;
    parent.insertBefore(y, x);
    parent.insertBefore(x, after);
    [els[s], els[ea - 1]] = [els[ea - 1], els[s]];
    b[s] === a[ea - 1] || keep(b[s], a[ea - 1], s);
    b[eb - 1] === a[s] || keep(b[eb - 1], a[s], ea - 1);
    s++;
    ea--;
    eb--;
  }
  if (s === ea && s === eb) return; // all the rows kept where they were
  const stop = ea < a0.length ? els[ea] : end;
  // Out with the rows between the ends (from the last, so the places of the others hold): all at
  // once when nothing at the ends was kept and the list is all its parent holds
  const drop = () => {
    if (!s && stop === end && !c.previousSibling && !end.nextSibling) {
      parent.textContent = '';
      parent.append(c, end);
    } else for (let i = ea; i-- > s; ) els[i].remove();
  };
  if (s === eb) {
    drop();
    if (!s && ea === els.length) c.$r = [];
    else els.splice(s, ea - s);
    return; // rows taken out, and none added
  }
  if (s || eb < b.length) b = b.slice(s, eb);
  const fill = (out, pre) => {
    const host = !s && stop === end && !c.previousSibling && !end.nextSibling && b.length > 500 && parent.parentNode;
    if (host?.nodeType === 1) {
      const next = parent.nextSibling;
      parent.remove();
      pre?.();
      make(d, b, tpl, parts, out, parent, stop, false);
      host.insertBefore(parent, next);
    } else {
      pre?.();
      make(d, b, tpl, parts, out, parent, stop, s > 0 || b.length > 500);
    }
  };
  if (s === ea) {
    const append = ea === a0.length;
    const out = append ? els : [];
    fill(out);
    if (!append) c.$r = replace(els, s, ea, out);
    return; // only new rows added, nothing old to scan or remove
  }
  const alen = ea - s;
  const at = new Map();
  for (let i = 0; i < alen; i++) at.set(a[s + i][0], i);
  const nodes = [];
  const from = []; // each row's old position, or -1 for a new one
  const fresh = [];
  const kept = [];
  for (let i = 0; i < b.length; i++) {
    const j = at.get(b[i][0]);
    from[i] = -1;
    if (j === undefined || kept[j] || !(b[i] === a[j + s] || keep(b[i], a[j + s], j + s))) fresh.push(i); // kept[j]: a key used twice
    else (nodes[i] = els[j + s]), (from[i] = j), (kept[j] = 1);
  }
  if (fresh.length === b.length) {
    // Nothing in the middle kept: out with the old rows, in with the new, in one go each
    const added = [];
    fill(added, drop);
    c.$r = !s && ea === a0.length ? added : replace(els, s, ea, added);
    return;
  }
  if (fresh.length) {
    const added = [];
    make(d, fresh.map((i) => b[i]), tpl, parts, added);
    for (let x = 0; x < added.length; x++) nodes[fresh[x]] = added[x];
  }
  for (let j = alen; j--; ) kept[j] || els[j + s].remove(); // from the last, so the places of the others hold
  // The longest run of kept rows already in order stays; everything else is put in place.
  const tails = [];
  const prev = [];
  for (let i = 0; i < from.length; i++) {
    const j = from[i];
    if (j < 0) continue;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (from[tails[mid]] < j) lo = mid + 1;
      else hi = mid;
    }
    prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const stay = [];
  for (let i = tails.at(-1); i !== undefined; i = prev[i]) stay[i] = 1;
  for (let i = nodes.length, next = stop; i--; next = nodes[i]) if (!stay[i]) parent.insertBefore(nodes[i], next);
  c.$r = !s && ea === a0.length ? nodes : replace(els, s, ea, nodes);
}
