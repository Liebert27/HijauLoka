-- ============================================================================
-- HIJAULOKA: SKEMA BASIS DATA SPASIAL SUPABASE (POSTGRESQL + POSTGIS + RLS)
-- Jalankan berkas ini di Supabase Dashboard > SQL Editor, lalu lanjutkan
-- dengan supabase/seed.sql untuk mengisi 38 titik, 5 taman, dan 6 pedestrian.
-- ============================================================================

create extension if not exists postgis with schema extensions;

-- ----------------------------------------------------------------------------
-- 1. TABEL TITIK SURVEI POHON & FASILITAS RTH
-- ----------------------------------------------------------------------------
create table if not exists public.rth_points (
  id bigint generated always as identity primary key,
  kode text not null unique,
  nama_objek text not null,
  kategori text not null default 'Pohon Peneduh',
  jenis text not null,
  kondisi text not null,
  kebersihan text not null,
  keamanan text not null,
  kenyamanan text not null,
  vegetasi text not null,
  skor_kualitas smallint not null check (skor_kualitas between 0 and 100),
  kelas_kualitas text not null check (kelas_kualitas in ('Baik', 'Sedang', 'Buruk')),
  kecamatan text not null,
  kelurahan text not null,
  latitude numeric(9, 6) not null check (latitude between 0.35 and 0.72),
  longitude numeric(9, 6) not null check (longitude between 101.25 and 101.65),
  sumber_data text not null default 'Input WebGIS HijauLoka',
  geom extensions.geometry(Point, 4326),
  created_at timestamptz not null default now()
);

create index if not exists idx_rth_points_geom
  on public.rth_points using gist (geom);
create index if not exists idx_rth_points_kecamatan
  on public.rth_points (kecamatan);
create index if not exists idx_rth_points_kelas
  on public.rth_points (kelas_kualitas);

-- Trigger otomatis mengisi geometri PostGIS 4326 dari kolom longitude & latitude
create or replace function public.sync_rth_point_geom()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.geom := extensions.ST_SetSRID(
    extensions.ST_MakePoint(new.longitude::double precision, new.latitude::double precision),
    4326
  );
  return new;
end;
$$;

drop trigger if exists trg_sync_rth_point_geom on public.rth_points;
create trigger trg_sync_rth_point_geom
before insert or update of latitude, longitude
on public.rth_points
for each row
execute function public.sync_rth_point_geom();

-- ----------------------------------------------------------------------------
-- 2. TABEL POLIGON AREA TAMAN RTH
-- ----------------------------------------------------------------------------
create table if not exists public.rth_parks (
  id bigint generated always as identity primary key,
  kode text not null unique,
  name text not null,
  jenis text not null,
  kondisi text not null,
  kebersihan text not null,
  keamanan text not null,
  kenyamanan text not null,
  vegetasi text not null,
  fasilitas text not null default '',
  luas_m2 integer not null check (luas_m2 >= 0),
  luas_ha numeric(10, 2) not null check (luas_ha >= 0),
  skor_kualitas smallint not null check (skor_kualitas between 0 and 100),
  kelas_kualitas text not null check (kelas_kualitas in ('Baik', 'Sedang', 'Buruk')),
  kecamatan text not null,
  kelurahan text not null,
  geojson jsonb not null,
  geom extensions.geometry(Polygon, 4326),
  created_at timestamptz not null default now()
);

create index if not exists idx_rth_parks_geom
  on public.rth_parks using gist (geom);
create index if not exists idx_rth_parks_kecamatan
  on public.rth_parks (kecamatan);

-- ----------------------------------------------------------------------------
-- 3. TABEL KORIDOR JALUR PEDESTRIAN
-- ----------------------------------------------------------------------------
create table if not exists public.rth_pedestrians (
  id bigint generated always as identity primary key,
  kode text not null unique,
  name text not null,
  jenis text not null,
  kondisi text not null,
  kebersihan text not null,
  keamanan text not null,
  kenyamanan text not null,
  vegetasi text not null,
  panjang_m integer not null check (panjang_m >= 0),
  skor_kualitas smallint not null check (skor_kualitas between 0 and 100),
  kelas_kualitas text not null check (kelas_kualitas in ('Baik', 'Sedang', 'Buruk')),
  kecamatan text not null,
  kelurahan text not null,
  geojson jsonb not null,
  geom extensions.geometry(LineString, 4326),
  created_at timestamptz not null default now()
);

create index if not exists idx_rth_pedestrians_geom
  on public.rth_pedestrians using gist (geom);
create index if not exists idx_rth_pedestrians_kecamatan
  on public.rth_pedestrians (kecamatan);

-- ----------------------------------------------------------------------------
-- 4. HAK AKSES DATA API & ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on public.rth_points, public.rth_parks, public.rth_pedestrians to anon, authenticated;
grant insert on public.rth_points to anon, authenticated;
grant update, delete on public.rth_points, public.rth_parks, public.rth_pedestrians to authenticated;

alter table public.rth_points enable row level security;
alter table public.rth_parks enable row level security;
alter table public.rth_pedestrians enable row level security;

-- Baca publik (peta terbuka untuk masyarakat & penguji)
drop policy if exists "rth_points_public_read" on public.rth_points;
create policy "rth_points_public_read"
  on public.rth_points
  for select
  to anon, authenticated
  using (true);

drop policy if exists "rth_parks_public_read" on public.rth_parks;
create policy "rth_parks_public_read"
  on public.rth_parks
  for select
  to anon, authenticated
  using (true);

drop policy if exists "rth_pedestrians_public_read" on public.rth_pedestrians;
create policy "rth_pedestrians_public_read"
  on public.rth_pedestrians
  for select
  to anon, authenticated
  using (true);

-- Tambah titik partisipatif dari WebGIS dengan validasi wilayah Pekanbaru & sumber data
drop policy if exists "rth_points_public_insert" on public.rth_points;
create policy "rth_points_public_insert"
  on public.rth_points
  for insert
  to anon, authenticated
  with check (
    sumber_data = 'Input WebGIS HijauLoka'
    and char_length(trim(nama_objek)) >= 3
    and latitude between 0.35 and 0.72
    and longitude between 101.25 and 101.65
    and skor_kualitas between 0 and 100
    and kelas_kualitas in ('Baik', 'Sedang', 'Buruk')
  );

-- Ubah & hapus khusus admin terverifikasi (menggunakan app_metadata, bukan user_metadata)
drop policy if exists "rth_points_admin_update" on public.rth_points;
create policy "rth_points_admin_update"
  on public.rth_points
  for update
  to authenticated
  using ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'))
  with check ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));

drop policy if exists "rth_points_admin_delete" on public.rth_points;
create policy "rth_points_admin_delete"
  on public.rth_points
  for delete
  to authenticated
  using ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));

-- ----------------------------------------------------------------------------
-- 5. AKTIFKAN SUPABASE REALTIME PADA TABEL TITIK RTH
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'rth_points'
    ) then
      alter publication supabase_realtime add table public.rth_points;
    end if;
  end if;
end $$;
