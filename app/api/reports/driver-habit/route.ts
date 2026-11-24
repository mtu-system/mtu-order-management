import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadDriverHabitReport, wibDayRange } from '@/lib/driver-habit'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const ALLOWED_ROLES = ['manager', 'operational', 'hse']
const MAX_AGE_DAYS = 60

// Report harian habit driver (data untuk Excel). ?date=YYYY-MM-DD (WIB).
export async function GET(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Belum login.' }, { status: 401 })

  const { data: profile } = await supabase.from('profiles').select('role, is_active').eq('id', user.id).single()
  if (!profile || !profile.is_active || !ALLOWED_ROLES.includes(profile.role)) {
    return NextResponse.json({ error: 'Tidak punya akses.' }, { status: 403 })
  }

  const date = new URL(request.url).searchParams.get('date') || ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'Tanggal tidak valid.' }, { status: 400 })
  }
  const { from } = wibDayRange(date)
  const now = Date.now()
  if (!Number.isFinite(from.getTime()) || from.getTime() > now) {
    return NextResponse.json({ error: 'Tanggal belum terjadi.' }, { status: 400 })
  }
  if (now - from.getTime() > MAX_AGE_DAYS * 86400e3) {
    return NextResponse.json({ error: `Maksimal ${MAX_AGE_DAYS} hari ke belakang.` }, { status: 400 })
  }

  try {
    const report = await loadDriverHabitReport(createAdminClient(), date)
    return NextResponse.json(report)
  } catch (error) {
    console.error('DRIVER HABIT ERROR:', error)
    return NextResponse.json({ error: 'TrackSolid sedang sibuk. Coba lagi 1 menit lagi.' }, { status: 502 })
  }
}
