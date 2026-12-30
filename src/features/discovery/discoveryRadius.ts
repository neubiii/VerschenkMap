export const DISCOVERY_RADIUS_OPTIONS = [1_000, 2_500, 5_000] as const

export type DiscoveryRadius = (typeof DISCOVERY_RADIUS_OPTIONS)[number]

export const DEFAULT_DISCOVERY_RADIUS: DiscoveryRadius = 2_500
