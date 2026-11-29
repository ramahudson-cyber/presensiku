import { createClient } from 'npm:@supabase/supabase-js'

// Retensi foto bukti (sanggahan/izin, dokumentasi lembur, avatar lama).
// Dipanggil pg_cron setiap hari — otentikasi via header x-cron-secret
// (pola sama dengan send-shift-reminder): transport memakai service role
// dari Vault, otentikasi sebenarnya dicek di dalam function.
//
// Tujuan: kuota storage dan egress Supabase tetap terbatas. Sebelumnya hanya
// bucket `sanggahan` yang dibersihkan, sehingga bucket `overtime` tumbuh tanpa
// batas (1 GB penuh ±3 bulan pada 1000 pegawai) dan versi avatar lama
// menumpuk selamanya.
//
// Catatan TIDAK dihapus (riwayat tetap utuh) — hanya file & referensi URL-nya:
//   sanggahan, leave_requests, overtime_requests, profiles.avatar_url

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const CRON_SECRET = Deno.env.get('CRON_SECRET') || ''

// Masa simpan per jenis bukti. Bisa diubah lewat env tanpa mengubah kode.
// Avatar lebih pendek & lebih kecil; hanya versi LAMA yang terhapus
// (yang sedang dipakai profiles.avatar_url tidak disentuh).
const RETENTION_DAYS = Number(Deno.env.get('EVIDENCE_RETENTION_DAYS') || '365')
const OVERTIME_RETENTION_DAYS = Number(Deno.env.get('OVERTIME_RETENTION_DAYS') || '365')
const AVATAR_RETENTION_DAYS = Number(Deno.env.get('AVATAR_RETENTION_DAYS') || '180')

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be defined')
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)

// Bucket sanggahan dipakai bersama oleh bukti sanggahan DAN lampiran
// izin/sakit, jadi dua tabel harus di-null-kan.
const EVIDENCE_BUCKET = 'sanggahan'
const EVIDENCE_TABLES = ['sanggahan', 'leave_requests']

interface Expired {
  path: string
  url: string
}

function publicUrl(bucket: string, path: string) {
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`
}

/** Daftar semua folder tingkat-1 dengan pagination (bukan hanya 1000 pertama). */
async function listAllFolders(bucket: string): Promise<string[]> {
  const out: string[] = []
  const PAGE = 1000
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list('', { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) throw error
    const folders = (data || []).map((f) => f.name)
    out.push(...folders)
    if (folders.length < PAGE) break
  }
  return out
}

/** Objek kedaluwarsa di dalam satu folder (dengan pagination). */
async function expiredInFolder(bucket: string, folder: string, cutoff: number): Promise<Expired[]> {
  const out: Expired[] = []
  const PAGE = 1000
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(folder, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) throw new Error(`${folder}: ${error.message}`)
    const entries = data || []
    for (const entry of entries) {
      if (!entry.id) continue // sub-folder, bukan file
      const created = new Date(entry.created_at || entry.updated_at || 0).getTime()
      if (!created || created > cutoff) continue
      const path = `${folder}/${entry.name}`
      out.push({ path, url: publicUrl(bucket, path) })
    }
    if (entries.length < PAGE) break
  }
  return out
}

/**
 * Bersihkan satu bucket: hapus objek kedaluwarsa lalu kosongkan referensi URL
 * pada tabel terkait agar UI tidak menautkan file yang sudah hilang.
 * `keepUrls` melindungi URL yang MASIH dipakai (mis. avatar aktif).
 */
async function cleanupBucket(opts: {
  bucket: string
  retentionDays: number
  tables: string[]
  keepUrls?: Set<string>
  removed: string[]
  errors: string[]
}) {
  const { bucket, retentionDays, tables, keepUrls, removed, errors } = opts
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000

  let folders: string[]
  try {
    folders = await listAllFolders(bucket)
  } catch (e) {
    errors.push(`${bucket} list: ${String(e)}`)
    return
  }

  for (const folder of folders) {
    let expired: Expired[]
    try {
      expired = await expiredInFolder(bucket, folder, cutoff)
    } catch (e) {
      errors.push(String(e))
      continue
    }
    if (keepUrls?.size) expired = expired.filter((e) => !keepUrls.has(e.url))
    if (!expired.length) continue

    const { error: delErr } = await supabase.storage
      .from(bucket)
      .remove(expired.map((e) => e.path))
    if (delErr) {
      errors.push(`${bucket}/${folder}: ${delErr.message}`)
      continue
    }

    for (const e of expired) {
      for (const table of tables) {
        const { error: updErr } = await supabase
          .from(table)
          .update({ attachment_url: null })
          .eq('attachment_url', e.url)
        if (updErr) errors.push(`ref ${table} ${e.path}: ${updErr.message}`)
      }
      removed.push(`${bucket}/${e.path}`)
    }
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (CRON_SECRET && req.headers.get('x-cron-secret') !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const removed: string[] = []
  const errors: string[] = []

  try {
    // 1) Bukti sanggahan + lampiran izin/sakit (bucket sama, dua tabel).
    await cleanupBucket({
      bucket: EVIDENCE_BUCKET,
      retentionDays: RETENTION_DAYS,
      tables: EVIDENCE_TABLES,
      removed,
      errors,
    })

    // 2) Dokumentasi lembur — sebelumnya TIDAK pernah dibersihkan.
    await cleanupBucket({
      bucket: 'overtime',
      retentionDays: OVERTIME_RETENTION_DAYS,
      tables: ['overtime_requests'],
      removed,
      errors,
    })

    // 3) Versi avatar LAMA. Avatar yang sedang dipakai dipertahankan berapa pun
    //    umurnya; kalau tidak, foto profil aktif bisa hilang dari UI.
    const activeAvatars = new Set<string>()
    {
      const PAGE = 1000
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await supabase
          .from('profiles')
          .select('avatar_url')
          .not('avatar_url', 'is', null)
          .range(offset, offset + PAGE - 1)
        if (error) {
          errors.push(`profiles: ${error.message}`)
          break
        }
        const rows = data || []
        for (const r of rows) if (r.avatar_url) activeAvatars.add(r.avatar_url)
        if (rows.length < PAGE) break
      }
    }
    await cleanupBucket({
      bucket: 'avatars',
      retentionDays: AVATAR_RETENTION_DAYS,
      tables: [], // avatar_url aktif dilindungi lewat keepUrls, bukan di-null
      keepUrls: activeAvatars,
      removed,
      errors,
    })

    return new Response(
      JSON.stringify({
        retention_days: {
          evidence: RETENTION_DAYS,
          overtime: OVERTIME_RETENTION_DAYS,
          avatars: AVATAR_RETENTION_DAYS,
        },
        removed: removed.length,
        paths: removed,
        errors,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )
  } catch (e) {
    return new Response(
      JSON.stringify({ error: String(e), removed: removed.length, errors }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    )
  }
}
// Runtime Edge Supabase mewajibkan wiring eksplisit (pola sama dengan
// send-shift-reminder) — default export saja membuat function menggantung.
Deno.serve(handler)
