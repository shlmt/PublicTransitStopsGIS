import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import '@arcgis/map-components/components/arcgis-search'

import type MapView from '@arcgis/core/views/MapView.js'

import './AddressSearch.css'

interface Props {
  mapRef: RefObject<MapView | null>
  ready: boolean
}

const AddressSearch = ({ mapRef, ready }: Props) => {
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const view = mapRef.current
    const container = containerRef.current
    if (!ready || !view || !container) return

    const search = document.createElement('arcgis-search')
    search.view = view
    search.allPlaceholder = 'חיפוש כתובת'
    container.append(search)

    return () => search.remove()
  }, [mapRef, ready])

  return <div ref={containerRef} className="address-search" />
}

export default AddressSearch
