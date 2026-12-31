import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankStandings } from '../assets/js/standings-ranking.js';

const row = (id, name, pts, dg, gf, grupo = null) => ({
  equipo_id: id, equipo: name, categoria: '2016', grupo, pts, dg, gf
});
const rows = [
  row('reyes', 'SPORT REYES', 4, 3, 6),
  row('jr', 'JR STARS', 3, -1, 2),
  row('pedro', 'PEDRO NOLASCO', 3, -1, 2),
  row('chicos', 'CHICOS DEL BARRIO', 1, -1, 4)
];
const direct = { categoria: '2016', grupo: null, estado: 'OFICIAL',
  equipo_local_id: 'jr', equipo_visitante_id: 'pedro', goles_local: 0, goles_visitante: 2 };

test('2016: Pedro Nolasco wins the direct tie over JR Stars', () => {
  const ranked = rankStandings(rows, [direct]);
  assert.deepEqual(ranked.rows.map(r => r.equipo_id), ['reyes', 'pedro', 'jr', 'chicos']);
  assert.equal(ranked.unresolved, false);
  assert.equal(rows[1].equipo_id, 'jr');
});

test('Scheduled or other-category results cannot break the tie', () => {
  for (const match of [{ ...direct, estado: 'PROGRAMADO' }, { ...direct, categoria: '2015' }]) {
    const ranked = rankStandings(rows, [match]);
    assert.equal(ranked.unresolved, true);
    assert.deepEqual(ranked.rows.slice(1, 3).map(r => r.equipo_id), ['jr', 'pedro']);
  }
});

test('Ties in separate groups use only their own direct matches', () => {
  const grouped = [row('a', 'A', 3, 0, 2, 'A'), row('b', 'B', 3, 0, 2, 'A'),
    row('c', 'C', 3, 0, 2, 'B'), row('d', 'D', 3, 0, 2, 'B')];
  const games = [
    { ...direct, grupo: 'A', equipo_local_id: 'a', equipo_visitante_id: 'b', goles_local: 0, goles_visitante: 1 },
    { ...direct, grupo: 'B', equipo_local_id: 'c', equipo_visitante_id: 'd', goles_local: 2, goles_visitante: 0 }
  ];
  const ranked = rankStandings(grouped, games);
  assert.deepEqual(ranked.rows.filter(r => r.grupo === 'A').map(r => r.equipo_id), ['b', 'a']);
  assert.deepEqual(ranked.rows.filter(r => r.grupo === 'B').map(r => r.equipo_id), ['c', 'd']);
});
