import type { LatLngLiteral } from 'leaflet'
import { ADDRESS_MAX_LENGTH, roundLocation } from './postingDraft'

// Geoapify address autocomplete and reverse geocoding. The key ships in the browser bundle, so it is only safe
// when restricted to the app's origins in Geoapify's project settings (see README).
const API_KEY = import.meta.env.VITE_GEOAPIFY_API_KEY
const API_URL = 'https://api.geoapify.com/v1/geocode'
const TIMEOUT_MS = 10_000
// Beyond this, the nearest address found for a pin probably belongs to a different building.
const NEAREST_ADDRESS_MAX_METRES = 50

export const isGeocodingAvailable = !!API_KEY

export type AddressMatch = {
  // Ready to use as the pickup address, such as "Musterstraße 1, 68161 Mannheim".
  address: string
  location: LatLngLiteral
  // Only a street, postcode or town, so the location isn't a specific spot.
  approximate: boolean
}

type GeocodingResult = Record<string, unknown>

function isRecord(value: unknown): value is GeocodingResult {
  return typeof value === 'object' && value !== null
}

function text(result: GeocodingResult, key: string) {
  const value = result[key]
  return typeof value === 'string' ? value.trim() : ''
}

function joinParts(separator: string, ...parts: string[]) {
  return [...new Set(parts.filter(Boolean))].join(separator)
}

function toMatch(result: GeocodingResult): AddressMatch | undefined {
  const { lat, lon } = result
  if (typeof lat !== 'number' || typeof lon !== 'number') return undefined
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined

  // Composed rather than `formatted`, which ends with the country.
  const address =
    joinParts(
      ', ',
      text(result, 'name'),
      joinParts(' ', text(result, 'street'), text(result, 'housenumber')),
      joinParts(' ', text(result, 'postcode'), text(result, 'city')),
    ) || text(result, 'formatted')
  if (!address) return undefined

  return {
    address: address.slice(0, ADDRESS_MAX_LENGTH),
    location: roundLocation({ lat, lng: lon }),
    approximate: !text(result, 'housenumber') && text(result, 'result_type') !== 'amenity',
  }
}

async function request(
  endpoint: 'autocomplete' | 'reverse',
  params: Record<string, string>,
  signal: AbortSignal,
) {
  if (!API_KEY) throw new Error('Geocoding is not configured.')
  const url = new URL(`${API_URL}/${endpoint}`)
  // German place names, as on local street signs.
  url.search = new URLSearchParams({
    ...params,
    lang: 'de',
    format: 'json',
    apiKey: API_KEY,
  }).toString()

  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
  })
  if (!response.ok) throw new Error(`Geocoding failed with status ${response.status}.`)
  const data: unknown = await response.json()
  if (!isRecord(data) || !Array.isArray(data.results)) {
    throw new Error('Geocoding returned an unexpected response.')
  }
  return data.results.filter(isRecord)
}

// Suggestions for partly typed text. Germany only, since that's where the app's postings are;
// `near` only ranks them.
export async function suggestAddresses(
  query: string,
  near: LatLngLiteral | undefined,
  signal: AbortSignal,
) {
  const params: Record<string, string> = { text: query, filter: 'countrycode:de', limit: '5' }
  if (near) params.bias = `proximity:${near.lng},${near.lat}`
  const results = await request('autocomplete', params, signal)
  return results.map(toMatch).filter((match) => match !== undefined)
}

export async function findAddress({ lat, lng }: LatLngLiteral, signal: AbortSignal) {
  const [result] = await request('reverse', { lat: String(lat), lon: String(lng) }, signal)
  const match = result && toMatch(result)
  if (!match) return undefined
  const { distance } = result
  if (typeof distance === 'number' && distance > NEAREST_ADDRESS_MAX_METRES) {
    match.approximate = true
  }
  return match
}
