-- Gestión de campeonatos, equipos y sorteos desde el panel de administración.
-- Ejecutar COMPLETO en Supabase > SQL Editor. Puede repetirse sin duplicar nada.
-- No borra campeonatos, equipos, partidos ni resultados existentes.
begin;

alter table public.torneos
  add column if not exists etapa text,
  add column if not exists temporada integer,
  add column if not exists finalizado_at timestamptz;

-- Completa etapa y temporada de los campeonatos anteriores a partir de sus partidos.
update public.torneos t
set etapa = coalesce(t.etapa, x.etapa), temporada = coalesce(t.temporada, x.temporada)
from (select torneo_id, max(etapa) etapa, max(temporada) temporada
      from public.partidos group by torneo_id) x
where x.torneo_id = t.id and (t.etapa is null or t.temporada is null);

-- 'ACTIVO' es el único campeonato visible en la web; cualquier otro queda 'INACTIVO'.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.torneos'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%estado%'
      and pg_get_constraintdef(oid) not ilike '%INACTIVO%'
  loop
    execute format('alter table public.torneos drop constraint %I', c.conname);
  end loop;
end $$;
create unique index if not exists torneos_un_solo_activo
  on public.torneos (estado) where estado = 'ACTIVO';

create or replace function public.exigir_admin_panel() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_admin_panel() then
    raise exception 'Tu cuenta no está autorizada como administradora.' using errcode = '42501';
  end if;
end $$;

create or replace function public.admin_torneos() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_admin_panel();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id, 'nombre', t.nombre, 'etapa', t.etapa, 'temporada', t.temporada,
      'activo', t.estado = 'ACTIVO', 'finalizado_at', t.finalizado_at, 'created_at', t.created_at,
      'equipos', (select count(distinct i.equipo_id) from public.inscripciones_equipos i where i.torneo_id = t.id),
      'categorias', (select count(distinct c.categoria) from (
          select i.categoria from public.inscripciones_equipos i where i.torneo_id = t.id
          union select p.categoria from public.partidos p where p.torneo_id = t.id) c),
      'partidos', (select count(*) from public.partidos p where p.torneo_id = t.id)
        + (select count(*) from public.eliminatorias_partidos e where e.torneo_id = t.id and e.archivado_at is null),
      'pendientes', (select count(*) from public.partidos p where p.torneo_id = t.id and p.estado not in ('OFICIAL','FINALIZADO'))
        + (select count(*) from public.eliminatorias_partidos e where e.torneo_id = t.id and e.archivado_at is null and e.estado <> 'OFICIAL')
    ) order by (t.estado = 'ACTIVO') desc, t.created_at desc)
    from public.torneos t), '[]'::jsonb);
end $$;

create or replace function public.admin_torneo_detalle(p_torneo uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_admin_panel();
  return jsonb_build_object(
    'inscripciones', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'equipo_id', i.equipo_id, 'nombre', e.nombre,
        'logo_url', e.logo_url, 'categoria', i.categoria, 'grupo', i.grupo) order by i.categoria, i.grupo, e.nombre)
      from public.inscripciones_equipos i join public.equipos e on e.id = i.equipo_id
      where i.torneo_id = p_torneo), '[]'::jsonb),
    'partidos', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'categoria', p.categoria, 'grupo', p.grupo,
        'jornada', p.jornada, 'estado', p.estado, 'local', l.nombre, 'visitante', v.nombre,
        'goles_local', p.goles_local, 'goles_visitante', p.goles_visitante)
        order by p.categoria, p.jornada, p.grupo, l.nombre)
      from public.partidos p
      left join public.equipos l on l.id = p.equipo_local_id
      left join public.equipos v on v.id = p.equipo_visitante_id
      where p.torneo_id = p_torneo), '[]'::jsonb),
    'eliminatorias', coalesce((
      select jsonb_agg(distinct e.categoria) from public.eliminatorias_partidos e
      where e.torneo_id = p_torneo), '[]'::jsonb));
end $$;

create or replace function public.admin_guardar_torneo(
  p_id uuid, p_nombre text, p_etapa text, p_temporada integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_nombre text := btrim(coalesce(p_nombre, '')); v_etapa text := btrim(coalesce(p_etapa, ''));
begin
  perform public.exigir_admin_panel();
  if length(v_nombre) not between 3 and 80 then raise exception 'Escribe un nombre de 3 a 80 letras.'; end if;
  if length(v_etapa) not between 3 and 40 then raise exception 'Escribe la etapa, por ejemplo Apertura.'; end if;
  if p_temporada is null or p_temporada not between 2000 and 2100 then raise exception 'Escribe un año válido.'; end if;
  if exists (select 1 from public.torneos where lower(nombre) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'Ya existe un campeonato con ese nombre.';
  end if;
  if p_id is null then
    v_id := gen_random_uuid();
    insert into public.torneos (id, nombre, estado, etapa, temporada)
    values (v_id, v_nombre, 'INACTIVO', v_etapa, p_temporada);
  else
    update public.torneos set nombre = v_nombre, etapa = v_etapa, temporada = p_temporada where id = p_id;
    if not found then raise exception 'Ese campeonato ya no existe. Actualiza la lista.'; end if;
    update public.partidos set etapa = v_etapa, temporada = p_temporada
    where torneo_id = p_id and (etapa, temporada) is distinct from (v_etapa, p_temporada);
  end if;
  return v_id;
end $$;

-- Cambia en un solo paso el campeonato que ven la web y las mesas.
create or replace function public.admin_activar_torneo(p_torneo uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_admin_panel();
  perform pg_advisory_xact_lock(hashtextextended('torneo-activo', 0));
  if not exists (select 1 from public.torneos where id = p_torneo) then
    raise exception 'Ese campeonato ya no existe. Actualiza la lista.';
  end if;
  if exists (select 1 from public.partidos p join public.torneos t on t.id = p.torneo_id
      where t.estado = 'ACTIVO' and t.id <> p_torneo and p.estado = 'EN_VIVO')
    or exists (select 1 from public.eliminatorias_partidos p join public.torneos t on t.id = p.torneo_id
      where t.estado = 'ACTIVO' and t.id <> p_torneo and p.estado = 'EN_VIVO' and p.archivado_at is null) then
    raise exception 'Hay un partido en vivo en el campeonato actual. Ciérralo antes de cambiar.';
  end if;
  update public.torneos set estado = 'INACTIVO' where estado = 'ACTIVO' and id <> p_torneo;
  update public.torneos set estado = 'ACTIVO' where id = p_torneo;
end $$;

create or replace function public.admin_finalizar_torneo(p_torneo uuid, p_finalizado boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_admin_panel();
  if p_finalizado and (
    exists (select 1 from public.partidos where torneo_id = p_torneo and estado in ('EN_VIVO','EN_REVISION'))
    or exists (select 1 from public.eliminatorias_partidos where torneo_id = p_torneo and archivado_at is null and estado in ('EN_VIVO','EN_REVISION'))
  ) then raise exception 'Hay partidos en vivo o por aprobar. Complétalos antes de finalizar.'; end if;
  update public.torneos set finalizado_at = case when p_finalizado then coalesce(finalizado_at, now()) end where id = p_torneo;
  if not found then raise exception 'Ese campeonato ya no existe. Actualiza la lista.'; end if;
end $$;

-- Solo elimina campeonatos creados por error: ocultos y sin ningún partido.
create or replace function public.admin_eliminar_torneo(p_torneo uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_admin_panel();
  if exists (select 1 from public.torneos where id = p_torneo and estado = 'ACTIVO') then
    raise exception 'No se puede eliminar el campeonato que se muestra en la web.';
  end if;
  if exists (select 1 from public.partidos where torneo_id = p_torneo)
    or exists (select 1 from public.eliminatorias_partidos where torneo_id = p_torneo) then
    raise exception 'Este campeonato tiene partidos y no se puede eliminar.';
  end if;
  delete from public.inscripciones_equipos where torneo_id = p_torneo;
  delete from public.torneos where id = p_torneo;
end $$;

create or replace function public.admin_guardar_equipo(p_id uuid, p_nombre text, p_logo_url text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_nombre text := upper(regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g'));
begin
  perform public.exigir_admin_panel();
  if length(v_nombre) not between 2 and 60 then raise exception 'Escribe un nombre de 2 a 60 letras.'; end if;
  if p_logo_url is not null and p_logo_url !~ '^https://' then raise exception 'El escudo no es válido.'; end if;
  if exists (select 1 from public.equipos where upper(nombre) = v_nombre and id is distinct from p_id) then
    raise exception 'Ya existe un equipo con ese nombre.';
  end if;
  if p_id is null then
    v_id := gen_random_uuid();
    insert into public.equipos (id, nombre, logo_url) values (v_id, v_nombre, p_logo_url);
  else
    update public.equipos set nombre = v_nombre, logo_url = coalesce(p_logo_url, logo_url) where id = p_id;
    if not found then raise exception 'Ese equipo ya no existe. Actualiza la lista.'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.admin_inscribir_equipos(p_torneo uuid, p_categoria text, p_equipos uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare v_cat text := btrim(coalesce(p_categoria, '')); v_total integer;
begin
  perform public.exigir_admin_panel();
  if length(v_cat) not between 1 and 40 then raise exception 'Escribe la categoría.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_torneo::text || ':' || v_cat, 0));
  if not exists (select 1 from public.torneos where id = p_torneo and finalizado_at is null) then
    raise exception 'Este campeonato está finalizado. Reábrelo para hacer cambios.';
  end if;
  if exists (select 1 from public.partidos where torneo_id = p_torneo and categoria = v_cat) then
    raise exception 'La categoría % ya tiene partidos. Quita el sorteo antes de agregar equipos.', v_cat;
  end if;
  insert into public.inscripciones_equipos (id, torneo_id, equipo_id, categoria)
  select gen_random_uuid(), p_torneo, e.id, v_cat from public.equipos e
  where e.id = any(p_equipos) and not exists (
    select 1 from public.inscripciones_equipos i
    where i.torneo_id = p_torneo and i.equipo_id = e.id and i.categoria = v_cat);
  get diagnostics v_total = row_count;
  return v_total;
end $$;

create or replace function public.admin_retirar_equipo(p_inscripcion uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.inscripciones_equipos;
begin
  perform public.exigir_admin_panel();
  select * into i from public.inscripciones_equipos where id = p_inscripcion;
  if not found then raise exception 'Ese equipo ya no está inscrito. Actualiza la lista.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(i.torneo_id::text || ':' || i.categoria, 0));
  if exists (select 1 from public.torneos where id = i.torneo_id and finalizado_at is not null) then
    raise exception 'Este campeonato está finalizado. Reábrelo para hacer cambios.';
  end if;
  if exists (select 1 from public.partidos p where p.torneo_id = i.torneo_id and p.categoria = i.categoria
      and i.equipo_id in (p.equipo_local_id, p.equipo_visitante_id)) then
    raise exception 'Ese equipo ya tiene partidos. Quita el sorteo antes de retirarlo.';
  end if;
  delete from public.inscripciones_equipos where id = p_inscripcion;
end $$;

-- Guarda grupos y partidos de una categoría en una sola operación.
-- p_grupos: [{"equipo_id":uuid,"grupo":"A"|null}]  p_partidos: [{"local":uuid,"visitante":uuid,"jornada":1}]
-- Con ambos vacíos de grupo y partidos, quita el sorteo. Nunca toca una categoría con partidos jugados.
create or replace function public.admin_guardar_sorteo(
  p_torneo uuid, p_categoria text, p_grupos jsonb, p_partidos jsonb, p_reemplazar boolean default false
) returns integer language plpgsql security definer set search_path = '' as $$
declare t public.torneos; v_total integer;
begin
  perform public.exigir_admin_panel();
  perform pg_advisory_xact_lock(hashtextextended(p_torneo::text || ':' || p_categoria, 0));
  select * into t from public.torneos where id = p_torneo;
  if not found then raise exception 'Ese campeonato ya no existe. Actualiza la lista.'; end if;
  if t.finalizado_at is not null then raise exception 'Este campeonato está finalizado. Reábrelo para hacer cambios.'; end if;
  if exists (select 1 from public.partidos where torneo_id = p_torneo and categoria = p_categoria and estado <> 'PROGRAMADO')
    or exists (select 1 from public.eliminatorias_partidos where torneo_id = p_torneo and categoria = p_categoria) then
    raise exception 'La categoría % ya tiene partidos jugados. No se puede volver a sortear.', p_categoria;
  end if;
  if not p_reemplazar and exists (select 1 from public.partidos where torneo_id = p_torneo and categoria = p_categoria) then
    raise exception 'La categoría % ya tiene un sorteo guardado. Actualiza la lista.', p_categoria;
  end if;
  if (select count(*) from jsonb_array_elements(p_grupos)) <>
     (select count(*) from public.inscripciones_equipos where torneo_id = p_torneo and categoria = p_categoria)
    or exists (select 1 from public.inscripciones_equipos i where i.torneo_id = p_torneo and i.categoria = p_categoria
      and not exists (select 1 from jsonb_array_elements(p_grupos) g where (g->>'equipo_id')::uuid = i.equipo_id)) then
    raise exception 'Los equipos inscritos cambiaron. Actualiza y vuelve a sortear.';
  end if;
  update public.inscripciones_equipos i set grupo = nullif(g->>'grupo', '')
  from jsonb_array_elements(p_grupos) g
  where i.torneo_id = p_torneo and i.categoria = p_categoria and i.equipo_id = (g->>'equipo_id')::uuid;
  if exists (
    select 1 from jsonb_array_elements(p_partidos) m
    left join public.inscripciones_equipos l on l.torneo_id = p_torneo and l.categoria = p_categoria and l.equipo_id = (m->>'local')::uuid
    left join public.inscripciones_equipos v on v.torneo_id = p_torneo and v.categoria = p_categoria and v.equipo_id = (m->>'visitante')::uuid
    where l.id is null or v.id is null or l.id = v.id or l.grupo is distinct from v.grupo
      or coalesce((m->>'jornada')::integer, 0) < 1)
    or exists (select 1 from jsonb_array_elements(p_partidos) m group by m->>'local', m->>'visitante' having count(*) > 1) then
    raise exception 'El sorteo tiene un partido que no es válido. Vuelve a sortear.';
  end if;
  delete from public.partidos where torneo_id = p_torneo and categoria = p_categoria;
  insert into public.partidos (id, torneo_id, equipo_local_id, equipo_visitante_id, categoria, grupo, jornada, estado, etapa, temporada)
  select gen_random_uuid(), p_torneo, l.equipo_id, (m->>'visitante')::uuid, p_categoria, l.grupo,
    (m->>'jornada')::integer, 'PROGRAMADO', t.etapa, t.temporada
  from jsonb_array_elements(p_partidos) m
  join public.inscripciones_equipos l on l.torneo_id = p_torneo and l.categoria = p_categoria and l.equipo_id = (m->>'local')::uuid;
  get diagnostics v_total = row_count;
  return v_total;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_torneos()', 'admin_torneo_detalle(uuid)', 'admin_guardar_torneo(uuid,text,text,integer)',
    'admin_activar_torneo(uuid)', 'admin_finalizar_torneo(uuid,boolean)', 'admin_eliminar_torneo(uuid)',
    'admin_guardar_equipo(uuid,text,text)', 'admin_inscribir_equipos(uuid,text,uuid[])',
    'admin_retirar_equipo(uuid)', 'admin_guardar_sorteo(uuid,text,jsonb,jsonb,boolean)'
  ] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  revoke all on function public.exigir_admin_panel() from public, anon, authenticated;
end $$;

-- Permite a la cuenta administradora subir escudos al depósito público "equipos".
do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists equipos_escudos_admin on storage.objects;
    create policy equipos_escudos_admin on storage.objects for insert to authenticated
      with check (bucket_id = 'equipos' and public.es_admin_panel());
  end if;
exception when insufficient_privilege then
  raise notice 'No se pudo crear el permiso de escudos; el resto quedó activado.';
end $$;

notify pgrst, 'reload schema';
commit;
