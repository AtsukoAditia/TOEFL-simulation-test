-- TOEFL Yuk — Schema v4: Auto-seed 7 data leaderboard random setiap hari
-- Jalankan di Supabase SQL Editor (SETELAH v1, v2, v3).
-- Menggunakan pg_cron bawaan Supabase agar otomatis berjalan tiap hari tanpa server tambahan.

-- ═══ 1. Pastikan ekstensi pg_cron aktif ═══
create extension if not exists pg_cron with schema extensions;

-- ═══ 2. Fungsi generator 7 data random harian ═══
create or replace function public.seed_daily_dummy_results(p_count int default 7)
returns void
language plpgsql
security definer
as $$
declare
  first_names text[] := array[
    'Adi', 'Agus', 'Andika', 'Arif', 'Ayu', 'Bagas', 'Bima', 'Budi', 'Citra', 'Dewi',
    'Dimas', 'Dina', 'Doni', 'Eko', 'Fajar', 'Fikri', 'Fitri', 'Gilang', 'Hendra', 'Ilham',
    'Intan', 'Kartika', 'Lia', 'Maya', 'Nadia', 'Naufal', 'Putri', 'Raka', 'Ratna', 'Reza',
    'Rina', 'Rizky', 'Sari', 'Sinta', 'Siti', 'Tania', 'Tari', 'Wahyu', 'Wulan', 'Yoga'
  ];
  last_names text[] := array[
    'Anggara', 'Anggraini', 'Astuti', 'Budiman', 'Febrian', 'Firmansyah', 'Gunawan', 'Handayani',
    'Hartono', 'Hidayat', 'Kurniawan', 'Kusuma', 'Lestari', 'Mahendra', 'Marlina', 'Mulyani',
    'Nugraha', 'Nugroho', 'Nurhaliza', 'Permata', 'Pratama', 'Prasetyo', 'Puspita', 'Putra',
    'Rahmawati', 'Ramadhan', 'Santoso', 'Saputra', 'Sari', 'Setiawan', 'Susanto', 'Utami',
    'Wibowo', 'Wijaya', 'Wulandari', 'Yulianto', 'Zulkarnain'
  ];
  v_name text;
  v_score int;
  v_attempts int;
  v_created timestamptz;
  v_inserted int := 0;
  v_guard int := 0;
begin
  -- Hapus data dummy yang lebih tua dari 45 hari agar tabel tetap ringan
  delete from public.dummy_results
  where created_at < now() - interval '45 days';

  while v_inserted < p_count and v_guard < p_count * 5 loop
    v_guard := v_guard + 1;

    v_name := first_names[1 + floor(random() * array_length(first_names, 1))::int]
              || ' ' ||
              last_names[1 + floor(random() * array_length(last_names, 1))::int];

    -- Hindari nama yang sama muncul dua kali dalam 24 jam terakhir
    if exists (
      select 1 from public.dummy_results
      where player_name = v_name
        and created_at > now() - interval '24 hours'
    ) then
      continue;
    end if;

    -- Skor ITP realistis 450–630 (kelipatan 3/10 mirip konversi ITP)
    v_score := 450 + (floor(random() * 19)::int * 10) + (array[0, 3, 7])[1 + floor(random() * 3)::int];
    if v_score > 637 then v_score := 637; end if;

    v_attempts := 1 + floor(random() * 6)::int;
    v_created := now() - (random() * interval '18 hours');

    insert into public.dummy_results (player_name, best_score, attempts, created_at)
    values (v_name, v_score, v_attempts, v_created);

    v_inserted := v_inserted + 1;
  end loop;
end;
$$;

-- ═══ 3. Jadwalkan otomatis setiap hari jam 00:05 UTC (07:05 WIB) ═══
-- Hapus jadwal lama jika ada agar idempoten
do $$
begin
  if exists (select 1 from cron.job where jobname = 'toefl-daily-dummy-leaderboard') then
    perform cron.unschedule('toefl-daily-dummy-leaderboard');
  end if;
end $$;

select cron.schedule(
  'toefl-daily-dummy-leaderboard',
  '5 0 * * *',
  $$select public.seed_daily_dummy_results(7);$$
);

-- ═══ 4. Jalankan langsung sekali sekarang untuk mengisi leaderboard hari ini ═══
select public.seed_daily_dummy_results(7);
