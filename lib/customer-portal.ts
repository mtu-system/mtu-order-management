// Data portal customer. HANYA server: memakai service role, jadi filter
// perusahaan dan pilihan kolom di file ini adalah batas keamanannya. Akun
// customer sendiri ditolak di semua tabel oleh policy deny_customer
// (supabase/migrations/20261117_customer_portal.sql).
import { createAdminClient } from '@/lib/supabase/admin'
import { getDeviceLocations } from '@/lib/tracksolid'
import { distanceMeters, type Geofence } from '@/lib/geo'
import { LIVE_MS } from '@/lib/alert-rules'
import { isDalamKota, regionOf } from '@/lib/regions'
import { estimateArrival, plateKeyForDevice } from '@/lib/fleet'
import { normalizePlate } from '@/lib/plate'
import type { TripStatus } from '@/lib/trip-status'

// Status unit yang sudah lepas dari persiapan (berangkat ke lokasi muat).
const DEPARTED_STATUSES = ['ready_to_depart', 'departed', 'driver_started', 'finished']
// Unit yang tidak ditampilkan ke customer (diganti / dibatalkan).
const HIDDEN_STATUSES = ['cancelled', 'failed']
// Order yang belum jadi order berjalan.
const HIDDEN_ORDER_STATUSES = ['cancelled', 'booking_review', 'pending']

export type PortalStage =
  | 'preparing'
  | 'to_loading'
  | 'loaded'
  | 'on_the_way'
  | 'unloaded'
  | 'complete'

export const STAGE_LABEL: Record<PortalStage, string> = {
  preparing: 'Persiapan unit',
  to_loading: 'Menuju lokasi muat',
  loaded: 'Selesai muat',
  on_the_way: 'Dalam perjalanan',
  unloaded: 'Selesai bongkar',
  complete: 'Selesai',
}

export type PortalUnit = {
  id: string
  plate: string | null
  vehicleType: string | null
  driverName: string | null
  driverPhone: string | null
  stage: PortalStage
  loadedAt: string | null
  departedAt: string | null
  unloadedAt: string | null
  destination: string | null
  // Hanya terisi saat trip berjalan (menuju muat s/d sebelum selesai bongkar).
  position: {
    lat: number
    lng: number
    speed: number
    gpsTime: string | null
    live: boolean
  } | null
  gpsAvailable: boolean
  eta: string | null
  distKm: number | null
}

export type PortalOrder = {
  id: string
  reference: string
  trip: string | null
  createdAt: string
  quantity: number | null
  vehicleSummary: string | null
  units: PortalUnit[]
  done: boolean
}

export type PortalData = {
  company: string | null
  active: PortalOrder[]
  history: PortalOrder[]
  fetchedAt: string
}

type TruckRow = {
  id: string
  source: string | null
  vehicle_type: string | null
  plate_number: string | null
  driver_name: string | null
  driver_phone: string | null
  status: string | null
  trip_status: TripStatus | null
  finished_loading_at: string | null
  on_going_at: string | null
  finished_unloading_at: string | null
  completed_at: string | null
  destination_fence_id: string | null
}

type OrderRow = {
  id: string
  pk_number: string | null
  rft_tr_job: string | null
  trip: string | null
  status: string | null
  quantity: number | null
  vehicle_type: string | null
  created_at: string
  order_trucks: TruckRow[] | null
}

function stageOf(truck: TruckRow): PortalStage {
  switch (truck.trip_status) {
    case 'complete':
      return 'complete'
    case 'finished_unloading':
      return 'unloaded'
    case 'on_going':
      return 'on_the_way'
    case 'finished_loading':
      return 'loaded'
  }
  return DEPARTED_STATUSES.includes(truck.status || '') ? 'to_loading' : 'preparing'
}

const TRACKED_STAGES: PortalStage[] = ['to_loading', 'loaded', 'on_the_way']
const ETA_STAGES: PortalStage[] = ['loaded', 'on_the_way']
const DONE_STAGES: PortalStage[] = ['unloaded', 'complete']

// ilike tanpa wildcard: nama customer dicocokkan persis (abaikan huruf besar).
function exactIlike(value: string) {
  return value.trim().replace(/[\\%_]/g, (char) => `\\${char}`)
}

export async function loadCustomerPortal(userId: string): Promise<PortalData> {
  const admin = createAdminClient()
  const fetchedAt = new Date().toISOString()

  const { data: profile } = await admin
    .from('profiles')
    .select('role, is_active, customer_id')
    .eq('id', userId)
    .single()

  if (!profile || !profile.is_active || profile.role !== 'customer' || !profile.customer_id) {
    return { company: null, active: [], history: [], fetchedAt }
  }

  const { data: company } = await admin
    .from('customers')
    .select('name')
    .eq('id', profile.customer_id)
    .single()

  if (!company?.name) {
    return { company: null, active: [], history: [], fetchedAt }
  }

  const { data: orderRows, error } = await admin
    .from('orders')
    .select(
      `id, pk_number, rft_tr_job, trip, status, quantity, vehicle_type, created_at,
       order_trucks ( id, source, vehicle_type, plate_number, driver_name, driver_phone,
         status, trip_status, finished_loading_at, on_going_at, finished_unloading_at,
         completed_at, destination_fence_id )`
    )
    .ilike('customer', exactIlike(company.name))
    .not('status', 'in', `(${HIDDEN_ORDER_STATUSES.join(',')})`)
    .order('created_at', { ascending: false })
    .limit(300)

  if (error) throw new Error(error.message)

  const orders = (orderRows || []) as OrderRow[]
  const visibleTrucks = orders.flatMap((order) =>
    (order.order_trucks || []).filter((truck) => !HIDDEN_STATUSES.includes(truck.status || ''))
  )

  const tracked = visibleTrucks.filter((truck) => TRACKED_STAGES.includes(stageOf(truck)))

  // GPS & tujuan hanya diambil kalau ada unit yang sedang berjalan.
  const deviceByPlate = new Map<string, Awaited<ReturnType<typeof getDeviceLocations>>[number]>()
  const fenceById = new Map<string, Geofence>()

  if (tracked.length > 0) {
    const plateKeys = Array.from(
      new Set(tracked.map((truck) => normalizePlate(truck.plate_number)).filter(Boolean))
    )
    const fenceIds = Array.from(
      new Set(tracked.map((truck) => truck.destination_fence_id).filter(Boolean))
    ) as string[]

    const [devices, linksRes, fencesRes] = await Promise.all([
      getDeviceLocations().catch(() => []),
      admin.from('gps_device_links').select('plate_key, imei'),
      fenceIds.length
        ? admin.from('geofences').select('id, name, type, lat, lng, radius_m').in('id', fenceIds)
        : Promise.resolve({ data: [] as Geofence[] }),
    ])

    const plateByImei = new Map(
      (linksRes.data || []).map((link) => [link.imei as string, link.plate_key as string])
    )
    for (const device of devices) {
      const key = plateKeyForDevice(device, plateByImei, plateKeys)
      if (plateKeys.includes(key) && !deviceByPlate.has(key)) deviceByPlate.set(key, device)
    }
    for (const fence of (fencesRes.data || []) as Geofence[]) fenceById.set(String(fence.id), fence)
  }

  const now = new Date()

  function toUnit(truck: TruckRow): PortalUnit {
    const stage = stageOf(truck)
    const destination = truck.destination_fence_id
      ? fenceById.get(String(truck.destination_fence_id)) || null
      : null

    let position: PortalUnit['position'] = null
    let gpsAvailable = false
    let eta: string | null = null
    let distKm: number | null = null

    if (TRACKED_STAGES.includes(stage)) {
      const device = deviceByPlate.get(normalizePlate(truck.plate_number))
      if (device && device.lat !== null && device.lng !== null) {
        gpsAvailable = true
        const age = device.gpsTime
          ? now.getTime() - new Date(device.gpsTime.replace(' ', 'T') + 'Z').getTime()
          : Infinity
        position = {
          lat: device.lat,
          lng: device.lng,
          speed: device.speed,
          gpsTime: device.gpsTime,
          live: device.online && age <= LIVE_MS,
        }

        if (destination && ETA_STAGES.includes(stage)) {
          const meters = distanceMeters(position, destination)
          distKm = Math.round(meters / 100) / 10
          if (meters > destination.radius_m) {
            eta = estimateArrival(distKm, now, {
              city: isDalamKota(position.lat, position.lng),
              region: regionOf(position.lat, position.lng),
            }).toISOString()
          }
        }
      }
    }

    return {
      id: String(truck.id),
      plate: truck.plate_number,
      vehicleType: truck.vehicle_type,
      driverName: truck.driver_name,
      driverPhone: truck.driver_phone,
      stage,
      loadedAt: truck.finished_loading_at,
      departedAt: truck.on_going_at,
      unloadedAt: truck.finished_unloading_at,
      destination: destination?.name || null,
      position,
      gpsAvailable,
      eta,
      distKm,
    }
  }

  const portalOrders: PortalOrder[] = orders.map((order) => {
    const units = (order.order_trucks || [])
      .filter((truck) => !HIDDEN_STATUSES.includes(truck.status || ''))
      .map(toUnit)
      .sort((a, b) => (a.plate || '').localeCompare(b.plate || ''))

    return {
      id: String(order.id),
      reference: order.pk_number || order.rft_tr_job || '-',
      trip: order.trip,
      createdAt: order.created_at,
      quantity: order.quantity,
      vehicleSummary: order.vehicle_type,
      units,
      done:
        order.status === 'finished' ||
        (units.length > 0 && units.every((unit) => DONE_STAGES.includes(unit.stage))),
    }
  })

  return {
    company: company.name,
    active: portalOrders.filter((order) => !order.done),
    history: portalOrders.filter((order) => order.done).slice(0, 100),
    fetchedAt,
  }
}
