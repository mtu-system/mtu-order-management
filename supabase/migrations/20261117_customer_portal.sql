-- Portal customer: role 'customer' + tautan profil ke perusahaan customer.
--
-- Desain keamanan: akun customer TIDAK membaca tabel lewat SDK sama sekali.
-- Semua data portal disiapkan server (lib/customer-portal.ts, service role)
-- dengan filter perusahaan + kolom yang aman. Supaya policy permissive yang
-- sudah ada (mis. insert history "changed_by = auth.uid()" untuk semua role)
-- tidak ikut berlaku untuk customer, setiap tabel public yang ber-RLS diberi
-- policy RESTRICTIVE yang menolak role customer. Pengecualian: customer boleh
-- membaca baris profiles miliknya sendiri (dipakai getCurrentUser).
--
-- Aman dijalankan berulang.

-- 0) get_my_role harus SECURITY DEFINER (dipakai di policy profiles di bawah;
--    kalau tidak, policy akan rekursif).
do $$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'get_my_role' and p.prosecdef
  ) then
    raise exception 'public.get_my_role() bukan SECURITY DEFINER -- migration dibatalkan';
  end if;
end $$;

-- 1) Role baru
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (
  role in ('manager', 'marketing', 'marketing_admin', 'operational', 'hse', 'vm', 'pending', 'customer')
);

-- 2) Tautan akun customer -> perusahaan (customers)
alter table public.profiles
  add column if not exists customer_id uuid references public.customers(id) on delete set null;

create index if not exists idx_profiles_customer_id on public.profiles (customer_id)
  where customer_id is not null;

-- 3) Tolak role customer di semua tabel public ber-RLS (kecuali profiles)
do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
      and c.relname <> 'profiles'
  loop
    execute format('drop policy if exists deny_customer on public.%I', t.relname);
    execute format(
      'create policy deny_customer on public.%I as restrictive for all to authenticated '
      || 'using (public.get_my_role() is distinct from ''customer'') '
      || 'with check (public.get_my_role() is distinct from ''customer'')',
      t.relname
    );
  end loop;
end $$;

-- 4) profiles: customer hanya boleh baca barisnya sendiri, tidak boleh menulis
--    (mencegah customer mengganti customer_id / role sendiri).
drop policy if exists deny_customer_select on public.profiles;
create policy deny_customer_select on public.profiles
  as restrictive for select to authenticated
  using (id = auth.uid() or public.get_my_role() is distinct from 'customer');

drop policy if exists deny_customer_insert on public.profiles;
create policy deny_customer_insert on public.profiles
  as restrictive for insert to authenticated
  with check (public.get_my_role() is distinct from 'customer');

drop policy if exists deny_customer_update on public.profiles;
create policy deny_customer_update on public.profiles
  as restrictive for update to authenticated
  using (public.get_my_role() is distinct from 'customer')
  with check (public.get_my_role() is distinct from 'customer');

drop policy if exists deny_customer_delete on public.profiles;
create policy deny_customer_delete on public.profiles
  as restrictive for delete to authenticated
  using (public.get_my_role() is distinct from 'customer');

-- 5) Laporan: tabel/view public yang TIDAK terlindungi RLS (harus kosong).
select c.relname as tabel_tanpa_rls, c.relkind as jenis
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and ((c.relkind = 'r' and not c.relrowsecurity) or c.relkind in ('v', 'm'))
order by 1;
