export interface SearchHit {
  type: 'stop' | 'city'
  id: number
  name: string
  subtitle: string
  lon?: number
  lat?: number
  bbox?: [number, number, number, number]
}

export async function fetchSearch(
  q: string,
  limit: number,
  signal?: AbortSignal
): Promise<SearchHit[]> {
  const url = new URL(
    '/search',
    import.meta.env.VITE_API_URL || 'http://localhost:8000'
  )
  url.searchParams.set('q', q)
  url.searchParams.set('limit', String(limit))

  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Search request failed: ${response.status}`)
  const data = (await response.json()) as { results: SearchHit[] }
  return data.results
}
