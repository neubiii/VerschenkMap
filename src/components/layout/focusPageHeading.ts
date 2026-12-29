// The heading can already be in view in the sticky page header, so focusing it doesn't scroll.
export function focusPageHeading(heading: HTMLElement | null) {
  heading?.focus({ preventScroll: true })
  heading?.closest('main')?.scrollTo({ top: 0 })
}
