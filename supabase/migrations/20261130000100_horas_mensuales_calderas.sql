begin;
set local lock_timeout = '5s';

-- Reemplaza únicamente la restricción de estados. Las filas históricas conservan NULL.
do $migration$
declare restriccion name;
begin
  select c.conname into strict restriccion
  from pg_constraint c
  where c.conrelid = 'public.bitacora_calderas_equipos'::regclass and c.contype = 'c'
    and pg_get_constraintdef(c.oid) like '%Preparado%'
    and pg_get_constraintdef(c.oid) like '%Reserva%';
  execute format('alter table public.bitacora_calderas_equipos drop constraint %I', restriccion);
end;
$migration$;

alter table public.bitacora_calderas_equipos
  add column horas_servicio numeric,
  add column horas_precalentamiento numeric,
  add constraint bc_equipos_estado_horas_check check (
    estado is null
    or (equipo like 'compresor_%' and estado in ('Servicio', 'Preparado', 'Mantenimiento'))
    or (equipo not like 'compresor_%' and estado in ('Servicio', 'Reserva', 'Mantenimiento'))
    or (equipo in ('caldera_2', 'caldera_3', 'caldera_5', 'caldera_6')
      and estado = 'Precalentamiento' and horas_precalentamiento is not null)
  ),
  add constraint bc_equipos_horas_check check (
    (horas_servicio is null and horas_precalentamiento is null)
    or (equipo in ('caldera_2', 'caldera_3', 'caldera_5', 'caldera_6')
      and horas_servicio is not null and horas_precalentamiento is not null
      and horas_servicio between 0 and 10 and horas_precalentamiento between 0 and 10
      and horas_servicio + horas_precalentamiento <= 10)
  );

alter function private.bc_normalizar_v2(jsonb) rename to bc_normalizar_v2_sin_horas;

create function private.bc_normalizar_v2(p_datos jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $function$
declare
  equipos jsonb := p_datos->'equipos';
  equipo jsonb;
  salida jsonb;
  horas jsonb := '{}'::jsonb;
  datos_equipo jsonb;
  clave text;
  servicio numeric;
  precalentamiento numeric;
begin
  foreach clave in array array['caldera_2', 'caldera_3', 'caldera_5', 'caldera_6'] loop
    equipo := equipos->clave;
    if equipo ?| array['horasServicio', 'horasPrecalentamiento'] or equipo->>'estado' = 'Precalentamiento' then
      servicio := private.bt_numero_v1(equipo->'horasServicio');
      precalentamiento := private.bt_numero_v1(equipo->'horasPrecalentamiento');
      if servicio is null or precalentamiento is null or servicio < 0 or precalentamiento < 0
        or servicio + precalentamiento > 10 then
        raise exception using errcode = '22023', message = 'Registra ambas cantidades de horas de la caldera.';
      end if;
      datos_equipo := jsonb_build_object('horasServicio', servicio, 'horasPrecalentamiento', precalentamiento);
      equipo := equipo - array['horasServicio', 'horasPrecalentamiento'];
      -- La validación anterior sigue comprobando presión y demás campos.
      if equipo->>'estado' = 'Precalentamiento' then
        datos_equipo := datos_equipo || jsonb_build_object('estado', 'Precalentamiento');
        equipo := jsonb_set(equipo, '{estado}', '"Reserva"'::jsonb);
      end if;
      horas := horas || jsonb_build_object(clave, datos_equipo);
      equipos := jsonb_set(equipos, array[clave], equipo);
    end if;
  end loop;
  if horas = '{}'::jsonb then return private.bc_normalizar_v2_sin_horas(p_datos); end if;
  salida := private.bc_normalizar_v2_sin_horas(jsonb_set(p_datos, '{equipos}', equipos));
  for clave, datos_equipo in select key, value from jsonb_each(horas) loop
    salida := jsonb_set(salida, array['equipos', clave], (salida->'equipos'->clave) || datos_equipo);
  end loop;
  return salida;
end;
$function$;

alter function private.btr_escribir_calderas(uuid, uuid, jsonb, boolean) rename to btr_escribir_calderas_sin_horas;
alter function private.bc_escribir_v2(uuid, uuid, jsonb, boolean) rename to bc_escribir_v2_sin_horas;

create function private.bc_preparar_escritura_horas(p_id uuid, p_turno uuid, p_datos jsonb) returns text
language plpgsql set search_path = '' as $function$
declare
  previo text := current_setting('copamex.horas_calderas', true);
  horas jsonb := '{}'::jsonb;
  equipo record;
  maximo integer;
begin
  for equipo in select key, value from jsonb_each(p_datos->'equipos') where value ? 'horasServicio' loop
    if maximo is null then
      select case t.turno when 'dia' then 8 when 'tarde' then 6 when 'noche' then 10 end into maximo
      from public.turnos_operativos t where t.id = p_turno and t.area = 'calderas';
    end if;
    if maximo is null or (equipo.value->>'horasServicio')::numeric + (equipo.value->>'horasPrecalentamiento')::numeric > maximo then
      raise exception using errcode = '22023', message = 'Las horas de cada caldera deben sumar como máximo la duración del turno.';
    end if;
    horas := horas || jsonb_build_object(equipo.key, equipo.value);
  end loop;
  perform set_config('copamex.horas_calderas', jsonb_build_object('reporte', p_id, 'equipos', horas)::text, true);
  return coalesce(previo, '');
end;
$function$;

create function private.btr_escribir_calderas(p_id uuid, p_turno uuid, p_datos jsonb, p_crear boolean) returns void
language plpgsql set search_path = '' as $function$
declare previo text := private.bc_preparar_escritura_horas(p_id, p_turno, p_datos);
begin
  perform private.btr_escribir_calderas_sin_horas(p_id, p_turno, p_datos, p_crear);
  perform set_config('copamex.horas_calderas', previo, true);
end;
$function$;

create function private.bc_escribir_v2(p_id uuid, p_turno uuid, p_datos jsonb, p_crear boolean) returns void
language plpgsql set search_path = '' as $function$
declare previo text := private.bc_preparar_escritura_horas(p_id, p_turno, p_datos);
begin
  perform private.bc_escribir_v2_sin_horas(p_id, p_turno, p_datos, p_crear);
  perform set_config('copamex.horas_calderas', previo, true);
end;
$function$;

create function private.bc_asignar_horas_equipo() returns trigger
language plpgsql set search_path = '' as $function$
declare
  contexto jsonb := nullif(current_setting('copamex.horas_calderas', true), '')::jsonb;
  horas jsonb := contexto->'equipos'->new.equipo;
begin
  if current_user = 'postgres' and auth.uid() is not null and contexto->>'reporte' = new.reporte_id::text
    and current_setting('copamex.bt_escritura', true) = 'bitacora_calderas:' || new.reporte_id::text
    and horas ? 'horasServicio' then
    new.horas_servicio := (horas->>'horasServicio')::numeric;
    new.horas_precalentamiento := (horas->>'horasPrecalentamiento')::numeric;
  end if;
  return new;
end;
$function$;

create trigger asignar_horas_calderas before insert or update on public.bitacora_calderas_equipos
for each row execute function private.bc_asignar_horas_equipo();

create function public.consultar_horas_calderas_mes(p_mes date)
returns table(fecha_operativa date, equipo text, servicio numeric, precalentamiento numeric, turnos_capturados bigint)
language plpgsql stable security definer set search_path = '' as $function$
begin
  if auth.uid() is null or not coalesce(private.es_admin(), false) then
    raise exception using errcode = '42501', message = 'Solo Administración puede exportar las horas de Calderas.';
  end if;
  if p_mes is null or not isfinite(p_mes) or extract(day from p_mes) <> 1 then
    raise exception using errcode = '22023', message = 'Selecciona un mes válido.';
  end if;
  return query
    select t.fecha_operativa, e.equipo, sum(e.horas_servicio), sum(e.horas_precalentamiento), count(e.horas_servicio)
    from public.turnos_operativos t
    join public.bitacora_calderas r on r.turno_id = t.id
    join public.bitacora_calderas_equipos e on e.reporte_id = r.id
    where t.area = 'calderas' and t.fecha_operativa >= p_mes and t.fecha_operativa < p_mes + interval '1 month'
      and e.horas_servicio is not null
    group by t.fecha_operativa, e.equipo
    order by t.fecha_operativa, e.equipo;
end;
$function$;

alter function public.consultar_horas_calderas_mes(date) owner to postgres;
alter function private.bc_normalizar_v2(jsonb) owner to postgres;
alter function private.bc_preparar_escritura_horas(uuid, uuid, jsonb) owner to postgres;
alter function private.btr_escribir_calderas(uuid, uuid, jsonb, boolean) owner to postgres;
alter function private.bc_escribir_v2(uuid, uuid, jsonb, boolean) owner to postgres;
alter function private.bc_asignar_horas_equipo() owner to postgres;
revoke all on function public.consultar_horas_calderas_mes(date) from public, anon, authenticated, service_role;
grant execute on function public.consultar_horas_calderas_mes(date) to authenticated;
revoke all on function private.bc_normalizar_v2(jsonb), private.bc_preparar_escritura_horas(uuid, uuid, jsonb),
  private.btr_escribir_calderas(uuid, uuid, jsonb, boolean), private.bc_escribir_v2(uuid, uuid, jsonb, boolean),
  private.bc_asignar_horas_equipo() from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
