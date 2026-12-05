begin;

create or replace function private.presentar_indicadores_relevantes(r private.indicadores_relevantes_mensuales)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('revision', r.revision, 'valores',
    coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each_text(r.valores) e), '{}'::jsonb));
$$;

create function public.eliminar_indicadores_relevantes(p_mes date, p_revision integer)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  cuenta uuid := auth.uid();
begin
  if cuenta is null or not private.es_admin() then
    raise exception using errcode = '42501', message = 'Solo Administración puede eliminar los indicadores.';
  end if;
  if p_mes is null or extract(day from p_mes) <> 1 or p_mes < date '0001-02-01' or p_mes > date '9999-12-01'
    or p_revision is null or p_revision < 1 then
    raise exception using errcode = '22023', message = 'Selecciona un mes y una revisión válidos.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('copamex:indicadores-relevantes:' || (p_mes - date '2000-01-01')::text, 0));
  -- Conservar la revisión impide que una vista previa anterior borre o restaure datos nuevos.
  update private.indicadores_relevantes_mensuales
    set valores = '{}'::jsonb, revision = revision + 1,
        actualizado_en = clock_timestamp(), actualizado_por = cuenta
    where mes = p_mes and revision = p_revision and valores <> '{}'::jsonb;
  if not found then
    raise exception using errcode = '40001', message = 'Los indicadores cambiaron. Consulta de nuevo el mes.';
  end if;
  return true;
end;
$$;

alter function public.eliminar_indicadores_relevantes(date,integer) owner to postgres;
revoke all on function public.eliminar_indicadores_relevantes(date,integer) from public, anon, authenticated, service_role;
grant execute on function public.eliminar_indicadores_relevantes(date,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
