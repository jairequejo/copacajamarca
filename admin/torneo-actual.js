/* Campeonato que se muestra en la web, con sus categorías y grupos. */
export async function loadTorneoActual(client) {
  const { data: torneo, error } = await client.from('torneos').select('*').eq('estado', 'ACTIVO').maybeSingle();
  if (error) throw error;
  if (!torneo) throw new Error('No hay un campeonato activo. Elige uno en Campeonatos.');
  const [inscritos, partidos] = await Promise.all([
    client.from('inscripciones_equipos').select('equipo_id,categoria,grupo').eq('torneo_id', torneo.id),
    client.from('partidos').select('categoria,jornada,estado').eq('torneo_id', torneo.id).limit(5000),
  ]);
  if (inscritos.error) throw inscritos.error;
  if (partidos.error) throw partidos.error;
  return {
    ...torneo,
    // Antes de activar la gestión de campeonatos estas columnas no existen.
    etapa: torneo.etapa || 'Regional',
    temporada: torneo.temporada || 2026,
    inscripciones: inscritos.data,
    partidos: partidos.data,
    categorias: [...new Set([...inscritos.data, ...partidos.data].map(r => String(r.categoria)))].filter(Boolean).sort(),
  };
}

/* Un partido debe llevar el grupo de sus equipos para no duplicarlos en Posiciones. */
export function grupoDelPartido(torneo, categoria, localId, visitanteId) {
  const find = id => torneo.inscripciones.find(i => i.equipo_id === id && String(i.categoria) === String(categoria));
  const local = find(localId), visitante = find(visitanteId);
  if (!local || !visitante) return null;
  if ((local.grupo || null) !== (visitante.grupo || null)) throw new Error('Los equipos están en grupos distintos. Los cruces entre grupos se registran en Eliminatorias.');
  return local.grupo || null;
}

export const horaPeru = iso => {
  if (!iso) return { fecha: '', hora: '' };
  const [fecha, hora] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)).split(' ');
  return { fecha, hora };
};
export const isoPeru = (fecha, hora) => new Date(`${fecha}T${hora}:00-05:00`).toISOString();
