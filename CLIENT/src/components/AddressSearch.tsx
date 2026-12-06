import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import '@arcgis/map-components/components/arcgis-search'

import Extent from '@arcgis/core/geometry/Extent.js'
import Point from '@arcgis/core/geometry/Point.js'
import type Polygon from '@arcgis/core/geometry/Polygon.js'
import Graphic from '@arcgis/core/Graphic.js'
import type MapView from '@arcgis/core/views/MapView.js'
import LocatorSearchSource from '@arcgis/core/widgets/Search/LocatorSearchSource.js'
import SearchSource from '@arcgis/core/widgets/Search/SearchSource.js'

import './AddressSearch.css'

import type { SearchHit } from '@/api/search'
import { fetchSearch } from '@/api/search'
import { ISRAEL_BOUNDS } from '@/config/map'

interface Props {
  mapRef: RefObject<MapView | null>
  ready: boolean
  onStopFound: (stopId: number) => void
  /** Highlights the city's boundary and returns it for the map to fit, or null if unknown */
  onCityFound: (cityCode: number) => Polygon | null
  onCleared: () => void
}

const STOP_ZOOM_SCALE = 2000
const SOURCE_NAME = 'תחנות וערים'

// Suggestions carry only text/key, so the hits are kept to resolve them on selection
const hitsByKey = new Map<string, SearchHit>()

const hitKey = (hit: SearchHit) => `${hit.type}:${hit.id}`

// Our own data: stop names/numbers and cities, served by the API
const createStopsAndCitiesSource = () => {
  const source = new SearchSource({
    placeholder: 'חיפוש תחנה, מספר תחנה, עיר או כתובת',
    minSuggestCharacters: 2,
    maxSuggestions: 6,
    // Navigation is done in the select-result handler: the default one ignores our scale
    autoNavigate: false,
    getSuggestions: async (
      { suggestTerm, maxSuggestions, sourceIndex },
      options
    ) => {
      const hits = await fetchSearch(
        suggestTerm,
        maxSuggestions ?? 6,
        options?.signal ?? undefined
      )
      return hits.map((hit) => {
        hitsByKey.set(hitKey(hit), hit)
        return {
          key: hitKey(hit),
          text: `${hit.name} · ${hit.subtitle}`,
          // Required for ArcGIS to route the selection back to this source
          sourceIndex,
        }
      })
    },
    getResults: async ({ suggestResult }, options) => {
      let hit = hitsByKey.get(String(suggestResult.key))
      // Enter without choosing a suggestion: behave as if the first one was chosen
      if (!hit && suggestResult.text) {
        const hits = await fetchSearch(
          suggestResult.text,
          1,
          options?.signal ?? undefined
        )
        hit = hits[0]
      }
      if (!hit) return []

      if (hit.bbox) {
        const [xmin, ymin, xmax, ymax] = hit.bbox
        const extent = new Extent({
          xmin,
          ymin,
          xmax,
          ymax,
          spatialReference: { wkid: 4326 },
        })
        const graphic = new Graphic({
          geometry: extent.center,
          attributes: { city_code: hit.id },
        })
        return [
          {
            name: hit.name,
            extent: extent.expand(1.2),
            feature: graphic,
            target: graphic,
          },
        ]
      }

      const point = new Point({
        longitude: hit.lon,
        latitude: hit.lat,
        spatialReference: { wkid: 4326 },
      })
      const graphic = new Graphic({
        geometry: point,
        attributes: { stop_id: hit.id },
      })
      return [{ name: hit.name, feature: graphic, target: graphic }]
    },
  })
  // `name` labels the source in the UI; it is missing from the base class typings
  return Object.assign(source, { name: SOURCE_NAME })
}

// ArcGIS World Geocoding Service, restricted to Israel; no addresses are stored on our side
const createAddressSource = () =>
  new LocatorSearchSource({
    name: 'כתובות',
    url: 'https://geocode-api.arcgis.com/arcgis/rest/services/World/GeocodeServer',
    apiKey: import.meta.env.VITE_ARCGIS_API_KEY,
    countryCode: 'ISR',
    language: 'he',
    localSearchDisabled: true,
    filter: { geometry: new Extent(ISRAEL_BOUNDS) },
    maxSuggestions: 5,
    minSuggestCharacters: 3,
  })

const AddressSearch = ({
  mapRef,
  ready,
  onStopFound,
  onCityFound,
  onCleared,
}: Props) => {
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const view = mapRef.current
    const container = containerRef.current
    if (!ready || !view || !container) return

    const search = document.createElement('arcgis-search')
    search.view = view
    search.includeDefaultSourcesDisabled = true
    // Without a key the geocoder opens an ArcGIS sign-in dialog that blocks all suggestions
    const sources: unknown[] = [createStopsAndCitiesSource()]
    if (import.meta.env.VITE_ARCGIS_API_KEY) sources.push(createAddressSource())
    else console.warn('VITE_ARCGIS_API_KEY is not set: address search is off')
    // The typings only list layer/locator sources, but custom sources work at runtime
    search.sources.addMany(sources as LocatorSearchSource[])
    // Our own stop tooltip replaces the ArcGIS result popup
    search.popupDisabled = true
    search.resultGraphicDisabled = true
    search.allPlaceholder = 'חיפוש תחנה, עיר או כתובת'
    const onSelect = (event: Event) => {
      const { result, source } = (
        event as CustomEvent<{
          result: { extent?: Extent | null; target: Graphic }
          source: { name?: string }
        }>
      ).detail
      onCleared() // a new result replaces the previous city highlight
      if (source.name !== SOURCE_NAME) return
      const attributes = result.target.attributes as {
        stop_id?: number
        city_code?: number
      } | null
      if (attributes?.stop_id != null) onStopFound(attributes.stop_id)
      // A city with a known boundary is framed by it; otherwise by the extent of its stops
      const boundary =
        attributes?.city_code != null ? onCityFound(attributes.city_code) : null
      void view.goTo(
        boundary ??
          result.extent ?? { target: result.target, scale: STOP_ZOOM_SCALE }
      )
    }
    search.addEventListener('arcgisSelectResult', onSelect)
    search.addEventListener('arcgisSearchClear', onCleared)
    // The clear button is rendered inside nested shadow roots and recreated on re-render,
    // so re-check periodically. Its ArcGIS title is replaced with a Hebrew aria-label.
    const findDeep = (root: ParentNode, selector: string): Element | null => {
      const found = root.querySelector(selector)
      if (found) return found
      for (const el of root.querySelectorAll('*')) {
        const nested = el.shadowRoot && findDeep(el.shadowRoot, selector)
        if (nested) return nested
      }
      return null
    }
    const fixClearButton = () => {
      if (!search.shadowRoot) return
      const action = findDeep(search.shadowRoot, 'calcite-action')
      if (action?.hasAttribute('title')) {
        action.removeAttribute('title')
        action.setAttribute('aria-label', 'ניקוי')
      }
    }
    const fixTimer = window.setInterval(fixClearButton, 300)
    container.append(search)

    return () => {
      window.clearInterval(fixTimer)
      search.removeEventListener('arcgisSelectResult', onSelect)
      search.removeEventListener('arcgisSearchClear', onCleared)
      search.remove()
    }
  }, [mapRef, ready, onStopFound, onCityFound, onCleared])

  return <div ref={containerRef} className="address-search" />
}

export default AddressSearch
