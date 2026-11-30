// OpenAPI 3.1 schema and interactive API docs UI generated from goal.js routes and #strict types.

import { _$e } from './rt.js';

/** Converts a compiled goal.js type (types.js) into a JSON Schema object. */
export function schema(t) {
  if (!t) return {};
  switch (t.k) {
    case 'string':
    case 'number':
    case 'boolean':
    case 'null':
      return { type: t.k };
    case 'lit':
      return { const: t.v };
    case 'array':
      return { type: 'array', items: schema(t.of) };
    case 'union':
      return { anyOf: t.of.map(schema) };
    case 'object': {
      const properties = {};
      const required = [];
      for (const [k, f] of Object.entries(t.fields)) {
        properties[k] = schema(f.type);
        if (!f.optional) required.push(k);
      }
      return { type: 'object', properties, ...(required.length ? { required } : {}) };
    }
    default:
      return {};
  }
}

function bodySchema(input) {
  const content = {};
  if (input.json) content['application/json'] = { schema: schema(input.json) };
  if (input.form) content['application/x-www-form-urlencoded'] = { schema: schema(input.form) };
  return Object.keys(content).length ? { required: true, content } : undefined;
}

/**
 * Generates an OpenAPI 3.1.0 specification from compiled goal.js routes.
 * By default (`include: 'api'`), documents only routes marked `api`; pass `include: 'all'` to
 * include all user routes (excluding internal `/_m/` server-function endpoints).
 */
export function openapi(routes, { title = 'goal.js API', version = '1.0.0', include = 'api' } = {}) {
  const paths = {};
  for (const r of routes) {
    if (include === 'api' ? !r.api : r.path.startsWith('/_m/')) continue;
    const entry = (paths[r.path] ??= {});
    const parameters = [];
    for (const seg of r.path.split('/')) {
      if (!seg.startsWith('{')) continue;
      const name = seg.slice(1, -1);
      parameters.push({ name, in: 'path', required: true, schema: { type: r.types?.[name] === 'number' ? 'number' : 'string' } });
    }
    for (const [loc, bag] of [
      ['query', r.input?.query],
      ['header', r.input?.headers],
    ]) {
      for (const [name, f] of Object.entries(bag?.fields ?? {})) {
        parameters.push({ name, in: loc, required: !f.optional, schema: schema(f.type) });
      }
    }
    const requestBody = r.input ? bodySchema(r.input) : undefined;
    entry[r.method.toLowerCase()] = {
      ...(parameters.length ? { parameters } : {}),
      ...(requestBody ? { requestBody } : {}),
      responses: {
        200: { description: 'OK' },
        ...(r.input ? { 400: { description: 'Bad request' } } : {}),
      },
    };
  }
  return { openapi: '3.1.0', info: { title, version }, paths };
}

/** Self-contained interactive API docs page compliant with goal.js's strict CSP. */
export function docsHtml(specUrl = '/_docs/openapi.json', { title = 'API Docs', nonce = '' } = {}) {
  const safeTitle = _$e(title);
  const safeSpec = JSON.stringify(specUrl);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${safeTitle}</title></head><body style="margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a"><main style="max-width:56rem;margin:2rem auto;padding:0 1.25rem"><header style="display:flex;align-items:baseline;justify-content:space-between;gap:1rem;border-bottom:1px solid #e2e8f0;padding-bottom:1rem"><h1 id="t" style="margin:0;font-size:1.5rem">${safeTitle}</h1><a href="${_$e(specUrl)}" style="font-size:.875rem;color:#2563eb;text-decoration:none">openapi.json</a></header><div id="app" style="margin-top:1.5rem;display:grid;gap:1rem"></div></main><script type="module" nonce="${nonce}">
const COLORS={GET:'#0284c7',POST:'#16a34a',PUT:'#d97706',PATCH:'#9333ea',DELETE:'#dc2626'};
const el=(tag,style,text)=>{const n=document.createElement(tag);if(style)n.setAttribute('style',style);if(text!==undefined)n.textContent=text;return n;};
const spec=await(await fetch(${safeSpec})).json();
document.getElementById('t').textContent=spec.info?.title||'API Docs';
const root=document.getElementById('app');
const paths=Object.entries(spec.paths||{});
if(!paths.length)root.append(el('p','color:#64748b','No API routes defined yet.'));
for(const[path,methods]of paths)for(const[m,op]of Object.entries(methods)){
  const M=m.toUpperCase();
  const card=el('section','border:1px solid #e2e8f0;border-radius:.75rem;background:#fff;padding:1rem 1.25rem');
  const head=el('div','display:flex;align-items:center;gap:.75rem;flex-wrap:wrap');
  head.append(el('span',\`font-size:.75rem;font-weight:700;padding:.2rem .55rem;border-radius:.375rem;color:#fff;background:\${COLORS[M]||'#475569'}\`,M),el('code','font-size:.95rem;font-weight:600',path));
  card.append(head);
  const inputs={};
  const params=op.parameters||[];
  if(params.length){
    const grid=el('div','margin-top:.85rem;display:grid;gap:.5rem');
    for(const p of params){
      const row=el('label','display:grid;grid-template-columns:11rem 1fr;align-items:center;gap:.5rem;font-size:.875rem');
      row.append(el('span','color:#334155',\`\${p.name} (\${p.in}\${p.required?', *':''})\`));
      const inp=el('input','padding:.35rem .6rem;border:1px solid #cbd5e1;border-radius:.375rem;font:inherit');
      inp.placeholder=p.schema?.type||'string';
      inputs[p.in+':'+p.name]=inp;
      row.append(inp);
      grid.append(row);
    }
    card.append(grid);
  }
  const hasJson=op.requestBody?.content?.['application/json'];
  const needsBody=hasJson||['POST','PUT','PATCH'].includes(M);
  let bodyArea;
  if(needsBody){
    if(hasJson)card.append(el('pre','margin:.75rem 0 0;padding:.6rem;background:#f1f5f9;border-radius:.5rem;font-size:.75rem;overflow:auto',JSON.stringify(hasJson.schema,null,2)));
    bodyArea=el('textarea','width:100%;box-sizing:border-box;margin-top:.6rem;padding:.5rem;border:1px solid #cbd5e1;border-radius:.375rem;font:13px/1.4 ui-monospace,monospace;min-height:4.5rem');
    bodyArea.placeholder='{"key":"value"}';
    card.append(bodyArea);
  }
  const bar=el('div','margin-top:.75rem;display:flex;align-items:center;gap:.75rem');
  const btn=el('button','padding:.4rem .85rem;border:0;border-radius:.375rem;background:#0f172a;color:#fff;font-size:.85rem;cursor:pointer','Send');
  const statusEl=el('span','font-size:.85rem;color:#64748b');
  bar.append(btn,statusEl);
  card.append(bar);
  const out=el('pre','margin:.6rem 0 0;padding:.6rem;background:#0f172a;color:#e2e8f0;border-radius:.5rem;font-size:.78rem;overflow:auto;display:none');
  card.append(out);
  btn.onclick=async()=>{
    let u=path;const qs=new URLSearchParams();const hdrs={};
    for(const p of params){
      const v=inputs[p.in+':'+p.name].value;
      if(p.in==='path')u=u.replace('{'+p.name+'}',encodeURIComponent(v||'1'));
      else if(v&&p.in==='query')qs.set(p.name,v);
      else if(v&&p.in==='header')hdrs[p.name]=v;
    }
    const qStr=qs.toString();if(qStr)u+='?'+qStr;
    const init={method:M,headers:hdrs};
    if(bodyArea&&bodyArea.value.trim()){hdrs['content-type']='application/json';init.body=bodyArea.value;}
    const r=await fetch(u,init);
    statusEl.textContent=r.status+' '+r.statusText;
    out.style.display='block';
    out.textContent=await r.text();
  };
  root.append(card);
}
</script></body></html>`;
}
