-- Rewrites the text of existing RLS policies only: wraps auth.jwt() as (select auth.jwt()),
-- the form Supabase's linter recognises. Logic is unchanged (same admin-role check).
do $$
declare
  p record;
  old_frag constant text := '( SELECT ((auth.jwt() -> ''app_metadata''::text) ->> ''role''::text))';
  new_frag constant text := '((( SELECT auth.jwt() AS jwt) -> ''app_metadata''::text) ->> ''role''::text)';
  stmt text;
  n int := 0;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (position(old_frag in coalesce(qual, '')) > 0
           or position(old_frag in coalesce(with_check, '')) > 0)
  loop
    stmt := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    if p.qual is not null then
      stmt := stmt || ' using (' || replace(p.qual, old_frag, new_frag) || ')';
    end if;
    if p.with_check is not null then
      stmt := stmt || ' with check (' || replace(p.with_check, old_frag, new_frag) || ')';
    end if;
    execute stmt;
    n := n + 1;
  end loop;
  if n <> 21 then
    raise exception 'expected to rewrite 21 policies, rewrote %', n;
  end if;
end $$;
