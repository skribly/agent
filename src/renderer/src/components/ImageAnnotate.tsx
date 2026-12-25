/*
 * A canvas editor for marking an image with a pen, arrows and boxes before it is sent to an agent.
 * The person opens it from an attached image or from a preview-browser screenshot; saving writes a new
 * PNG (or the annotated data URL for a screenshot) and leaves the original file as it is.
 */
import { Check, Pencil, Square, Type, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Modal } from './ui'
import { TextField } from '@skribly/ui/forms'
import { annotationText, annotationTextSize } from '@shared/image-annotate'
import { Button, IconButton } from '@skribly/ui/actions'
import { tr } from '../i18n/current'

const COLORS: { value: string; label: string }[] = [
  { value: '#dc2626', label: 'Czerwony' },
  { value: '#d97706', label: 'Żółty' },
  { value: '#111827', label: 'Czarny' },
  { value: '#f8fafc', label: 'Biały' }
]
const WIDTH = 3

type Point = { x: number; y: number }
type Tool = 'pen' | 'arrow' | 'box' | 'text'
type Shape =
  | { tool: 'pen'; color: string; width: number; points: Point[] }
  | { tool: 'arrow' | 'box'; color: string; width: number; from: Point; to: Point }
  | { tool: 'text'; color: string; at: Point; text: string; size: number }

const pos = (e: ReactPointerEvent<HTMLCanvasElement>, canvas: HTMLCanvasElement): Point => {
  const r = canvas.getBoundingClientRect()
  return {
    x: ((e.clientX - r.left) / r.width) * canvas.width,
    y: ((e.clientY - r.top) / r.height) * canvas.height
  }
}

const arrowHead = (ctx: CanvasRenderingContext2D, from: Point, to: Point, size: number): void => {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  ctx.beginPath()
  ctx.moveTo(to.x, to.y)
  ctx.lineTo(to.x - size * Math.cos(angle - Math.PI / 6), to.y - size * Math.sin(angle - Math.PI / 6))
  ctx.moveTo(to.x, to.y)
  ctx.lineTo(to.x - size * Math.cos(angle + Math.PI / 6), to.y - size * Math.sin(angle + Math.PI / 6))
  ctx.stroke()
}

const paint = (ctx: CanvasRenderingContext2D, shape: Shape): void => {
  ctx.strokeStyle = shape.color
  ctx.fillStyle = shape.color
  if (shape.tool === 'text') {
    ctx.font = `600 ${shape.size}px system-ui, sans-serif`
    ctx.textBaseline = 'top'
    ctx.lineWidth = Math.max(2, shape.size / 6)
    ctx.strokeStyle = shape.color === '#111827' ? '#f8fafc' : '#111827'
    ctx.strokeText(shape.text, shape.at.x, shape.at.y)
    ctx.fillText(shape.text, shape.at.x, shape.at.y)
    return
  }
  ctx.lineWidth = shape.width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (shape.tool === 'pen') {
    if (!shape.points.length) return
    ctx.beginPath()
    ctx.moveTo(shape.points[0].x, shape.points[0].y)
    for (const p of shape.points.slice(1)) ctx.lineTo(p.x, p.y)
    if (shape.points.length === 1) ctx.lineTo(shape.points[0].x + 0.1, shape.points[0].y)
    ctx.stroke()
    return
  }
  if (shape.tool === 'box') {
    ctx.strokeRect(
      Math.min(shape.from.x, shape.to.x),
      Math.min(shape.from.y, shape.to.y),
      Math.abs(shape.to.x - shape.from.x),
      Math.abs(shape.to.y - shape.from.y)
    )
    return
  }
  ctx.beginPath()
  ctx.moveTo(shape.from.x, shape.from.y)
  ctx.lineTo(shape.to.x, shape.to.y)
  ctx.stroke()
  arrowHead(ctx, shape.from, shape.to, Math.max(12, shape.width * 5))
}

export function ImageAnnotate({
  title,
  src,
  onSave,
  onClose
}: {
  title: string
  src: string
  onSave: (dataUrl: string) => void
  onClose: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [tool, setTool] = useState<Tool>('pen')
  const [color, setColor] = useState<string>(COLORS[0].value)
  const [shapes, setShapes] = useState<Shape[]>([])
  const [draft, setDraft] = useState<Shape | null>(null)
  const [label, setLabel] = useState('')

  const draw = useCallback(
    (next: Shape | null = draft) => {
      const canvas = canvasRef.current
      if (!canvas || !image) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0)
      for (const shape of shapes) paint(ctx, shape)
      if (next) paint(ctx, next)
    },
    [image, shapes, draft]
  )

  useEffect(() => {
    draw(draft)
  }, [draw, draft])

  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const at = pos(e, canvas)
    if (tool === 'text') {
      const text = annotationText(label)
      if (text)
        setShapes((list) => [...list, { tool: 'text', color, at, text, size: annotationTextSize(canvas.width) }])
      return
    }
    canvas.setPointerCapture(e.pointerId)
    setDraft(
      tool === 'pen'
        ? { tool: 'pen', color, width: WIDTH, points: [at] }
        : { tool: tool as 'arrow' | 'box', color, width: WIDTH, from: at, to: at }
    )
  }

  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!draft || !canvasRef.current) return
    const at = pos(e, canvasRef.current)
    if (draft.tool === 'text') return
    const next: Shape = draft.tool === 'pen' ? { ...draft, points: [...draft.points, at] } : { ...draft, to: at }
    setDraft(next)
    draw(next)
  }

  const up = () => {
    if (!draft) return
    setShapes((list) => [...list, draft])
    setDraft(null)
  }

  return (
    <Modal
      title={title}
      wide
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            {tr('Anuluj')}
          </Button>
          <Button
            onPress={() => {
              draw(null)
              const data = canvasRef.current?.toDataURL('image/png')
              if (data) onSave(data)
            }}
          >
            <Check size={14} /> {tr('Zapisz oznaczenia')}
          </Button>
        </>
      }
    >
      <div className="image-annotate">
        <img src={src} alt="" hidden onLoad={(e) => setImage(e.currentTarget)} />
        <div className="image-annotate-tools">
          <Button variant={tool === 'pen' ? 'primary' : 'outline'} size="sm" onPress={() => setTool('pen')}>
            <Pencil size={13} /> {tr('Pióro')}
          </Button>
          <Button variant={tool === 'arrow' ? 'primary' : 'outline'} size="sm" onPress={() => setTool('arrow')}>
            {tr('Strzałka')}
          </Button>
          <Button variant={tool === 'box' ? 'primary' : 'outline'} size="sm" onPress={() => setTool('box')}>
            <Square size={13} /> {tr('Prostokąt')}
          </Button>
          <Button variant={tool === 'text' ? 'primary' : 'outline'} size="sm" onPress={() => setTool('text')}>
            <Type size={13} /> {tr('Tekst')}
          </Button>
          {tool === 'text' && (
            <TextField
              value={label}
              onChange={setLabel}
              label={tr('Tekst do wpisania na obrazie')}
              placeholder={tr('Tekst do wpisania na obrazie')}
              maxLength={120}
            />
          )}
          <span className="grow" />
          {COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              className={`image-annotate-swatch${c.value === color ? ' on' : ''}`}
              style={{ background: c.value }}
              aria-label={tr(`Kolor: ${c.label}`)}
              aria-pressed={c.value === color}
              onClick={() => setColor(c.value)}
            />
          ))}
          <IconButton
            label={tr('Cofnij')}
            variant="ghost"
            size="sm"
            isDisabled={!shapes.length}
            onPress={() => setShapes((list) => list.slice(0, -1))}
          >
            <Undo2 size={13} />
          </IconButton>
          <Button variant="ghost" size="sm" isDisabled={!shapes.length} onPress={() => setShapes([])}>
            {tr('Wyczyść')}
          </Button>
        </div>
        <div className="image-annotate-stage">
          {image && (
            <canvas
              ref={canvasRef}
              width={image.naturalWidth || image.width}
              height={image.naturalHeight || image.height}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
            />
          )}
        </div>
      </div>
    </Modal>
  )
}
