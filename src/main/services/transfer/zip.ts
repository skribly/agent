/*
 * A small zip writer and reader on node:zlib, so the export needs no dependency. The writer stores every file
 * deflated with a CRC-32 and the central directory; the reader accepts only what that writer (or any plain zip
 * without encryption, zip64 or multiple disks) produces, and refuses names with "..", absolute names, backslashes
 * and NUL, too many entries and anything that inflates past the limits, so a hostile archive cannot write outside
 * a folder or fill the memory. No Electron import: it is tested on buffers.
 */
import zlib from 'node:zlib'

export interface ZipEntry {
  name: string
  data: Buffer
}

export const ZIP_LIMITS = { entries: 2000, entryBytes: 20 * 1024 * 1024, totalBytes: 100 * 1024 * 1024 }

export class ZipError extends Error {}

const TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(data: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const dosTime = (d: Date): { time: number; date: number } => ({
  time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
  date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
})

export const safeEntryName = (name: string): boolean =>
  name.length > 0 &&
  name.length <= 255 &&
  !name.startsWith('/') &&
  !/[\\\0]/.test(name) &&
  !/^[A-Za-z]:/.test(name) &&
  !name.split('/').some((part) => part === '..' || part === '.')

export function writeZip(entries: ZipEntry[], now = new Date()): Buffer {
  const { time, date } = dosTime(now)
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    if (!safeEntryName(entry.name)) throw new ZipError(`Unsafe name in archive: ${entry.name}`)
    const name = Buffer.from(entry.name, 'utf8')
    const packed = zlib.deflateRawSync(entry.data)
    const crc = crc32(entry.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    parts.push(local, name, packed)
    const head = Buffer.alloc(46)
    head.writeUInt32LE(0x02014b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(20, 6)
    head.writeUInt16LE(0x0800, 8)
    head.writeUInt16LE(8, 10)
    head.writeUInt16LE(time, 12)
    head.writeUInt16LE(date, 14)
    head.writeUInt32LE(crc, 16)
    head.writeUInt32LE(packed.length, 20)
    head.writeUInt32LE(entry.data.length, 24)
    head.writeUInt16LE(name.length, 28)
    head.writeUInt32LE(offset, 42)
    central.push(head, name)
    offset += local.length + name.length + packed.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, directory, end])
}

const bad = (why: string): never => {
  throw new ZipError(why)
}

export function readZip(buf: Buffer, limits = ZIP_LIMITS): Map<string, Buffer> {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  if (eocd < 0) return bad('Not a zip archive.')
  const count = buf.readUInt16LE(eocd + 10)
  const dirSize = buf.readUInt32LE(eocd + 12)
  const dirStart = buf.readUInt32LE(eocd + 16)
  if (count > limits.entries) return bad('The archive has too many files.')
  if (dirStart + dirSize > buf.length) return bad('The archive is damaged.')
  const out = new Map<string, Buffer>()
  let total = 0
  let p = dirStart
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) return bad('The archive is damaged.')
    const flags = buf.readUInt16LE(p + 8)
    const method = buf.readUInt16LE(p + 10)
    const crc = buf.readUInt32LE(p + 16)
    const packedSize = buf.readUInt32LE(p + 20)
    const size = buf.readUInt32LE(p + 24)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    p += 46 + nameLen + extraLen + commentLen
    if (flags & 1) return bad('Encrypted archives are not supported.')
    if (!safeEntryName(name)) return bad(`The archive has an unsafe name: ${name}`)
    if (name.endsWith('/')) continue
    if (out.has(name)) return bad('The archive repeats a file name.')
    if (size > limits.entryBytes) return bad('A file in the archive is too large.')
    total += size
    if (total > limits.totalBytes) return bad('The archive is too large.')
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) return bad('The archive is damaged.')
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const packed = buf.subarray(start, start + packedSize)
    if (packed.length !== packedSize) return bad('The archive is damaged.')
    let data: Buffer
    if (method === 0) data = Buffer.from(packed)
    else if (method === 8) {
      try {
        data = zlib.inflateRawSync(packed, { maxOutputLength: limits.entryBytes })
      } catch {
        return bad('The archive is damaged.')
      }
    } else return bad('The archive uses an unsupported compression.')
    if (data.length !== size || crc32(data) !== crc) return bad('The archive is damaged.')
    out.set(name, data)
  }
  return out
}
