// Orden deportivo compartido por Posiciones y Eliminatorias.
// El enfrentamiento directo solo desempata equipos iguales en PTS, DG y GF.
const number = value => Number(value) || 0;
const name = row => String(row.equipo ?? row.eq ?? '');
const group = value => String(value ?? '').trim();
const baseRank = (a, b) => number(b.pts) - number(a.pts) || number(b.dg) - number(a.dg) || number(b.gf) - number(a.gf);
const h2hRank = (a, b) => b.pts - a.pts || b.dg - a.dg || b.gf - a.gf;
const pairKey = (a, b) => [String(a), String(b)].sort().join('|');

export function rankStandings(rows, matches = []) {
  const ranked = [...rows];
  const tiedGroups = new Map();
  for (const row of ranked) {
    const key = JSON.stringify([String(row.categoria), group(row.grupo), number(row.pts), number(row.dg), number(row.gf)]);
    if (!tiedGroups.has(key)) tiedGroups.set(key, []);
    tiedGroups.get(key).push(row);
  }

  const direct = new Map();
  let unresolved = false;
  for (const tied of tiedGroups.values()) {
    if (tied.length < 2) continue;
    const ids = new Set(tied.map(row => String(row.equipo_id)));
    const results = new Map(tied.map(row => [String(row.equipo_id), { pts: 0, dg: 0, gf: 0 }]));
    const played = new Set();
    for (const match of matches) {
      const home = String(match.equipo_local_id), away = String(match.equipo_visitante_id);
      if (String(match.categoria) !== String(tied[0].categoria) || group(match.grupo) !== group(tied[0].grupo)
        || String(match.estado).trim().toUpperCase() !== 'OFICIAL'
        || !ids.has(home) || !ids.has(away) || home === away
        || match.goles_local == null || match.goles_visitante == null) continue;
      const goalsHome = Number(match.goles_local), goalsAway = Number(match.goles_visitante);
      if (!Number.isInteger(goalsHome) || !Number.isInteger(goalsAway)) continue;
      played.add(pairKey(home, away));
      const h = results.get(home), a = results.get(away);
      h.gf += goalsHome; h.dg += goalsHome - goalsAway;
      a.gf += goalsAway; a.dg += goalsAway - goalsHome;
      if (goalsHome > goalsAway) h.pts += 3;
      else if (goalsHome < goalsAway) a.pts += 3;
      else { h.pts += 1; a.pts += 1; }
    }
    const complete = played.size === tied.length * (tied.length - 1) / 2;
    if (!complete) unresolved = true;
    const tieKey = JSON.stringify([String(tied[0].categoria), group(tied[0].grupo), number(tied[0].pts), number(tied[0].dg), number(tied[0].gf)]);
    for (const row of tied) direct.set(row, { complete, tieKey, score: results.get(String(row.equipo_id)) });
    if (complete && tied.some((row, i) => tied.slice(i + 1).some(other => h2hRank(
      results.get(String(row.equipo_id)), results.get(String(other.equipo_id))) === 0))) unresolved = true;
  }

  ranked.sort((a, b) => baseRank(a, b)
    || (direct.get(a)?.complete && direct.get(b)?.complete && direct.get(a).tieKey === direct.get(b).tieKey
      ? h2hRank(direct.get(a).score, direct.get(b).score) : 0)
    || name(a).localeCompare(name(b), 'es'));
  return { rows: ranked, unresolved };
}
