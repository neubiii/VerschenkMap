export function focusPageHeading(heading: HTMLElement | null) {
  heading?.focus({ preventScroll: true })
  heading?.closest('main')?.scrollTo({ top: 0 })
}
