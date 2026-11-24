-- Master driver (dipilih Operational seperti Marketing memilih customer)
-- + data helper per unit (diisi bersamaan dengan No. Buntut).

create table if not exists public.drivers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  plate_number text,
  is_active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists drivers_name_idx on public.drivers (lower(name));

alter table public.drivers enable row level security;

drop policy if exists drivers_select on public.drivers;
create policy drivers_select on public.drivers
  for select to authenticated
  using (public.get_my_role() = any (array['operational', 'manager', 'marketing', 'marketing_admin', 'hse', 'vm']));

drop policy if exists drivers_insert on public.drivers;
create policy drivers_insert on public.drivers
  for insert to authenticated
  with check (public.get_my_role() = any (array['operational', 'manager']));

drop policy if exists drivers_update on public.drivers;
create policy drivers_update on public.drivers
  for update to authenticated
  using (public.get_my_role() = any (array['operational', 'manager']))
  with check (public.get_my_role() = any (array['operational', 'manager']));

-- Akun customer (portal) tidak termasuk daftar role di atas, jadi tidak bisa
-- membaca tabel ini.

-- Helper per unit.
alter table public.order_trucks add column if not exists helper_name text;
alter table public.order_trucks add column if not exists helper_phone text;

-- Driver internal yang diketik manual dan belum ada di master otomatis
-- ditambahkan, supaya lain kali tinggal dipilih.
create or replace function public.order_trucks_learn_driver()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.source, 'internal') = 'internal'
     and nullif(trim(new.driver_name), '') is not null
     and not exists (select 1 from public.drivers d where lower(d.name) = lower(trim(new.driver_name))) then
    insert into public.drivers (name, phone, plate_number, created_by)
    values (trim(new.driver_name), nullif(trim(new.driver_phone), ''), nullif(trim(new.plate_number), ''), auth.uid());
  end if;
  return new;
end;
$$;

revoke execute on function public.order_trucks_learn_driver() from public, anon, authenticated;

drop trigger if exists order_trucks_learn_driver on public.order_trucks;
create trigger order_trucks_learn_driver
  after insert or update of driver_name on public.order_trucks
  for each row execute function public.order_trucks_learn_driver();
