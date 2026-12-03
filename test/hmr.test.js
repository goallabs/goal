// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { hmr } from '../src/hmr.js';

/** A page with the live updates running, a fake dev server stream, and the page the server answers next. */
function setup(body, { head = '' } = {}) {
  document.head.innerHTML = head;
  document.body.innerHTML = body;
  let stream;
  const next = { ok: true, html: '', redirected: false };
  const sent = [];
  const w = {
    location: { href: 'http://localhost/page', reload: vi.fn() },
    scrollX: 3,
    scrollY: 40,
    scrollTo: vi.fn(),
    DOMParser: window.DOMParser,
    fetch: vi.fn(async (url, opts) => {
      sent.push({ url, kept: JSON.parse(opts.headers['x-goal-hmr']) });
      return { ok: next.ok, redirected: next.redirected, text: async () => next.html };
    }),
  };
  hmr(document, w, (url) => (stream = { url }));
  const send = (m) => stream.onmessage({ data: JSON.stringify(m) });
  return { w, send, next, sent, stream: () => stream };
}

const EVENTS = (list) => `<meta name="goal-events" content='${JSON.stringify(list)}'>`;

describe('live updates in goal dev', () => {
  it('listen at /_goal/hmr, with EventSource unless told otherwise', () => {
    expect(setup('').stream().url).toBe('/_goal/hmr');
    const opened = [];
    hmr(document, { EventSource: class { constructor(url) { opened.push(url); } } });
    expect(opened).toEqual(['/_goal/hmr']);
  });

  it('show a compile error over the page, and take it away when a build works', () => {
    const { send } = setup('<p>page</p>');
    send({ type: 'error', message: 'A.goal:1:16: a component ends with `return <element>`' });
    expect(document.getElementById('goal-dev-error').textContent).toBe('A.goal:1:16: a component ends with `return <element>`');
    send({ type: 'error', message: 'B.goal:2:1: second' });
    expect([...document.querySelectorAll('#goal-dev-error')].map((e) => e.textContent)).toEqual(['B.goal:2:1: second']);
    send({ type: 'css', version: 'v2' });
    expect(document.getElementById('goal-dev-error')).toBe(null);
  });

  it('swap the stylesheets in place when only CSS changed', () => {
    const { send, w } = setup('<p>page</p>', { head: '<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/x.css?a=1">' });
    send({ type: 'css', version: 'v2' });
    expect([...document.querySelectorAll('link')].map((l) => new URL(l.href).search)).toEqual(['?v=v2', '?a=1&v=v2']);
    expect(w.fetch).not.toHaveBeenCalled();
  });

  it("render the page again with each component's state, keeping the scroll and the focus", async () => {
    const { send, next, sent, w } = setup(
      `<div m-c="/c/A.A.js?v=1" m-i="0" m-s='{"n":1}'><input id="t"></div><p m-c="/c/B.B.js?v=1" m-i="1">b</p>${EVENTS(['click'])}`,
    );
    document.querySelector('[m-i="0"]').$s = { n: 5 }; // a resumed component: its state now
    document.getElementById('t').focus();
    next.html = `<!doctype html><html><head><title>New</title></head><body><div m-c="/c/A.A.js?v=2" m-i="0"><input id="t" value="x"></div>${EVENTS(['click'])}<script>window.ran = 1</script></body></html>`;
    send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(document.getElementById('t').value).toBe('x'));
    expect(sent).toEqual([{ url: 'http://localhost/page', kept: [{ c: '/c/A.A.js', s: { n: 5 } }, { c: '/c/B.B.js', s: {} }] }]);
    expect(document.querySelector('[m-c]').getAttribute('m-c')).toBe('/c/A.A.js?v=2');
    expect(document.querySelector('script')).toBe(null); // the new page's scripts don't run again
    expect(document.title).toBe('New');
    expect(w.scrollTo).toHaveBeenCalledWith(3, 40);
    expect(document.activeElement.id).toBe('t');
  });

  it('keeps fragment component state across updates', async () => {
    const { send, next, sent } = setup(
      `<!--$g [0,"/c/F.F.js?v=1",{"n":2},null]--><span>2</span><!--/$g--><!--$g [1,"/c/G.G.js?v=1",null,null]--><b>g</b><!--/$g-->${EVENTS(['click'])}`,
    );
    const second = [...document.body.childNodes].find((n) => n.nodeType === 8 && n.data.includes('/c/G.G.js'));
    second.$g = [1, '/c/G.G.js?v=1', null, null];
    next.html = `<!doctype html><html><head><title>F</title></head><body><!--$g [0,"/c/F.F.js?v=2",{"n":2},null]--><span>2</span><!--/$g-->${EVENTS(['click'])}</body></html>`;
    send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].kept).toEqual([{ c: '/c/F.F.js', s: { n: 2 } }, { c: '/c/G.G.js', s: {} }]);
  });

  it('keep the focus on an element without an id, by where it is in its component, and the caret', async () => {
    const page = (top, b) =>
      `${top}<div m-c="/c/A.A.js" m-i="0" m-s='{}'><p>a</p></div><div m-c="/c/B.B.js" m-i="1" m-s='{}'><button>-</button><span><input value="hello"></span>${b}</div>`;
    const { send, next } = setup(page('', '<button>+</button>'));
    document.querySelectorAll('button')[1].focus();
    // the route's markup above the components changed: the button is still the second component's
    next.html = `<body>${page('<h1>new</h1>', '<button>+</button>')}</body>`;
    send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(document.querySelector('h1')).not.toBe(null));
    expect(document.activeElement).toBe(document.querySelectorAll('button')[1]);

    const input = document.querySelector('input');
    input.focus();
    input.setSelectionRange(1, 3, 'backward');
    next.html = `<body>${page('<h2>newer</h2>', '')}</body>`;
    send({ type: 'update', version: 'v3' });
    await vi.waitFor(() => expect(document.querySelector('h2')).not.toBe(null));
    const now = document.querySelector('input');
    expect(now).not.toBe(input);
    expect(document.activeElement).toBe(now);
    expect([now.selectionStart, now.selectionEnd, now.selectionDirection]).toEqual([1, 3, 'backward']);
  });

  it('keep the focus outside components, and on an input whose type changed, without its caret', async () => {
    const { send, next } = setup('<nav><a href="/">one</a><a href="/b">two</a></nav><form><input value="abc"></form>');
    document.querySelectorAll('a')[1].focus();
    next.html = '<body><nav><a href="/">one</a><a href="/b">2</a></nav><form><input value="abc"></form></body>';
    send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(document.querySelectorAll('a')[1].textContent).toBe('2'));
    expect(document.activeElement).toBe(document.querySelectorAll('a')[1]);

    document.querySelector('input').focus();
    next.html = '<body><nav></nav><form><input type="checkbox"></form></body>';
    send({ type: 'update', version: 'v3' });
    await vi.waitFor(() => expect(document.querySelector('input').type).toBe('checkbox'));
    expect(document.activeElement).toBe(document.querySelector('input'));
  });

  it("leave the focus when the code changed what's there, or took it away", async () => {
    const { send, next } = setup(`<div m-c="/c/A.A.js" m-i="0" m-s='{}'><section><button>b</button></section></div>`);
    document.querySelector('button').focus();
    next.html = `<body><div m-c="/c/A.A.js" m-i="0" m-s='{}'><section><a href="/">b</a></section></div></body>`; // an <a> there now
    send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(document.querySelector('a')).not.toBe(null));
    expect(document.activeElement).toBe(document.body);

    document.body.innerHTML = `<div m-c="/c/A.A.js" m-i="0" m-s='{}'><section><button>b</button></section></div>`;
    document.querySelector('button').focus();
    next.html = `<body><div m-c="/c/A.A.js" m-i="0" m-s='{}'></div></body>`; // the way down to it is gone
    send({ type: 'update', version: 'v3' });
    await vi.waitFor(() => expect(document.querySelector('section')).toBe(null));
    expect(document.activeElement).toBe(document.body);

    document.body.innerHTML = `<div m-c="/c/A.A.js" m-i="0" m-s='{}'><button>b</button></div>`;
    document.querySelector('button').focus();
    next.html = '<body><p>no components</p></body>'; // the component is gone
    send({ type: 'update', version: 'v4' });
    await vi.waitFor(() => expect(document.querySelector('p')).not.toBe(null));
    expect(document.activeElement).toBe(document.body);
  });

  it('link the stylesheets the new page links, and unlink those it no longer does', async () => {
    const { send, next } = setup('<p>a</p>', { head: '<link rel="stylesheet" href="/style.css?v=1"><link rel="stylesheet" href="/old.css">' });
    next.html = '<html><head><link rel="stylesheet" href="/style.css?v=9"><link rel="stylesheet" href="/c/_/style.css?v=abc"></head><body><p>b</p></body></html>';
    send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(document.querySelector('p').textContent).toBe('b'));
    expect([...document.querySelectorAll('link')].map((l) => l.getAttribute('href'))).toEqual(['/style.css?v=1', '/c/_/style.css?v=abc']); // the kept one loads again when told
  });

  it('swap a page with no focus, or whose focused element is gone, and one with no event list', async () => {
    const { send, next } = setup('<button id="b">b</button>');
    next.html = '<body><p id="one">one</p></body>';
    send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(document.getElementById('one')).not.toBe(null));
    document.body.innerHTML = '<button id="b">b</button>';
    document.getElementById('b').focus();
    next.html = '<body><p id="two">two</p></body>';
    send({ type: 'update', version: 'v3' });
    await vi.waitFor(() => expect(document.getElementById('two')).not.toBe(null));
  });

  it('reload when the new page listens for more events, or the state is too big to send', async () => {
    const one = setup(`<b m-c="/c/A.A.js" m-i="0" m-s='{}'>a</b>${EVENTS(['click'])}`);
    one.next.html = `<body>${EVENTS(['click', 'input'])}</body>`;
    one.send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(one.w.location.reload).toHaveBeenCalled());
    expect(document.querySelector('b').textContent).toBe('a');

    const two = setup(`<b m-c="/c/A.A.js" m-i="0" m-s='${JSON.stringify({ big: 'x'.repeat(9000) })}'>a</b>`);
    two.send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(two.w.location.reload).toHaveBeenCalled());
    expect(two.w.fetch).not.toHaveBeenCalled();
  });

  it('reload when asking for the page again sends elsewhere, rather than show that page under this URL', async () => {
    const { w, next, send } = setup('<p>projects</p>');
    Object.assign(next, { redirected: true, html: '<body><p>sign in</p></body>' });
    send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(w.location.reload).toHaveBeenCalled());
    expect(document.querySelector('p').textContent).toBe('projects');
  });

  it("show the route's error when rendering the page again fails", async () => {
    const { send, next } = setup('<p>page</p>');
    Object.assign(next, { ok: false, html: 'Error: boom\n    at route' });
    send({ type: 'update', version: 'v2' });
    await vi.waitFor(() => expect(document.getElementById('goal-dev-error').textContent).toBe('Error: boom\n    at route'));
    expect(document.querySelector('p').textContent).toBe('page');
  });

  it('closes the stream on pagehide, reopens on persisted pageshow, and shares one stream via BroadcastChannel', async () => {
    document.head.innerHTML = '<link rel="stylesheet" href="/style.css">';
    document.body.innerHTML = '<p>a</p>';
    const listeners = {};
    const streams = [];
    const posted = [];
    let bcInstance;
    let lockCb;
    let released = false;
    class FakeBC {
      constructor(name) {
        this.name = name;
        bcInstance = this;
      }
      postMessage(m) {
        posted.push(m);
      }
    }
    const w = {
      BroadcastChannel: FakeBC,
      navigator: {
        locks: {
          request: (_name, cb) => {
            lockCb = cb;
            return Promise.resolve(cb()).then(() => {
              released = true;
            });
          },
        },
      },
      addEventListener: (ev, fn) => (listeners[ev] = fn),
    };
    hmr(document, w, (url) => {
      const s = { url, closed: false, close() { this.closed = true; } };
      streams.push(s);
      return s;
    });

    expect(streams).toHaveLength(1);
    streams[0].onmessage({ data: JSON.stringify({ type: 'css', version: 'v2' }) });
    expect(posted).toEqual([{ type: 'css', version: 'v2' }]);
    expect(new URL(document.querySelector('link').href).search).toBe('?v=v2');

    // Non-leader tab receives updates over BroadcastChannel
    bcInstance.onmessage({ data: { type: 'css', version: 'v3' } });
    expect(new URL(document.querySelector('link').href).search).toBe('?v=v3');

    // pagehide closes the stream and releases the Web Lock
    listeners.pagehide();
    expect(streams[0].closed).toBe(true);
    await vi.waitFor(() => expect(released).toBe(true));

    // non-persisted pageshow does nothing; persisted pageshow reopens
    listeners.pageshow({ persisted: false });
    expect(streams).toHaveLength(1);
    listeners.pageshow({ persisted: true });
    expect(streams).toHaveLength(2);

    // if pagehide fired before the lock was granted, it returns immediately without opening a stream
    const wQueued = {
      BroadcastChannel: FakeBC,
      navigator: { locks: { request: (_name, cb) => { lockCb = cb; } } },
      addEventListener: (ev, fn) => (listeners[ev] = fn),
    };
    hmr(document, wQueued, (url) => {
      const s = { url, close() {} };
      streams.push(s);
      return s;
    });
    listeners.pagehide();
    expect(lockCb()).toBe(null);
    expect(streams).toHaveLength(2);
  });
});
