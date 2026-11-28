import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from '../.local-work/tmp/mesa-test/node_modules/jsdom/lib/api.js';

test('Temporary access shows active tournament PDFs without querying people or identity photos', async () => {
  const calls = [];
  const client = { from(table) {
    calls.push(table);
    if (table === 'personas') throw new Error('Temporary access must not query people');
    const data = table === 'inscripciones_equipos'
      ? [{ equipo_id:'team-1', categoria:'2015' }]
      : table === 'equipos'
        ? [{ id:'team-1', nombre:'Equipo de prueba', logo_url:null }]
        : null;
    const q = {
      select() { return q; }, eq() { return q; }, in() { return q; },
      single:async() => ({ data:{ id:'regional', nombre:'Etapa Regional 2026' }, error:null }),
      then(resolve, reject) { return Promise.resolve({ data, error:null }).then(resolve, reject); },
    };
    return q;
  } };
  const html = await readFile('fichas/index.html', 'utf8');
  const source = (await readFile('fichas/fichas.js', 'utf8')).replace(/^import .*;\r?\n/gm, '');
  const dom = new JSDOM(html, { url:'https://copacajamarca.com/fichas/', runScripts:'outside-only' });
  const { window } = dom, document = window.document;
  window.supabase = client;
  window.fetch = async (_url, options) => {
    assert.equal(options.method, 'HEAD');
    return { ok:true };
  };
  const waitFor = async predicate => {
    for (let i=0;i<100;i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.fail('The temporary view did not render');
  };
  try {
    window.eval(source);
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    const input = document.getElementById('dni-input-single');
    input.value = '000000000';
    input.dispatchEvent(new window.Event('input', { bubbles:true }));
    document.getElementById('form-login').dispatchEvent(new window.Event('submit', { bubbles:true, cancelable:true }));
    await waitFor(() => document.querySelector('#view-equipos .grid-card'));
    assert.equal(document.getElementById('search-section').style.display, 'none');
    document.querySelector('#view-equipos .grid-card').click();
    document.querySelector('#view-categorias .grid-card').click();
    await waitFor(() => document.querySelector('#view-jugadores .btn-ficha-general'));
    assert.match(document.querySelector('#view-jugadores a').href, /visor\.html/);
    document.getElementById('btn-back').click();
    document.getElementById('btn-back').click();
    assert.equal(document.getElementById('search-section').style.display, 'none');
    assert.deepEqual(calls, ['view_torneo_activo','inscripciones_equipos','equipos']);
    assert.doesNotMatch(document.getElementById('view-jugadores').textContent, /DNI|Descargar/);
  } finally {
    window.close();
  }
});
