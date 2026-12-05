/*
 * Tests for the zip writer and reader: a round trip, and the refusals (path traversal, absolute and backslash names,
 * a damaged checksum, a bomb that inflates past the limit, too many entries, not a zip).
 *
 * The traversal test overwrites the names in the local and central headers with "../" plus the same length.
 */
import zlib from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { must } from '../helpers/must'
import { readZip, writeZip, ZipError } from '../../src/main/services/transfer/zip'

const files = [
  { name: 'manifest.json', data: Buffer.from('{"a":1}') },
  { name: 'dir/readme.txt', data: Buffer.from('zażółć gęślą jaźń '.repeat(50)) }
]

describe('zip', () => {
  it('round-trips files, including UTF-8 text', () => {
    const out = readZip(writeZip(files))
    expect([...out.keys()]).toEqual(['manifest.json', 'dir/readme.txt'])
    expect(must(out.get('dir/readme.txt')).equals(files[1].data)).toBe(true)
  })

  it('refuses to write or read an unsafe name', () => {
    for (const name of ['../x', '/etc/passwd', 'a\\b', 'C:/x', 'a/../b', './a'])
      expect(() => writeZip([{ name, data: Buffer.from('x') }])).toThrow(ZipError)
    const zip = writeZip([{ name: 'safe/aaaa', data: Buffer.from('x') }])
    const bad = Buffer.from(zip)
    for (let i = 0; i < bad.length - 9; i++)
      if (bad.subarray(i, i + 9).toString() === 'safe/aaaa') bad.write('../bbbbbb', i)
    expect(() => readZip(bad)).toThrow(ZipError)
  })

  it('detects a damaged file and a file that is not a zip', () => {
    const zip = Buffer.from(writeZip([{ name: 'a.txt', data: Buffer.from('hello hello hello') }]))
    zip[zip.indexOf(Buffer.from('a.txt')) + 7] ^= 0xff
    expect(() => readZip(zip)).toThrow(ZipError)
    expect(() => readZip(Buffer.from('not a zip at all, just text'))).toThrow(ZipError)
  })

  it('stops an archive that inflates past the limit or has too many entries', () => {
    const big = writeZip([{ name: 'big.bin', data: Buffer.alloc(200_000, 1) }])
    expect(() => readZip(big, { entries: 10, entryBytes: 1000, totalBytes: 5000 })).toThrow(ZipError)
    const many = writeZip([1, 2, 3].map((n) => ({ name: `f${n}`, data: Buffer.from('x') })))
    expect(() => readZip(many, { entries: 2, entryBytes: 1000, totalBytes: 5000 })).toThrow(ZipError)
    expect(zlib.deflateRawSync(Buffer.alloc(10)).length).toBeGreaterThan(0)
  })
})
