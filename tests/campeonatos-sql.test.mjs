import { test } from 'node:test';
import { PGlite } from '../.local-work/tmp/knockout-sql-test/node_modules/@electric-sql/pglite/dist/index.js';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { draw } from '../admin/sorteo.js';

const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const admin = uid(1), outsider = uid(2), activo = uid(10), viejo = uid(11);
const equipos = Array.from({ length: 6 }, (_, i) => uid(100 + i));

test('Campeonatos: crear, editar, activar, inscribir, sortear y permisos', async () => {
  const db = new PGlite();
  const one = async (sql, args) => Object.values((await db.query(sql, args)).rows[0])[0];
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema storage;
    create table auth.users(id uuid primary key); insert into auth.users values('${admin}'),('${outsider}');
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated;
    create table storage.objects(id uuid, bucket_id text);
    create table torneos(id uuid primary key default gen_random_uuid(), nombre text not null, estado text not null check (estado in ('ACTIVO','CERRADO')), created_at timestamptz default now());
    create table equipos(id uuid primary key default gen_random_uuid(), nombre text not null, logo_url text, created_at timestamptz default now());
    create table inscripciones_equipos(id uuid primary key default gen_random_uuid(), equipo_id uuid references equipos(id), categoria text, grupo text, torneo_id uuid references torneos(id), unique(torneo_id,equipo_id,categoria));
    create table partidos(id uuid primary key default gen_random_uuid(), torneo_id uuid, equipo_local_id uuid, equipo_visitante_id uuid, categoria text, grupo text, jornada int, estado text, goles_local int, goles_visitante int, etapa text default 'Regional', temporada int default 2026);
    create table eliminatorias_partidos(id uuid primary key default gen_random_uuid(), torneo_id uuid, categoria text, estado text, archivado_at timestamptz);
    create table panel_admins(user_id uuid primary key, activo boolean); insert into panel_admins values('${admin}',true);
    create function es_admin_panel() returns boolean language sql stable security definer as $$select exists(select 1 from public.panel_admins where user_id=auth.uid() and activo)$$;
    insert into torneos(id,nombre,estado) values('${activo}','Etapa Regional 2026','ACTIVO'),('${viejo}','Clausura 2026','CERRADO');
    insert into equipos(id,nombre) values ${equipos.map((id, i) => `('${id}','EQUIPO ${i}')`).join(',')};
    insert into partidos(torneo_id,equipo_local_id,equipo_visitante_id,categoria,jornada,estado,goles_local,goles_visitante,etapa) values('${activo}','${equipos[0]}','${equipos[1]}','2014',1,'OFICIAL',2,1,'Regional'),('${viejo}','${equipos[0]}','${equipos[1]}','2014',1,'OFICIAL',2,1,'Clausura');
  `);
  const antes = (await db.query('select * from partidos order by id')).rows;
  const sql = await readFile('supabase/migrations/20261230000100_campeonatos_admin.sql', 'utf8');
  await db.exec(sql); await db.exec(sql);
  assert.deepEqual((await db.query('select * from partidos order by id')).rows, antes);
  const as = async id => db.exec(`reset role; select set_config('request.jwt.claim.sub','${id}',false); set role authenticated;`);

  await as(outsider);
  await assert.rejects(db.query('select admin_torneos()'), /no está autorizada/);
  await assert.rejects(db.query("select admin_guardar_equipo(null,'X EQUIPO')"), /no está autorizada/);
  await assert.rejects(db.query('select exigir_admin_panel()'), /permission denied/);
  await db.exec('reset role; set role anon;');
  await assert.rejects(db.query('select admin_torneos()'), /permission denied/);

  await as(admin);
  let lista = await one('select admin_torneos()');
  assert.deepEqual(lista.map(t => [t.nombre, t.activo, t.etapa, t.partidos]), [['Etapa Regional 2026', true, 'Regional', 1], ['Clausura 2026', false, 'Clausura', 1]]);
  const nuevo = await one("select admin_guardar_torneo(null,' Apertura 2027 ','Apertura',2027)");
  await assert.rejects(db.query("select admin_guardar_torneo(null,'apertura 2027','Apertura',2027)"), /Ya existe/);
  await assert.rejects(db.query("select admin_guardar_torneo(null,'Otro','Apertura',12)"), /año/);

  const equipo = await one("select admin_guardar_equipo(null,'  nuevo   club ')");
  await db.exec('reset role');
  assert.equal(await one('select nombre from equipos where id=$1', [equipo]), 'NUEVO CLUB');
  await as(admin);
  await assert.rejects(db.query("select admin_guardar_equipo(null,'Nuevo Club')"), /Ya existe/);

  const inscritos = [...equipos.slice(0, 5), equipo];
  assert.equal(await one("select admin_inscribir_equipos($1,'2015',$2)", [nuevo, inscritos]), 6);
  assert.equal(await one("select admin_inscribir_equipos($1,'2015',$2)", [nuevo, inscritos]), 0);
  await assert.rejects(db.query("select admin_inscribir_equipos($1,'2014',$2)", [activo, [equipos[3]]]), /ya tiene partidos/);

  const guardar = (r, reemplazar = false) => one("select admin_guardar_sorteo($1,'2015',$2,$3,$4)", [nuevo,
    JSON.stringify(r.groups.flatMap(g => g.teams.map(equipo_id => ({ equipo_id, grupo: g.name })))), JSON.stringify(r.matches), reemplazar]);
  const sorteo = draw(inscritos, { groups: 2 });
  assert.equal(await guardar(sorteo), 6);
  await assert.rejects(guardar(sorteo), /ya tiene un sorteo/);
  assert.equal(await guardar(draw(inscritos), true), 15);
  const malo = draw(inscritos, { groups: 2 });
  malo.matches[0].visitante = malo.groups[malo.matches[0].grupo === 'A' ? 1 : 0].teams[0];
  await assert.rejects(guardar(malo, true), /no es válido/);
  let detalle = await one('select admin_torneo_detalle($1)', [nuevo]);
  assert.equal(detalle.partidos.length, 15);
  assert.ok(detalle.inscripciones.every(i => i.grupo === null));
  await assert.rejects(db.query('select admin_retirar_equipo($1)', [detalle.inscripciones[0].id]), /ya tiene partidos/);
  await assert.rejects(db.query('select admin_eliminar_torneo($1)', [nuevo]), /tiene partidos/);
  await db.exec('reset role');
  assert.deepEqual((await db.query('select distinct etapa,temporada from partidos where torneo_id=$1', [nuevo])).rows, [{ etapa: 'Apertura', temporada: 2027 }]);

  // Activar deja exactamente un campeonato visible.
  await as(admin);
  await db.query('select admin_activar_torneo($1)', [nuevo]);
  lista = await one('select admin_torneos()');
  assert.deepEqual(lista.filter(t => t.activo).map(t => t.id), [nuevo]);

  // Con un partido jugado ya no se puede volver a sortear, ni cambiar de campeonato en vivo.
  await db.exec(`reset role; update partidos set estado='EN_VIVO' where id=(select id from partidos where torneo_id='${nuevo}' limit 1)`);
  await as(admin);
  await assert.rejects(guardar(draw(inscritos), true), /partidos jugados/);
  await assert.rejects(db.query('select admin_activar_torneo($1)', [activo]), /en vivo/);
  await assert.rejects(db.query('select admin_finalizar_torneo($1,true)', [nuevo]), /en vivo/);

  await db.query('select admin_finalizar_torneo($1,true)', [activo]);
  await assert.rejects(db.query("select admin_inscribir_equipos($1,'2020',$2)", [activo, [equipos[3]]]), /finalizado/);
  await db.query('select admin_finalizar_torneo($1,false)', [activo]);

  const error = await one("select admin_guardar_torneo(null,'Creado por error','Copa',2027)");
  await db.query("select admin_inscribir_equipos($1,'2015',$2)", [error, [equipos[0]]]);
  await db.query('select admin_eliminar_torneo($1)', [error]);
  assert.equal((await one('select admin_torneos()')).length, 3);

  await db.query("select admin_guardar_torneo($1,'Apertura Regional 2027','Apertura Regional',2027)", [nuevo]);
  await db.exec('reset role');
  assert.equal(await one('select count(*)::int from partidos where torneo_id=$1 and etapa=$2', [nuevo, 'Apertura Regional']), 15);
  await db.close();
});
