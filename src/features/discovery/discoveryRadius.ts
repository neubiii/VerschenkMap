// Discovery-area radius in meters: the map view fits this area, and nearby_postings returns the
// postings within it. The function accepts at most 5,000 m.
export const DISCOVERY_RADIUS_OPTIONS = [1_000, 2_500, 5_000] as const

export type DiscoveryRadius = (typeof DISCOVERY_RADIUS_OPTIONS)[number]

// Owner requirement: a 5 km diameter area by default.
export const DEFAULT_DISCOVERY_RADIUS: DiscoveryRadius = 2_500
