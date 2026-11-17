'use client'

import { useEffect, useRef } from 'react'
import 'leaflet/dist/leaflet.css'
import type { Map as LeafletMap, LayerGroup } from 'leaflet'

export type PortalMarker = {
  id: string
  lat: number
  lng: number
  title: string
  subtitle: string
  live: boolean
  color: string
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

export default function PortalMap({ markers }: { markers: PortalMarker[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const layerRef = useRef<LayerGroup | null>(null)
  const leafletRef = useRef<typeof import('leaflet') | null>(null)
  const fittedRef = useRef(false)
  const markersRef = useRef(markers)

  function draw() {
    const L = leafletRef.current
    const map = mapRef.current
    const layer = layerRef.current
    if (!L || !map || !layer) return

    const list = markersRef.current
    layer.clearLayers()
    for (const marker of list) {
      const icon = L.divIcon({
        className: '',
        iconSize: [18, 18],
        html: `<div style="width:18px;height:18px;border-radius:9999px;background:${marker.color};border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);opacity:${marker.live ? 1 : 0.5}"></div>`,
      })
      L.marker([marker.lat, marker.lng], { icon })
        .bindPopup(`<strong>${escapeHtml(marker.title)}</strong><br/>${escapeHtml(marker.subtitle)}`)
        .bindTooltip(escapeHtml(marker.title))
        .addTo(layer)
    }

    // Zoom otomatis sekali saja, supaya refresh tidak mengganggu yang sedang digeser.
    if (!fittedRef.current && list.length > 0) {
      fittedRef.current = true
      if (list.length === 1) map.setView([list[0].lat, list[0].lng], 12)
      else map.fitBounds(L.latLngBounds(list.map((m) => [m.lat, m.lng])), { padding: [40, 40], maxZoom: 12 })
    }
  }

  useEffect(() => {
    let cancelled = false

    ;(async () => {
      const L = (await import('leaflet')).default
      if (cancelled || !containerRef.current || mapRef.current) return

      leafletRef.current = L
      const map = L.map(containerRef.current).setView([-2.5, 118], 5)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; OpenStreetMap',
      }).addTo(map)
      layerRef.current = L.layerGroup().addTo(map)
      mapRef.current = map
      draw()
    })()

    return () => {
      cancelled = true
      mapRef.current?.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [])

  useEffect(() => {
    markersRef.current = markers
    draw()
  }, [markers])

  return (
    <div
      ref={containerRef}
      className="h-[360px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
    />
  )
}
