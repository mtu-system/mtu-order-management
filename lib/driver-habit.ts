// Report harian habit driver: dihitung dari riwayat rute GPS satu hari
// (00:00-24:00 WIB) untuk setiap unit yang aktif hari itu. Server only.
import type { SupabaseClient } from '@supabase/supabase-js'
import { getDeviceLocations, getTrackPoints, type RoutePoint } from '@/lib/tracksolid'
import { distanceMeters } from '@/lib/geo'
import { parseDeviceName } from '@/lib/fleet'
import { normalizePlate } from '@/lib/plate'
import {
  DAILY_RED_MIN,
  DRIVE_RED_MIN,
  NIGHT_END_HOUR,
  NIGHT_GRACE_MIN,
  NIGHT_START_HOUR,
  OVERSPEED_LONG_SEC,
  OVERSPEED_MIN_SEC,
  SPEED_LIMIT_KMH,
} from '@/lib/alert-rules'

const WIB_MS = 7 * 3600e3
const DAY_MS = 86400e3
const MOVING_KMH = 5
const MAX_GAP_MS = 10 * 60e3 // celah data > 10 menit tidak dihitung
const REST_GAP_MS = 30 * 60e3 // berhenti >= 30 menit = istirahat
const OVERSPEED_GAP_MS = 2 * 60e3
const PARALLEL = 3
const MAX_JUMP_MS = 150 / 3.6 // m/detik

export type HabitStats = {
  driveMin: number
  distanceKm: number
  maxSpeed: number
  overspeedCount: number
  overspeedLongCount: number
  overspeedMin: number
  nightMin: number
  nightCount: number
  longDriveCount: number
  longestDriveMin: number
  firstMove: string | null
  lastMove: string | null
}

export type HabitRow = HabitStats & {
  imei: string
  plate: string
  vehicleType: string | null
  driverName: string | null
  driverPhone: string | null
  customer: string | null
  rft: string | null
  pk: string | null
  urgent: boolean
  score: number
  rating: 'Baik' | 'Perlu Perhatian' | 'Buruk'
  notes: string[]
}

export type DriverHabitReport = {
  date: string // YYYY-MM-DD (WIB)
  rows: HabitRow[]
  failed: string[] // plat yang riwayatnya gagal diambil
  generatedAt: string
}

// "2026-11-23" -> awal & akhir hari WIB dalam UTC.
export function wibDayRange(date: string) {
  const start = new Date(`${date}T00:00:00Z`).getTime() - WIB_MS
  return { from: new Date(start), to: new Date(start + DAY_MS) }
}

export function yesterdayWib(now = new Date()) {
  const wib = new Date(now.getTime() + WIB_MS - DAY_MS)
  return wib.toISOString().slice(0, 10)
}

function isNight(ms: number) {
  const hour = new Date(ms + WIB_MS).getUTCHours()
  return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR
}

export function computeHabit(points: RoutePoint[], from: Date, to: Date): HabitStats {
  const samples = points
    .map((p) => ({ ...p, t: new Date(p.time).getTime() }))
    .filter((p) => Number.isFinite(p.t) && p.t >= from.getTime() && p.t < to.getTime())
    .sort((a, b) => a.t - b.t)

  let driveMs = 0
  let distanceM = 0
  let maxSpeed = 0
  let overspeedMs = 0
  let nightMs = 0
  let overspeedCount = 0
  let overspeedLongCount = 0
  let nightCount = 0
  let firstMove: number | null = null
  let lastMove: number | null = null

  // Episode overspeed: berturut-turut > batas (celah <= 2 menit).
  let overStart: number | null = null
  let overEnd = 0
  const closeOverspeed = () => {
    if (overStart === null) return
    const sec = (overEnd - overStart) / 1000
    if (sec >= OVERSPEED_LONG_SEC) overspeedLongCount += 1
    else if (sec >= OVERSPEED_MIN_SEC) overspeedCount += 1
    overStart = null
  }

  // Episode jalan malam: bergerak di jam istirahat, dipisah istirahat >= 30 menit.
  let nightEpisodeMs = 0
  let lastNightMove = -Infinity
  const closeNight = () => {
    if (nightEpisodeMs >= NIGHT_GRACE_MIN * 60e3) nightCount += 1
    nightEpisodeMs = 0
  }

  // Mengemudi nonstop: dari gerak pertama sampai istirahat >= 30 menit.
  let stretchStart: number | null = null
  let prevMove: number | null = null
  let longDriveCount = 0
  let longestMs = 0
  const closeStretch = () => {
    if (stretchStart !== null && prevMove !== null) {
      const ms = prevMove - stretchStart
      longestMs = Math.max(longestMs, ms)
      if (ms >= DRIVE_RED_MIN * 60e3) longDriveCount += 1
    }
    stretchStart = null
  }

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    maxSpeed = Math.max(maxSpeed, s.speed)
    const next = samples[i + 1]
    const dt = next ? next.t - s.t : 0
    const moving = s.speed >= MOVING_KMH

    if (moving) {
      if (firstMove === null) firstMove = s.t
      lastMove = s.t
      if (prevMove !== null && s.t - prevMove >= REST_GAP_MS) closeStretch()
      if (stretchStart === null) stretchStart = s.t
      prevMove = s.t
    }

    if (next && dt > 0 && dt <= MAX_GAP_MS && moving) {
      driveMs += dt
      // Lompatan titik GPS (> 150 km/j) tidak ikut dihitung jaraknya.
      const meters = distanceMeters(s, next)
      if (meters / (dt / 1000) <= MAX_JUMP_MS) distanceM += meters
      if (isNight(s.t)) {
        if (s.t - lastNightMove >= REST_GAP_MS) closeNight()
        nightMs += dt
        nightEpisodeMs += dt
        lastNightMove = s.t
      }
    }

    if (s.speed > SPEED_LIMIT_KMH) {
      if (overStart === null || s.t - overEnd > OVERSPEED_GAP_MS) {
        closeOverspeed()
        overStart = s.t
      }
      overEnd = s.t
      if (next && dt > 0 && dt <= OVERSPEED_GAP_MS) overspeedMs += dt
    } else {
      closeOverspeed()
    }
  }
  closeOverspeed()
  closeNight()
  closeStretch()

  return {
    driveMin: Math.round(driveMs / 60e3),
    distanceKm: Math.round(distanceM / 100) / 10,
    maxSpeed: Math.round(maxSpeed),
    overspeedCount,
    overspeedLongCount,
    overspeedMin: Math.round(overspeedMs / 60e3),
    nightMin: Math.round(nightMs / 60e3),
    nightCount,
    longDriveCount,
    longestDriveMin: Math.round(longestMs / 60e3),
    firstMove: firstMove === null ? null : new Date(firstMove).toISOString(),
    lastMove: lastMove === null ? null : new Date(lastMove).toISOString(),
  }
}

// Bobot sama dengan Laporan Keselamatan: pelanggaran merah 3, oranye 1.
export function scoreHabit(stats: HabitStats, urgent: boolean) {
  const notes: string[] = []
  let score = stats.overspeedCount * 1 + stats.overspeedLongCount * 3 + stats.longDriveCount * 3
  if (stats.nightCount > 0) {
    if (urgent) notes.push('Jalan malam (pengiriman urgent)')
    else score += stats.nightCount * 3
  }
  if (stats.driveMin >= DAILY_RED_MIN) {
    score += 3
    notes.push(`Mengemudi lebih dari ${DAILY_RED_MIN / 60} jam sehari`)
  }
  const rating: HabitRow['rating'] = score === 0 ? 'Baik' : score <= 3 ? 'Perlu Perhatian' : 'Buruk'
  return { score, rating, notes }
}

type TruckRow = {
  plate_number: string | null
  driver_name: string | null
  driver_phone: string | null
  vehicle_type: string | null
  created_at: string
  completed_at: string | null
  urgent_shipment: boolean | null
  orders: { customer: string | null; rft_tr_job: string | null; pk_number: string | null } | null
}

export async function loadDriverHabitReport(admin: SupabaseClient, date: string): Promise<DriverHabitReport> {
  const { from, to } = wibDayRange(date)

  const devices = (await getDeviceLocations()).filter((device) => {
    if (!device.gpsTime) return false
    const last = new Date(device.gpsTime.replace(' ', 'T') + (device.gpsTime.includes('T') ? '' : 'Z')).getTime()
    return Number.isFinite(last) && last >= from.getTime()
  })

  // Order yang berjalan hari itu: driver, customer, RFT per plat.
  const [trucksRes, linksRes, driversRes] = await Promise.all([
    admin
      .from('order_trucks')
      .select(
        'plate_number, driver_name, driver_phone, vehicle_type, urgent_shipment, created_at, completed_at, orders ( customer, rft_tr_job, pk_number )'
      )
      .eq('source', 'internal')
      .not('status', 'in', '(cancelled,failed)')
      .lte('created_at', to.toISOString())
      .or(`completed_at.is.null,completed_at.gte.${from.toISOString()}`)
      .gte('created_at', new Date(from.getTime() - 30 * DAY_MS).toISOString())
      .order('created_at', { ascending: false })
      .limit(1000),
    admin.from('gps_device_links').select('plate_key, imei'),
    admin.from('drivers').select('name, phone, plate_number').eq('is_active', true),
  ])

  const truckByPlate = new Map<string, TruckRow>()
  for (const truck of (trucksRes.data || []) as unknown as TruckRow[]) {
    const key = normalizePlate(truck.plate_number)
    if (key && !truckByPlate.has(key)) truckByPlate.set(key, truck)
  }
  const plateByImei = new Map((linksRes.data || []).map((link) => [String(link.imei), String(link.plate_key)]))
  const driverByPlate = new Map(
    ((driversRes.data || []) as { name: string; phone: string | null; plate_number: string | null }[])
      .filter((driver) => driver.plate_number)
      .map((driver) => [normalizePlate(driver.plate_number), driver])
  )

  const rows: HabitRow[] = []
  const failed: string[] = []

  for (let i = 0; i < devices.length; i += PARALLEL) {
    const batch = devices.slice(i, i + PARALLEL)
    const results = await Promise.all(
      batch.map(async (device) => {
        try {
          return await getTrackPoints(device.imei, from, to)
        } catch {
          return { points: [] as RoutePoint[], failed: 1 }
        }
      })
    )

    batch.forEach((device, index) => {
      const parsed = parseDeviceName(device.deviceName)
      const plate = parsed.plate || device.deviceName
      const result = results[index]
      if (result.failed > 0 && result.points.length === 0) {
        failed.push(plate)
        return
      }

      const stats = computeHabit(result.points, from, to)
      if (stats.driveMin < 5) return // tidak jalan hari itu

      const key = plateByImei.get(device.imei) || normalizePlate(plate)
      const truck = truckByPlate.get(key)
      const master = driverByPlate.get(key)
      const order = truck?.orders || null
      const urgent = Boolean(truck?.urgent_shipment)
      const { score, rating, notes } = scoreHabit(stats, urgent)

      rows.push({
        ...stats,
        imei: device.imei,
        plate,
        vehicleType: truck?.vehicle_type || parsed.typeLabel,
        driverName: truck?.driver_name || master?.name || parsed.driver,
        driverPhone: truck?.driver_phone || master?.phone || null,
        customer: order?.customer || null,
        rft: order?.rft_tr_job || null,
        pk: order?.pk_number || null,
        urgent,
        score,
        rating,
        notes,
      })
    })
  }

  rows.sort((a, b) => b.score - a.score || b.driveMin - a.driveMin)
  return { date, rows, failed, generatedAt: new Date().toISOString() }
}
