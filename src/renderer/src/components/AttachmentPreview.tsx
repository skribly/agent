/*
 * The preview of an attached file, opened from its chip in a draft (AgentToolbar.tsx) or under a sent message: an
 * image, a sound with the system's playback controls, a rendered Markdown file, a CSV or TSV table, highlighted JSON or
 * code, the list of files in a ZIP archive, and a button that opens a PDF in the system's reader. The file is read when
 * its preview opens, so the chip always shows what is on the disk now. The code editor loads only when it is needed.
 * A recording that was attached has no captions, so its caption track is empty. A long table, list or text scrolls in an
 * area of its own that takes the focus, as in the kit, so it can be read from the keyboard.
 */
import { FileArchive, FileQuestion, FileText, Paperclip } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Button } from '@skribly/ui/actions'
import {
  ARCHIVE_ENTRIES_SHOWN,
  attachmentName,
  type ArchivePreview,
  type AttachmentPreview
} from '@shared/attachment-preview'
import { csvTable, TABLE_COLUMNS_SHOWN, TABLE_ROWS_SHOWN } from '@shared/csv-table'
import { formatSize } from '@shared/task-attachments'
import { tr } from '../i18n'
import { api } from '../lib/api'
import { attempt } from '../store/app'
import { Empty, Markdown, Modal, Spinner } from './ui'

const CodeEditor = lazy(async () => ({ default: (await import('./CodeEditor')).CodeEditor }))

const fill = (text: string, ...values: (string | number)[]): string =>
  text.replace(/\{(\d)\}/g, (_, i: string) => String(values[Number(i)]))

const scrollArea = (label: string) => ({ 'aria-label': label, tabIndex: 0 })

function Table({ text }: { text: string }) {
  const table = useMemo(() => csvTable(text), [text])
  return (
    <>
      <section className="attachment-scroll" {...scrollArea(tr('Tabela'))}>
        <table className="attachment-table" data-no-i18n>
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column} scope="col">
                  {table.head[column]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.at}>
                {table.columns.map((column) => (
                  <td key={column}>{row.cells[column]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {table.allRows > TABLE_ROWS_SHOWN && (
        <p className="small muted">
          {fill(tr('Podgląd pokazuje pierwsze wiersze: {0} z {1}.'), TABLE_ROWS_SHOWN, table.allRows)}
        </p>
      )}
      {table.allColumns > TABLE_COLUMNS_SHOWN && (
        <p className="small muted">
          {fill(tr('Podgląd pokazuje pierwsze kolumny: {0} z {1}.'), TABLE_COLUMNS_SHOWN, table.allColumns)}
        </p>
      )}
    </>
  )
}

function Archive({ entries, files, size }: ArchivePreview) {
  if (!files) return <Empty icon={<FileArchive />} title="To archiwum jest puste" />
  return (
    <>
      <p className="small muted">
        {fill(tr('Pliki w archiwum: {0}. Rozmiar po rozpakowaniu: {1}.'), files, formatSize(size))}
      </p>
      <section className="attachment-scroll" {...scrollArea(tr('Pliki w archiwum'))}>
        <table className="attachment-table">
          <thead>
            <tr>
              <th scope="col">Plik</th>
              <th scope="col">Rozmiar</th>
            </tr>
          </thead>
          <tbody data-no-i18n>
            {entries.map((entry) => (
              <tr key={entry.at}>
                <td>{entry.name}</td>
                <td>{formatSize(entry.size)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {files > ARCHIVE_ENTRIES_SHOWN && (
        <p className="small muted">
          {fill(tr('Podgląd pokazuje pierwsze pliki: {0} z {1}.'), ARCHIVE_ENTRIES_SHOWN, files)}
        </p>
      )}
    </>
  )
}

function NoPreview({ file, title, text }: { file: string; title: string; text?: string }) {
  return (
    <Empty icon={<FileQuestion />} title={title} text={text}>
      <Button variant="outline" onPress={() => void api.revealPath(file)}>
        Pokaż w folderze
      </Button>
    </Empty>
  )
}

function Content({ file, preview }: { file: string; preview: AttachmentPreview }) {
  const [silent, setSilent] = useState(false)
  if (preview.kind === 'missing')
    return <Empty icon={<FileQuestion />} title="Nie ma już tego pliku" text="Został przeniesiony albo usunięty." />
  if (preview.kind === 'tooLarge') return <NoPreview file={file} title="Plik jest za duży do podglądu" />
  if (preview.kind === 'none') return <NoPreview file={file} title="Ten plik nie ma podglądu" />
  if (preview.kind === 'pdf')
    return (
      <Empty
        icon={<FileText />}
        title={attachmentName(file)}
        text="Dokument PDF otwiera się w programie do plików PDF."
      >
        <Button onPress={() => void attempt(() => api.attachmentPdfOpen(file))}>Otwórz PDF</Button>
      </Empty>
    )
  if (preview.kind === 'image')
    return (
      <div className="attachment-image">
        <img src={preview.url} alt={attachmentName(file)} />
      </div>
    )
  if (preview.kind === 'audio')
    return silent ? (
      <NoPreview file={file} title="Nie udało się odtworzyć nagrania" />
    ) : (
      <audio
        className="attachment-audio"
        controls
        src={preview.url}
        aria-label={attachmentName(file)}
        onError={() => setSilent(true)}
      >
        <track kind="captions" />
      </audio>
    )
  if (preview.kind === 'archive') return <Archive {...preview} />
  if (!preview.text.trim()) return <Empty icon={<FileText />} title="Ten plik jest pusty" />
  return (
    <>
      {preview.kind === 'table' ? (
        <Table text={preview.text} />
      ) : preview.kind === 'markdown' ? (
        <section className="attachment-scroll" {...scrollArea(tr('Treść pliku'))} data-no-i18n>
          <Markdown text={preview.text} />
        </section>
      ) : (
        <div className="attachment-code">
          <Suspense fallback={<Spinner />}>
            <CodeEditor value={preview.text} language={preview.language} readOnly />
          </Suspense>
        </div>
      )}
      {preview.cut && <p className="small muted">Plik jest długi, więc podgląd pokazuje tylko jego początek.</p>}
    </>
  )
}

function PreviewDialog({ file, onClose }: { file: string; onClose: () => void }) {
  const [read, setRead] = useState<{ preview?: AttachmentPreview; error?: string }>()
  useEffect(() => {
    let alive = true
    api.attachmentPreview(file).then(
      (preview) => alive && setRead({ preview }),
      (error: Error) => alive && setRead({ error: error.message })
    )
    return () => {
      alive = false
    }
  }, [file])
  return (
    <Modal title={<span data-no-i18n>{attachmentName(file)}</span>} onClose={onClose} wide>
      <div className="attachment-preview">
        {read?.preview ? (
          <Content file={file} preview={read.preview} />
        ) : read?.error ? (
          <NoPreview file={file} title="Nie udało się pokazać pliku" text={read.error} />
        ) : (
          <Spinner />
        )}
      </div>
    </Modal>
  )
}

export function AttachmentName({ file }: { file: string }) {
  const [open, setOpen] = useState(false)
  const name = attachmentName(file)
  return (
    <>
      <button
        type="button"
        className="file-chip-open"
        data-no-i18n
        aria-label={fill(tr('Podgląd pliku {0}'), name)}
        onClick={() => setOpen(true)}
      >
        <span className="ellipsis">{name}</span>
      </button>
      {open && <PreviewDialog file={file} onClose={() => setOpen(false)} />}
    </>
  )
}

export function SentFiles({ files }: { files: string[] }) {
  return (
    <div className="file-chips sent-files" data-no-i18n>
      {[...new Set(files)].map((file) => (
        <span key={file} className="badge" title={file}>
          <Paperclip size={11} aria-hidden /> <AttachmentName file={file} />
        </span>
      ))}
    </div>
  )
}
