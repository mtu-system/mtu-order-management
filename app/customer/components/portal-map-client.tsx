'use client'

import dynamic from 'next/dynamic'
import type { PortalMarker } from './portal-map'

// Leaflet butuh window -- render hanya di browser.
const PortalMap = dynamic(() => import('./portal-map'), {
  ssr: false,
  loading: () => <div className="h-[360px] w-full animate-pulse rounded-xl bg-slate-100" />,
})

export default function PortalMapClient({ markers }: { markers: PortalMarker[] }) {
  return <PortalMap markers={markers} />
}
