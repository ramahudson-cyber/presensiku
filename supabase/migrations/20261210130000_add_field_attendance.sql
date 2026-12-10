-- Absen bebas dari mana saja (Model 1): kolom bukti + review di tabel attendance.
-- Kolom baru nullable/default sehingga aman untuk data lama (absen kantor =
-- bukan field, status review 'approved'). Foto bukti memakai selfie_in_url /
-- selfie_out_url yang sudah ada; GPS pulang memakai location_out.
alter table public.attendance
  add column if not exists is_field_attendance boolean not null default false,
  add column if not exists field_reason text,
  add column if not exists field_latitude double precision,
  add column if not exists field_longitude double precision,
  add column if not exists field_accuracy double precision,
  add column if not exists field_review_status text not null default 'approved',
  add column if not exists field_reviewed_by uuid,
  add column if not exists field_reviewed_at timestamptz,
  add column if not exists field_review_note text;

-- Status review hanya tiga nilai (idempotent: cek dulu agar migrasi bisa diulang).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'attendance_field_review_status_check') then
    alter table public.attendance
      add constraint attendance_field_review_status_check
      check (field_review_status in ('pending', 'approved', 'rejected'));
  end if;
end $$;

-- Antrean review admin: pending dulu, terbaru dulu.
create index if not exists idx_attendance_field_pending
  on public.attendance (field_review_status, date desc)
  where is_field_attendance = true;

-- Review absen luar oleh admin (pola approve_leave_request): SECURITY DEFINER,
-- hanya platform admin atau admin instansi yang sama; tolak => status jadi alpha.
create or replace function public.review_field_attendance(p_attendance_id uuid, p_status text, p_note text default null)
returns json
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_is_field boolean;
  v_review text;
begin
  if p_status not in ('approved', 'rejected') then
    return json_build_object('success', false, 'error', 'Status review tidak valid');
  end if;

  select organization_id, is_field_attendance, field_review_status
    into v_org, v_is_field, v_review
    from public.attendance where id = p_attendance_id;
  if not found then
    return json_build_object('success', false, 'error', 'Absensi tidak ditemukan');
  end if;
  if not v_is_field then
    return json_build_object('success', false, 'error', 'Bukan absen luar');
  end if;
  if v_review <> 'pending' then
    return json_build_object('success', false, 'error', 'Absen ini sudah ditinjau');
  end if;
  if not is_platform_admin() and not (is_org_admin() and v_org = current_org_id()) then
    return json_build_object('success', false, 'error', 'Tidak berhak meninjau absen ini');
  end if;

  update public.attendance
     set field_review_status = p_status,
         field_reviewed_by = auth.uid(),
         field_reviewed_at = now(),
         field_review_note = nullif(btrim(coalesce(p_note, '')), ''),
         attendance_status = case when p_status = 'rejected' then 'alpha'::attendance_status else attendance_status end
   where id = p_attendance_id;

  return json_build_object('success', true, 'message',
    case when p_status = 'approved' then 'Absen luar disetujui' else 'Absen luar ditolak' end);
end;
$$;

revoke execute on function public.review_field_attendance(uuid, text, text) from anon, public;
grant execute on function public.review_field_attendance(uuid, text, text) to authenticated;
