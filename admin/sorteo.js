/* Sorteo de grupos y calendario todos contra todos. Sin acceso a la base de datos. */
const cryptoIndex = max => {
  // Descarta los valores sobrantes para que todos los equipos tengan la misma probabilidad.
  const limit = Math.floor(0x100000000 / max) * max;
  const box = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(box); while (box[0] >= limit);
  return box[0] % max;
};

export function shuffle(items, pick = cryptoIndex) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/* Reparte en orden: con cantidades impares los primeros grupos llevan un equipo más. */
export function splitGroups(teams, count) {
  if (count === 1) return [{ name: null, teams: [...teams] }];
  return Array.from({ length: count }, (_, g) => ({
    name: String.fromCharCode(65 + g),
    teams: teams.filter((_, i) => i % count === g),
  }));
}

/* Método del círculo: cada equipo juega como máximo una vez por jornada. */
export function roundRobin(teams, twoLegs = false) {
  const list = teams.length % 2 ? [...teams, null] : [...teams];
  const rounds = list.length - 1, matches = [];
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < list.length / 2; i++) {
      const a = list[i], b = list[list.length - 1 - i];
      if (a === null || b === null) continue;
      const swap = i === 0 ? round % 2 === 1 : i % 2 === 1;
      matches.push({ local: swap ? b : a, visitante: swap ? a : b, jornada: round + 1 });
    }
    list.splice(1, 0, list.pop());
  }
  if (twoLegs) matches.push(...matches.map(m => ({ local: m.visitante, visitante: m.local, jornada: m.jornada + rounds })));
  return matches;
}

/* Las semifinales del sitio admiten una tabla de 4 o más, o dos grupos de 2 o más. */
export function drawProblem(total, groups) {
  if (total < 2) return 'Inscribe al menos 2 equipos para sortear.';
  if (groups === 2 && total < 4) return 'Para dos grupos necesitas al menos 4 equipos.';
  return '';
}

export function draw(teamIds, { groups = 1, twoLegs = false, pick } = {}) {
  const problem = drawProblem(teamIds.length, groups);
  if (problem) throw new Error(problem);
  const result = splitGroups(shuffle(teamIds, pick), groups);
  return {
    groups: result,
    matches: result.flatMap(group => roundRobin(group.teams, twoLegs).map(match => ({ ...match, grupo: group.name })))
      .sort((a, b) => a.jornada - b.jornada),
  };
}
