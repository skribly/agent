/*
 * Keeps the app's own floating boxes inside the window: the overlays that do not come from the kit (whose React Aria
 * popovers flip and shift on their own), such as the label menu opened at the pointer, the session peek beside the
 * sidebar and the menus that open above a composer.
 *
 * fitBox moves a box of a known size so it stays at least pad pixels from every edge of the viewport; a box larger than
 * the viewport starts at pad and its own max-height and scroll do the rest. roomAbove measures the space between the top
 * of an anchor and the top of the nearest ancestor that clips its overflow (or of the window), so a menu that opens
 * upwards can cap its height to it. fitAbove is the callback ref that writes that room into --room on the menu.
 */

export interface Box {
  left: number
  top: number
}

export function fitBox(
  x: number,
  y: number,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  pad = 8
): Box {
  const left = Math.max(pad, Math.min(x, viewport.width - size.width - pad))
  const top = Math.max(pad, Math.min(y, viewport.height - size.height - pad))
  return { left, top }
}

const clips = (el: Element): boolean => {
  const style = getComputedStyle(el)
  return style.overflowY !== 'visible' || style.overflowX !== 'visible'
}

export function roomAbove(anchor: Element, pad = 8): number {
  let limit = 0
  for (let p = anchor.parentElement; p; p = p.parentElement) {
    if (!clips(p)) continue
    limit = Math.max(0, p.getBoundingClientRect().top)
    break
  }
  return anchor.getBoundingClientRect().top - limit - pad
}

export const MIN_ROOM = 96

export function fitAbove(menu: HTMLElement | null): void {
  const anchor = menu?.parentElement
  if (!menu || !anchor) return
  menu.style.setProperty('--room', `${Math.max(MIN_ROOM, Math.floor(roomAbove(anchor) - 4))}px`)
}
