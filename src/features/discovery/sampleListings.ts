import type { LatLng, LatLngLiteral } from 'leaflet'
import type { DiscoveryRadius } from './discoveryRadius'
import type { Listing } from './listing'

// Same spherical radius as LatLng.distanceTo, which filters the samples below.
const EARTH_RADIUS = 6_371_000
const DAY = 86_400_000

// Flat approximation, accurate to well under 1% within 5 km. Every sample is placed at least 200 m
// from the 1 / 2.5 / 5 km boundaries, so the error never moves one across.
function offset(center: LatLng, north: number, east: number): LatLngLiteral {
  const degreesPerMeter = 180 / (Math.PI * EARTH_RADIUS)
  return {
    lat: center.lat + north * degreesPerMeter,
    lng: center.lng + (east * degreesPerMeter) / Math.cos((center.lat * Math.PI) / 180),
  }
}

// Demo data, not real objects. Positions are offsets in meters from the discovery centre and
// posting times are relative to now, so the samples look current around the user's location and
// around the Mannheim fallback alike. Stands in for the planned `browseNearby` query, which will
// also return only listings within the radius.
export function nearbySampleListings(center: LatLng, radius: DiscoveryRadius): Listing[] {
  const at = (north: number, east: number) => offset(center, north, east)
  const now = Date.now()
  const daysAgo = (days: number) => new Date(now - days * DAY)
  const listings: Listing[] = [
    {
      id: 'demo-1',
      kind: 'item',
      title: 'Bookshelf',
      position: at(180, -240),
      createdAt: daysAgo(0),
    },
    {
      id: 'demo-2',
      kind: 'item',
      title: "Children's bike",
      position: at(-420, 310),
      createdAt: daysAgo(1),
    },
    {
      id: 'demo-3',
      kind: 'surprise_group',
      title: 'Box of kitchenware',
      count: 12,
      position: at(520, 480),
      createdAt: daysAgo(2),
    },
    {
      id: 'demo-4',
      kind: 'item',
      title: 'Desk lamp',
      position: at(-150, -760),
      createdAt: daysAgo(3),
    },
    {
      id: 'demo-5',
      kind: 'item',
      title: 'Armchair',
      position: at(1100, 600),
      createdAt: daysAgo(0),
    },
    {
      id: 'demo-6',
      kind: 'item',
      title: 'Two kitchen chairs',
      position: at(-1300, -900),
      createdAt: daysAgo(4),
    },
    {
      id: 'demo-7',
      kind: 'surprise_group',
      title: "Toys and children's books",
      count: 20,
      position: at(-700, 1700),
      createdAt: daysAgo(1),
    },
    {
      id: 'demo-8',
      kind: 'item',
      title: 'Potted houseplants',
      position: at(1600, -1300),
      createdAt: daysAgo(6),
    },
    {
      id: 'demo-9',
      kind: 'item',
      title: 'Wooden desk',
      position: at(2400, 1800),
      createdAt: daysAgo(2),
    },
    {
      id: 'demo-10',
      kind: 'surprise_group',
      title: 'Moving-out leftovers',
      position: at(-3200, -1500),
      createdAt: daysAgo(0),
    },
    {
      id: 'demo-11',
      kind: 'item',
      title: 'Box of novels',
      position: at(-900, 4200),
      createdAt: daysAgo(5),
    },
    {
      id: 'demo-12',
      kind: 'item',
      title: 'Garden chairs',
      position: at(3800, -2400),
      createdAt: daysAgo(3),
    },
  ]
  return listings.filter((listing) => center.distanceTo(listing.position) <= radius)
}
