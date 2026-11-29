import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from '../.local-work/tmp/mesa-test/node_modules/jsdom/lib/api.js';
import { normalizeLiveMatch, liveResultText, liveScoreSummary, isRecentLiveMatch } from '../assets/js/vivo-model.js';

test('Live cards actually render penalties, winner emphasis and the corrected winner after a refresh',async()=>{
  const knockout={id:'semi',estado:'EN_REVISION',categoria:'2014',fase:'SF1',goles_local:1,goles_visitante:1,
    penales_local:4,penales_visitante:3,fecha_hora:'2020-01-01T10:00:00Z',updated_at:new Date().toISOString(),equipo_local:{nombre:'Local <Club>'},equipo_visitante:{nombre:'Visitante'}};
  let selectedFields;
  const client={from(table){return {select(fields){if(table==='eliminatorias_partidos')selectedFields=fields;return this;},eq(){return this;},
    order:async()=>({data:table==='eliminatorias_partidos'?[{...knockout}]:[],error:null})};}};
  const html=await readFile('vivo/index.html','utf8');
  const source=(await readFile('assets/js/vivo.js','utf8')).replace(/^import .*;\r?\n/gm,'');
  const dom=new JSDOM(html,{url:'http://localhost/vivo/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom,doc=window.document;
  Object.assign(window,{supabase:client,normalizeLiveMatch,liveResultText,liveScoreSummary,isRecentLiveMatch,activeTournamentId:async()=> 'regional'});
  let interval;
  window.setInterval=callback=>{interval=callback;return 1;};window.clearInterval=()=>{};
  try {
    window.eval(source);
    const wait=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}assert.fail('Expected live card update');};
    await wait(()=>doc.querySelector('.match-card'));
    assert.match(selectedFields,/penales_local, penales_visitante/);
    assert.equal(doc.querySelector('.score-penalties').textContent,'Penales 4 – 3');
    assert.equal(doc.querySelector('.team.local').classList.contains('winner'),true);
    assert.equal(doc.querySelector('.team.visitante').classList.contains('loser'),true);
    assert.equal(doc.querySelector('.match-result-line').textContent,'Ganó Local <Club> por penales');
    assert.equal(doc.querySelector('club'),null);
    knockout.penales_local=3;knockout.penales_visitante=4;
    // The existing refresh timer re-fetches the result and must notice penalty-only edits.
    for(let i=0;i<30;i++) interval();
    await wait(()=>doc.querySelector('.team.visitante.winner'));
    assert.equal(doc.querySelector('.score-penalties').textContent,'Penales 3 – 4');
    assert.equal(doc.querySelector('.match-result-line').textContent,'Ganó Visitante por penales');
  } finally {window.close();}
});

test('One venue filter covers matches with the same place and pitch, including a missing place',async()=>{
  const venue='Grass Sintético El Bosque';
  const date=new Date().toISOString();
  const base={fecha_hora:date,categoria:'2016',estado:'PROGRAMADO',equipo_local:{nombre:'Local'},equipo_visitante:{nombre:'Visitante'}};
  const client={from(table){return {select(){return this;},eq(){return this;},order:async()=>({
    data:table==='partidos'?[{...base,id:'regular',jornada:1,lugar:venue,cancha:venue}]:[{...base,id:'final',fase:'F',cancha:venue}],error:null
  })};}};
  const html=await readFile('vivo/index.html','utf8');
  const source=(await readFile('assets/js/vivo.js','utf8')).replace(/^import .*;\r?\n/gm,'');
  const dom=new JSDOM(html,{url:'http://localhost/vivo/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom,doc=window.document;
  Object.assign(window,{supabase:client,normalizeLiveMatch,liveResultText,liveScoreSummary,isRecentLiveMatch,activeTournamentId:async()=> 'regional'});
  window.setInterval=()=>1;window.clearInterval=()=>{};
  try {
    window.eval(source);
    for(let i=0;i<100 && doc.querySelectorAll('.match-card').length!==2;i++) await new Promise(r=>setTimeout(r,5));
    assert.equal(doc.querySelectorAll('.match-card').length,2);
    assert.equal(doc.querySelector('#filterCancha').closest('.filter-row').style.display,'none');
    const venueButton=[...doc.querySelectorAll('#filterLugar .filter-btn')].find(btn=>btn.dataset.filter===venue);
    assert.ok(venueButton);
    venueButton.click();
    assert.equal(doc.querySelectorAll('.match-card').length,2);
  } finally {window.close();}
});
