'use client'

import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { PlusCircle } from 'lucide-react'

export type DriverOption = {
  id: string
  name: string
  phone: string | null
  plate_number: string | null
}

type DriverAutocompleteProps = {
  value: string
  onChange: (value: string) => void
  // Dipanggil saat driver dipilih dari daftar: isi No. HP (dan plat kalau kosong).
  onSelect?: (driver: DriverOption) => void
  disabled?: boolean
  className?: string
  placeholder?: string
}

const defaultClass =
  'w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10'

// Pilih driver dari master `drivers`, seperti memilih customer di Create Order.
export default function DriverAutocomplete({
  value,
  onChange,
  onSelect,
  disabled,
  className,
  placeholder = 'Ketik nama driver',
}: DriverAutocompleteProps) {
  const [found, setFound] = useState<DriverOption[]>([])
  const [open, setOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const keyword = value.trim()
    if (!keyword) return

    const supabase = createClient()
    const timeout = setTimeout(async () => {
      const safe = keyword.replace(/[%,()]/g, ' ')
      const { data, error } = await supabase
        .from('drivers')
        .select('id, name, phone, plate_number')
        .eq('is_active', true)
        .or(`name.ilike.%${safe}%,plate_number.ilike.%${safe}%`)
        .order('name')
        .limit(8)

      if (error) {
        // Tabel belum ada (migrasi belum dijalankan): input tetap bisa diketik.
        setFound([])
        return
      }
      setFound((data || []) as DriverOption[])
    }, 250)

    return () => clearTimeout(timeout)
  }, [value])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const suggestions = value.trim() ? found : []

  function handleSelect(driver: DriverOption) {
    onChange(driver.name)
    onSelect?.(driver)
    setOpen(false)
    setHighlightedIndex(-1)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || suggestions.length === 0) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlightedIndex((current) => (current < suggestions.length - 1 ? current + 1 : 0))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlightedIndex((current) => (current > 0 ? current - 1 : suggestions.length - 1))
    } else if (event.key === 'Enter') {
      if (highlightedIndex >= 0) {
        event.preventDefault()
        handleSelect(suggestions[highlightedIndex])
      }
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  const isExactMatch = suggestions.some(
    (item) => item.name.toLowerCase() === value.trim().toLowerCase()
  )
  const showNewIndicator = value.trim().length > 1 && !isExactMatch && suggestions.length === 0

  return (
    <div ref={containerRef} className="relative">
      <input
        type="text"
        value={value}
        onChange={(event) => {
          onChange(event.target.value)
          setOpen(true)
          setHighlightedIndex(-1)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        disabled={disabled}
        className={className || defaultClass}
      />

      {open && suggestions.length > 0 && (
        <div className="absolute z-30 mt-1.5 w-full overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
          {suggestions.map((item, index) => (
            <button
              key={item.id}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => handleSelect(item)}
              className={`block w-full px-3.5 py-2 text-left transition ${
                index === highlightedIndex ? 'bg-[#2563EB]/5' : 'hover:bg-gray-50'
              }`}
            >
              <span className="block text-sm font-semibold text-gray-900">{item.name}</span>
              <span className="block text-xs text-gray-500">
                {[item.plate_number, item.phone].filter(Boolean).join(' · ') || 'Tanpa plat / No. HP'}
              </span>
            </button>
          ))}
        </div>
      )}

      {open && showNewIndicator && (
        <div className="absolute z-30 mt-1.5 w-full rounded-lg border border-amber-100 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-700">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <PlusCircle className="h-3.5 w-3.5" />
            Driver baru — otomatis masuk daftar driver saat disimpan
          </span>
        </div>
      )}
    </div>
  )
}
