import type { LatLng, LatLngLiteral } from 'leaflet'
import type { DiscoveryRadius } from './discoveryRadius'
import type { Posting } from './listing'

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

// Demo data, not real objects or people: poster names are German placeholder names, and postings
// without one stand for posters who hid their identity. Erika Mustermann's two postings stay
// separate: postings are never merged by poster name or position. Positions are offsets in meters
// from the discovery centre and posting times are relative to now, so the samples look current
// around the user's location and around the Mannheim fallback alike. Stands in for the planned
// `browseNearby` query, which will also return only listings within the radius.
export function nearbySamplePostings(center: LatLng, radius: DiscoveryRadius): Posting[] {
  const at = (north: number, east: number) => offset(center, north, east)
  const now = Date.now()
  const daysAgo = (days: number) => new Date(now - days * DAY)
  const postings: Posting[] = [
    {
      id: 'demo-1',
      kind: 'items',
      items: [
        { id: 'demo-1a', title: 'Bookshelf' },
        { id: 'demo-1b', title: 'Floor lamp' },
        { id: 'demo-1c', title: 'Picture frames' },
      ],
      posterName: 'Erika Mustermann',
      position: at(180, -240),
      createdAt: daysAgo(0),
    },
    {
      id: 'demo-2',
      kind: 'items',
      items: [{ id: 'demo-2a', title: "Children's bike" }],
      position: at(-420, 310),
      createdAt: daysAgo(1),
    },
    {
      id: 'demo-3',
      kind: 'surprise_group',
      title: 'Box of kitchenware',
      posterName: 'Familie Beispiel',
      count: 12,
      position: at(520, 480),
      createdAt: daysAgo(2),
    },
    {
      id: 'demo-4',
      kind: 'items',
      items: [{ id: 'demo-4a', title: 'Desk lamp' }],
      position: at(-150, -760),
      createdAt: daysAgo(3),
    },
    {
      id: 'demo-5',
      kind: 'items',
      items: [{ id: 'demo-5a', title: 'Armchair' }],
      posterName: 'Max Mustermann',
      position: at(1100, 600),
      createdAt: daysAgo(0),
    },
    {
      id: 'demo-6',
      kind: 'items',
      items: [
        { id: 'demo-6a', title: 'Kitchen table' },
        { id: 'demo-6b', title: 'Two kitchen chairs' },
      ],
      position: at(-1300, -900),
      createdAt: daysAgo(4),
    },
    {
      id: 'demo-7',
      kind: 'surprise_group',
      title: "Toys and children's books",
      posterName: 'Erika Mustermann',
      count: 20,
      position: at(-700, 1700),
      createdAt: daysAgo(1),
    },
    {
      id: 'demo-8',
      kind: 'items',
      items: [{ id: 'demo-8a', title: 'Potted houseplants' }],
      position: at(1600, -1300),
      createdAt: daysAgo(6),
    },
    {
      id: 'demo-9',
      kind: 'items',
      items: [{ id: 'demo-9a', title: 'Wooden desk' }],
      posterName: 'Max Mustermann',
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
      kind: 'items',
      items: [{ id: 'demo-11a', title: 'Box of novels' }],
      posterName: 'Familie Beispiel',
      position: at(-900, 4200),
      createdAt: daysAgo(5),
    },
    {
      id: 'demo-12',
      kind: 'items',
      items: [{ id: 'demo-12a', title: 'Garden chairs' }],
      position: at(3800, -2400),
      createdAt: daysAgo(3),
    },
  ]
  return postings.filter((posting) => center.distanceTo(posting.position) <= radius)
}
