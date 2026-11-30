import type { RefObject } from 'react'
import { useCallback, useRef, useState } from 'react'

import type MapView from '@arcgis/core/views/MapView.js'

import type { SelectedStop } from '@/hooks/useStopsLayer'

import { calculateElevation, type ElevationResult } from '@/services/elevation'

export type SelectionTarget = 'from' | 'to'

export function useElevationComparison(
  mapRef: RefObject<MapView | null>,
  ready: boolean
) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState<SelectedStop | null>(null)
  const [to, setTo] = useState<SelectedStop | null>(null)
  const [selectionTarget, setSelectionTarget] =
    useState<SelectionTarget | null>(null)
  const [result, setResult] = useState<ElevationResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestId = useRef(0)

  const close = useCallback(() => {
    setOpen(false)
    setSelectionTarget(null)
  }, [])
  const toggle = useCallback(() => {
    setOpen((currentlyOpen) => {
      if (currentlyOpen) setSelectionTarget(null)
      return !currentlyOpen
    })
  }, [])
  const startSelecting = useCallback((target: SelectionTarget) => {
    setSelectionTarget((current) => (current === target ? null : target))
  }, [])
  const selectStop = useCallback(
    (stop: SelectedStop) => {
      if (!selectionTarget) return
      requestId.current++
      if (selectionTarget === 'from') setFrom(stop)
      else setTo(stop)
      setSelectionTarget(null)
      setResult(null)
      setError(null)
      setLoading(false)
    },
    [selectionTarget]
  )
  const clear = useCallback(() => {
    requestId.current++
    setFrom(null)
    setTo(null)
    setSelectionTarget(null)
    setResult(null)
    setError(null)
    setLoading(false)
  }, [])

  const calculate = useCallback(async () => {
    const map = mapRef.current?.map
    if (!ready || !map || !from || !to) return

    const currentRequest = ++requestId.current
    setLoading(true)
    setResult(null)
    setError(null)
    try {
      const comparison = await calculateElevation(
        map,
        [from.longitude, from.latitude],
        [to.longitude, to.latitude]
      )
      if (requestId.current === currentRequest) setResult(comparison)
    } catch (cause) {
      if (requestId.current !== currentRequest) return
      setError(cause instanceof Error ? cause.message : 'חישוב הגובה נכשל')
    } finally {
      if (requestId.current === currentRequest) setLoading(false)
    }
  }, [from, mapRef, ready, to])

  return {
    open,
    from,
    to,
    selectionTarget,
    result,
    loading,
    error,
    close,
    toggle,
    startSelecting,
    calculate,
    selectStop,
    clear,
  }
}
