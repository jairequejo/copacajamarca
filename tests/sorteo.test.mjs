import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shuffle, splitGroups, roundRobin, draw } from '../admin/sorteo.js';

const ids = n => Array.from({ length: n }, (_, i) => `e${i}`);

test('Todos contra todos: cada par juega una vez y nadie repite jornada', () => {
  for (let n = 2; n <= 15; n++) {
    const matches = roundRobin(ids(n));
    assert.equal(matches.length, n * (n - 1) / 2);
    assert.equal(new Set(matches.map(m => [m.local, m.visitante].sort().join())).size, matches.length);
    const slots = matches.flatMap(m => [`${m.jornada}:${m.local}`, `${m.jornada}:${m.visitante}`]);
    assert.equal(new Set(slots).size, slots.length);
  }
});
test('Ida y vuelta invierte la localía sin repetir jornada', () => {
  const matches = roundRobin(ids(5), true);
  assert.equal(matches.length, 20);
  assert.equal(new Set(matches.map(m => `${m.local}>${m.visitante}`)).size, 20);
  const slots = matches.flatMap(m => [`${m.jornada}:${m.local}`, `${m.jornada}:${m.visitante}`]);
  assert.equal(new Set(slots).size, slots.length);
});
test('El sorteo conserva a todos los equipos y equilibra los grupos', () => {
  const result = draw(ids(9), { groups: 2 });
  assert.deepEqual(result.groups.map(g => [g.name, g.teams.length]), [['A', 5], ['B', 4]]);
  assert.deepEqual(result.groups.flatMap(g => g.teams).sort(), ids(9).sort());
  for (const m of result.matches) {
    const group = result.groups.find(g => g.name === m.grupo);
    assert.ok(group.teams.includes(m.local) && group.teams.includes(m.visitante));
  }
  assert.equal(draw(ids(4)).groups[0].name, null);
});
test('El sorteo rechaza cantidades insuficientes y mezcla de verdad', () => {
  assert.throws(() => draw(ids(1)), /al menos 2/);
  assert.throws(() => draw(ids(3), { groups: 2 }), /al menos 4/);
  const first = new Set(Array.from({ length: 300 }, () => shuffle(ids(4))[0]));
  assert.equal(first.size, 4);
  assert.deepEqual(splitGroups(ids(4), 2)[1].teams, ['e1', 'e3']);
});
