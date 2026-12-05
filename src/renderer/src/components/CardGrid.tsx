/*
 * This component lays out a collection of cards as a grid, or as the kit's swipe row in a narrow window.
 * It is used by the Home statistics, the resource summary, the Claude links of the design tab and the authors.
 *
 * From 48rem up the cards stay in the grid the caller names (cols-2 to cols-5, or fit for as many columns as the
 * width allows). Below it they become one card at a time with the position, the hint and the previous and next buttons;
 * the row is a named region, so a keyboard or a screen reader reaches every card. Each card is a direct child; a child
 * that is false is skipped.
 */
import { SwipeRow } from '@skribly/ui/surfaces'
import { Children, type CSSProperties, type ReactNode } from 'react'
import { tr } from '../i18n'
import { useNarrow } from '../lib/narrow'

const FIT = 'repeat(auto-fit, minmax(220px, 1fr))'

export const cardPosition = (current: number, total: number): string => `${current} ${tr('z')} ${total}`

export function CardGrid({
  label,
  columns,
  style,
  tour,
  children
}: {
  label: string
  columns: 'cols-2' | 'cols-3' | 'cols-4' | 'cols-5' | 'fit'
  style?: CSSProperties
  tour?: string
  children: ReactNode
}) {
  const narrow = useNarrow()
  const cards = Children.toArray(children)
  if (narrow && cards.length > 1) {
    return (
      <div data-tour={tour} style={style}>
        <SwipeRow
          className="card-swipe"
          label={label}
          previousLabel={tr('Poprzednia karta')}
          nextLabel={tr('Następna karta')}
          hint={tr('Przesuń w bok, aby zobaczyć więcej')}
          positionLabel={cardPosition}
        >
          {cards}
        </SwipeRow>
      </div>
    )
  }
  return (
    <div
      className={columns === 'fit' ? 'grid' : `grid ${columns}`}
      data-tour={tour}
      style={columns === 'fit' ? { ...style, gridTemplateColumns: FIT } : style}
    >
      {cards}
    </div>
  )
}
