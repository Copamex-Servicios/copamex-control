-- Instalar primero las migraciones vigentes de reportes y cierre automático.
begin;

create table private.borradores_reportes_tecnicos (
  turno_id uuid primary key references public.turnos_operativos(id),
  autor uuid not null references auth.users(id),
  version uuid not null,
  borrador jsonb check (borrador is null or jsonb_typeof(borrador) = 'object'),
  datos_envio jsonb check (datos_envio is null or (borrador is not null and jsonb_typeof(datos_envio) = 'object')),
  en_envio boolean not null default false
);
alter table private.borradores_reportes_tecnicos enable row level security;
revoke all on private.borradores_reportes_tecnicos from public, anon, authenticated, service_role;

create function public.consultar_borrador_reporte_tecnico(p_area text, p_turno_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
declare t public.turnos_operativos%rowtype; salida jsonb;
begin
  select * into t from public.turnos_operativos where id = p_turno_id;
  if not found or p_area is null or p_area not in ('calderas', 'ptar') or t.area::text <> p_area
    or auth.uid() is null
    or not (coalesce(private.es_admin(), false)
      or (t.iniciado_por = auth.uid() and private.rol_actual()::text is not distinct from p_area)) then
    raise exception using errcode = '42501', message = 'No tienes acceso al borrador de este turno.';
  end if;
  select jsonb_build_object('version', b.version, 'borrador', b.borrador) into salida
  from private.borradores_reportes_tecnicos b where b.turno_id = t.id;
  return salida;
end;
$function$;

create function public.guardar_borrador_reporte_tecnico(
  p_area text, p_turno_id uuid, p_version uuid, p_version_anterior uuid, p_borrador jsonb, p_datos_envio jsonb
) returns boolean language plpgsql volatile security definer set search_path = '' as $function$
declare t public.turnos_operativos%rowtype; b private.borradores_reportes_tecnicos%rowtype;
begin
  if auth.uid() is null or p_area is null or p_area not in ('calderas', 'ptar')
    or private.rol_actual()::text is distinct from p_area then
    raise exception using errcode = '42501', message = 'Se requiere la cuenta activa del área.';
  end if;
  if p_turno_id is null or p_version is null
    or (p_borrador is not null and (jsonb_typeof(p_borrador) <> 'object' or octet_length(p_borrador::text) > 128000))
    or (p_datos_envio is not null and (p_borrador is null or jsonb_typeof(p_datos_envio) <> 'object'
      or octet_length(p_datos_envio::text) > 128000)) then
    raise exception using errcode = '22023', message = 'Borrador inválido.';
  end if;
  -- El mismo orden de bloqueo que el envío manual y el publicador.
  perform pg_advisory_xact_lock(hashtextextended('copamex.bt.turno:bitacora_' || p_area || ':' || p_turno_id::text, 0));
  select * into t from public.turnos_operativos where id = p_turno_id for share;
  if not found or t.area::text <> p_area or t.iniciado_por <> auth.uid() then
    raise exception using errcode = '42501', message = 'El turno no corresponde a tu cuenta.';
  end if;
  select * into b from private.borradores_reportes_tecnicos where turno_id = t.id;
  if b.version = p_version and b.borrador is not distinct from p_borrador
    and b.datos_envio is not distinct from p_datos_envio then return true; end if;
  if t.finalizado_en is not null or not private.bt_operador_en_turno(t, clock_timestamp()) then
    raise exception using errcode = '42501', message = 'El turno terminó antes de recibir el borrador.';
  end if;
  if (p_area = 'calderas' and exists (select 1 from public.bitacora_calderas where turno_id = t.id))
    or (p_area = 'ptar' and exists (select 1 from public.bitacora_ptar where turno_id = t.id)) then
    raise exception using errcode = '23505', message = 'Ya existe un reporte registrado para el turno.';
  end if;
  if b.version is distinct from p_version_anterior or b.version = p_version then
    raise exception using errcode = '40001', message = 'El borrador cambió en otra sesión.';
  end if;
  insert into private.borradores_reportes_tecnicos(turno_id, autor, version, borrador, datos_envio)
    values (t.id, auth.uid(), p_version, p_borrador, p_datos_envio)
    on conflict (turno_id) do update set version = excluded.version,
      borrador = excluded.borrador, datos_envio = excluded.datos_envio;
  return true;
end;
$function$;

-- Las sesiones de la API conservan el permiso original. Solo el proceso interno
-- puede validar un envío preparado por la cuenta del turno y marcado en esta transacción.
create or replace function private.bt_operador_en_turno(t public.turnos_operativos, p_ahora timestamptz)
returns boolean language sql stable security definer set search_path = '' as $function$
  select coalesce(auth.uid() = t.iniciado_por and private.rol_actual()::text = t.area::text
    and t.area::text in ('calderas', 'ptar')
    and t.iniciado_en >= v.inicio and t.iniciado_en < v.fin
    and ((p_ahora >= t.iniciado_en and p_ahora >= v.inicio and p_ahora < v.fin)
      or (session_user = 'postgres' and t.finalizado_en is not null and exists (
        select 1 from private.borradores_reportes_tecnicos b
        where b.turno_id = t.id and b.autor = auth.uid() and b.en_envio
      ))), false)
  from private.bt_intervalo(t.fecha_operativa, t.turno) v
$function$;

create function private.publicar_borradores_reportes_tecnicos()
returns void language plpgsql security invoker set search_path = '' as $function$
declare
  fila record; b private.borradores_reportes_tecnicos%rowtype;
  sujeto text := current_setting('request.jwt.claim.sub', true);
  claims text := current_setting('request.jwt.claims', true);
begin
  if current_user <> 'postgres' or session_user <> 'postgres' then
    raise exception using errcode = '42501', message = 'Operación interna del servidor.';
  end if;
  for fila in
    select t.id, t.area::text area
    from private.borradores_reportes_tecnicos d join public.turnos_operativos t on t.id = d.turno_id
    where t.finalizado_en is not null and (
      d.datos_envio is not null or d.borrador is null
      or exists (select 1 from public.bitacora_calderas r where r.turno_id = t.id)
      or exists (select 1 from public.bitacora_ptar r where r.turno_id = t.id))
    order by t.finalizado_en, t.id
  loop
    if not pg_try_advisory_xact_lock(hashtextextended('copamex.bt.turno:bitacora_' || fila.area || ':' || fila.id::text, 0)) then
      continue;
    end if;
    select * into b from private.borradores_reportes_tecnicos where turno_id = fila.id;
    if not found then continue; end if;
    if b.borrador is null
      or exists (select 1 from public.bitacora_calderas where turno_id = fila.id)
      or exists (select 1 from public.bitacora_ptar where turno_id = fila.id) then
      delete from private.borradores_reportes_tecnicos where turno_id = fila.id;
      continue;
    end if;
    if b.datos_envio is null then continue; end if;
    begin
      update private.borradores_reportes_tecnicos set en_envio = true where turno_id = fila.id;
      -- El escritor y la auditoría registran la cuenta que preparó el borrador.
      perform set_config('request.jwt.claim.sub', b.autor::text, true);
      perform set_config('request.jwt.claims', jsonb_build_object('sub', b.autor)::text, true);
      perform public.guardar_reporte_operativo(b.version, fila.area, fila.id, b.datos_envio);
      -- El reporte y todos sus detalles existen cuando se comprueba el envío.
      set constraints public.validar_envio_completo immediate;
      set constraints public.validar_envio_completo deferred;
      perform set_config('request.jwt.claim.sub', coalesce(sujeto, ''), true);
      perform set_config('request.jwt.claims', coalesce(claims, ''), true);
      delete from private.borradores_reportes_tecnicos where turno_id = fila.id;
    exception
      when data_exception or integrity_constraint_violation or insufficient_privilege then
        -- El subbloque revierte el envío. Conservar la captura editable para Administración.
        update private.borradores_reportes_tecnicos set datos_envio = null where turno_id = fila.id;
      when others then
        raise warning 'No se pudo publicar automáticamente el reporte del turno % (%).', fila.id, sqlstate;
    end;
  end loop;
end;
$function$;

alter function public.consultar_borrador_reporte_tecnico(text, uuid) owner to postgres;
alter function public.guardar_borrador_reporte_tecnico(text, uuid, uuid, uuid, jsonb, jsonb) owner to postgres;
alter function private.publicar_borradores_reportes_tecnicos() owner to postgres;
revoke all on function public.consultar_borrador_reporte_tecnico(text, uuid),
  public.guardar_borrador_reporte_tecnico(text, uuid, uuid, uuid, jsonb, jsonb),
  private.publicar_borradores_reportes_tecnicos() from public, anon, authenticated, service_role;
grant execute on function public.consultar_borrador_reporte_tecnico(text, uuid),
  public.guardar_borrador_reporte_tecnico(text, uuid, uuid, uuid, jsonb, jsonb) to authenticated;

select cron.schedule('copamex-publicar-borradores-tecnicos', '* * * * *',
  'select private.publicar_borradores_reportes_tecnicos();');
notify pgrst, 'reload schema';
commit;
