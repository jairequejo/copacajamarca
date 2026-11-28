-- Permite inscribir un mismo equipo y categoría en ediciones distintas.
alter table public.inscripciones_equipos
  drop constraint if exists inscripciones_equipo_id_categoria_key;
alter table public.inscripciones_equipos
  add constraint inscripciones_torneo_equipo_categoria_key
  unique (torneo_id, equipo_id, categoria);

-- Conserva los partidos históricos sin marcador y los retira del flujo actual.
alter table public.eliminatorias_partidos
  add column if not exists archivado_at timestamptz;

-- La edición de cada partido debe quedar explícita.
alter table public.partidos
  add column if not exists etapa text,
  add column if not exists temporada integer;
update public.partidos
set etapa = coalesce(etapa, 'Clausura'),
    temporada = coalesce(temporada, 2026)
where etapa is null or temporada is null;
alter table public.partidos
  alter column etapa set default 'Regional',
  alter column temporada set default 2026;

-- El cliente público consulta la edición vigente sin exponer la tabla de torneos.
create or replace view public.view_torneo_activo as
select id, nombre from public.torneos where estado = 'ACTIVO';
grant select on public.view_torneo_activo to anon, authenticated;

-- Posiciones solo de la edición vigente y de resultados oficiales.
create or replace view public.view_posiciones as
with activo as (
  select id from public.torneos where estado = 'ACTIVO'
), equipos_activos as (
  select i.equipo_id, i.categoria, i.grupo
  from public.inscripciones_equipos i join activo a on a.id = i.torneo_id
  union
  select p.equipo_local_id, p.categoria, p.grupo
  from public.partidos p join activo a on a.id = p.torneo_id
  union
  select p.equipo_visitante_id, p.categoria, p.grupo
  from public.partidos p join activo a on a.id = p.torneo_id
), partidos_calculados as (
  select p.id partido_id, p.categoria, p.equipo_local_id equipo_id,
         p.goles_local goles_favor, p.goles_visitante goles_contra
  from public.partidos p join activo a on a.id = p.torneo_id
  where p.estado = 'OFICIAL' and p.goles_local is not null and p.goles_visitante is not null
  union all
  select p.id, p.categoria, p.equipo_visitante_id,
         p.goles_visitante, p.goles_local
  from public.partidos p join activo a on a.id = p.torneo_id
  where p.estado = 'OFICIAL' and p.goles_local is not null and p.goles_visitante is not null
)
select ea.categoria, ea.grupo, e.nombre equipo, ea.equipo_id, e.logo_url,
       count(p.partido_id)::integer pj,
       coalesce(sum(case when p.goles_favor > p.goles_contra then 1 else 0 end), 0)::integer pg,
       coalesce(sum(case when p.goles_favor = p.goles_contra then 1 else 0 end), 0)::integer pe,
       coalesce(sum(case when p.goles_favor < p.goles_contra then 1 else 0 end), 0)::integer pp,
       coalesce(sum(p.goles_favor), 0)::integer gf,
       coalesce(sum(p.goles_contra), 0)::integer gc,
       (coalesce(sum(p.goles_favor), 0) - coalesce(sum(p.goles_contra), 0))::integer dg,
       coalesce(sum(case when p.goles_favor > p.goles_contra then 3
                         when p.goles_favor = p.goles_contra then 1 else 0 end), 0)::integer pts
from equipos_activos ea
left join partidos_calculados p on p.equipo_id = ea.equipo_id and p.categoria = ea.categoria
join public.equipos e on e.id = ea.equipo_id
group by ea.equipo_id, ea.categoria, ea.grupo, e.nombre, e.logo_url;
