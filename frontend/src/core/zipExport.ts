// Pure, zero-dependency PKZIP 2.0 STORE archive builder with CRC-32 and UTF-8 flag (0x0800).
// Strictly free of React, DOM, Audio, OSMD, or WebCrypto.

export interface ZipEntry {
  name: string
  data: Uint8Array
  modifiedAt?: Date
}

const UTF8_FLAG = 0x0800
const COMPRESSION_STORE = 0
const VERSION_NEEDED = 20

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

export function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const safe = Number.isFinite(date.getTime()) ? date : new Date(Date.UTC(2026, 0, 1, 12, 0, 0))
  const year = Math.max(1980, Math.min(2107, safe.getFullYear()))
  const month = safe.getMonth() + 1
  const day = safe.getDate()
  const hours = safe.getHours()
  const minutes = safe.getMinutes()
  const seconds = Math.floor(safe.getSeconds() / 2)
  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f)
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f)
  return { dosTime, dosDate }
}

/**
 * Pure UTF-8 encoder (works identically in all JS runtimes without relying on DOM).
 */
export function encodeUtf8(text: string): Uint8Array {
  const bytes: number[] = []
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1)
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00)
        i++
      }
    }
    if (code <= 0x7f) {
      bytes.push(code)
    } else if (code <= 0x7ff) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code <= 0xffff) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      )
    }
  }
  return new Uint8Array(bytes)
}

/**
 * Sanitizes a filename stem for cross-platform ZIP archives (Windows, macOS, iOS, Android).
 * Keeps readable German umlauts (UTF-8 flag 0x0800), strips illegal/control chars, collapses spaces.
 */
export function sanitizeZipSegment(raw: string, fallback = 'Datei', maxChars = 56): string {
  const clean = raw
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
  const trimmed = Array.from(clean).slice(0, maxChars).join('').replace(/[._]+$/g, '')
  return trimmed || fallback
}

export function makeUniqueZipFilename(
  stem: string,
  extension: string,
  usedNames: Set<string>,
): string {
  const ext = extension.startsWith('.') ? extension.toLowerCase() : '.' + extension.toLowerCase()
  const base = sanitizeZipSegment(stem, 'Datei', 72)
  let candidate = base + ext
  let key = candidate.toLowerCase()
  let counter = 2
  while (usedNames.has(key)) {
    candidate = `${base}_${counter}${ext}`
    key = candidate.toLowerCase()
    counter++
  }
  usedNames.add(key)
  return candidate
}

export function sanitizeZipArchiveName(raw: string, fallback = 'Uebe-Paket'): string {
  const stem = sanitizeZipSegment(raw.replace(/\.zip$/i, ''), fallback, 64)
  return stem + '.zip'
}

/**
 * Builds an uncompressed (STORE) PKZIP archive with CRC-32 checksums and UTF-8 filenames.
 */
export function buildZipArchive(
  entries: readonly ZipEntry[],
  defaultDate = new Date(),
): Uint8Array<ArrayBuffer> {
  interface Prepared {
    nameBytes: Uint8Array
    data: Uint8Array
    crc: number
    dosTime: number
    dosDate: number
    localOffset: number
  }

  const used = new Set<string>()
  const prepared: Prepared[] = []
  let localTotal = 0
  let centralTotal = 0

  for (const entry of entries) {
    const dot = entry.name.lastIndexOf('.')
    const stem = dot > 0 ? entry.name.slice(0, dot) : entry.name
    const ext = dot > 0 ? entry.name.slice(dot) : ''
    const uniqueName = ext
      ? makeUniqueZipFilename(stem, ext, used)
      : (() => {
          const base = sanitizeZipSegment(stem, 'Datei', 72)
          let c = base
          let n = 2
          while (used.has(c.toLowerCase())) { c = `${base}_${n++}` }
          used.add(c.toLowerCase())
          return c
        })()
    const nameBytes = encodeUtf8(uniqueName)
    const { dosTime, dosDate } = toDosDateTime(entry.modifiedAt ?? defaultDate)
    const crc = crc32(entry.data)
    prepared.push({
      nameBytes,
      data: entry.data,
      crc,
      dosTime,
      dosDate,
      localOffset: localTotal,
    })
    localTotal += 30 + nameBytes.length + entry.data.length
    centralTotal += 46 + nameBytes.length
  }

  const totalSize = localTotal + centralTotal + 22
  const buffer = new ArrayBuffer(totalSize)
  const out = new Uint8Array(buffer)
  const view = new DataView(buffer)

  let offset = 0
  for (const item of prepared) {
    // Local file header
    view.setUint32(offset, 0x04034b50, true); offset += 4
    view.setUint16(offset, VERSION_NEEDED, true); offset += 2
    view.setUint16(offset, UTF8_FLAG, true); offset += 2
    view.setUint16(offset, COMPRESSION_STORE, true); offset += 2
    view.setUint16(offset, item.dosTime, true); offset += 2
    view.setUint16(offset, item.dosDate, true); offset += 2
    view.setUint32(offset, item.crc, true); offset += 4
    view.setUint32(offset, item.data.length, true); offset += 4
    view.setUint32(offset, item.data.length, true); offset += 4
    view.setUint16(offset, item.nameBytes.length, true); offset += 2
    view.setUint16(offset, 0, true); offset += 2 // extra field length
    out.set(item.nameBytes, offset); offset += item.nameBytes.length
    out.set(item.data, offset); offset += item.data.length
  }

  const centralOffset = offset
  for (const item of prepared) {
    // Central directory file header
    view.setUint32(offset, 0x02014b50, true); offset += 4
    view.setUint16(offset, VERSION_NEEDED, true); offset += 2 // version made by
    view.setUint16(offset, VERSION_NEEDED, true); offset += 2 // version needed
    view.setUint16(offset, UTF8_FLAG, true); offset += 2
    view.setUint16(offset, COMPRESSION_STORE, true); offset += 2
    view.setUint16(offset, item.dosTime, true); offset += 2
    view.setUint16(offset, item.dosDate, true); offset += 2
    view.setUint32(offset, item.crc, true); offset += 4
    view.setUint32(offset, item.data.length, true); offset += 4
    view.setUint32(offset, item.data.length, true); offset += 4
    view.setUint16(offset, item.nameBytes.length, true); offset += 2
    view.setUint16(offset, 0, true); offset += 2 // extra length
    view.setUint16(offset, 0, true); offset += 2 // comment length
    view.setUint16(offset, 0, true); offset += 2 // disk number start
    view.setUint16(offset, 0, true); offset += 2 // internal attributes
    view.setUint32(offset, 0, true); offset += 4 // external attributes
    view.setUint32(offset, item.localOffset, true); offset += 4
    out.set(item.nameBytes, offset); offset += item.nameBytes.length
  }

  // End of central directory record (EOCD)
  view.setUint32(offset, 0x06054b50, true); offset += 4
  view.setUint16(offset, 0, true); offset += 2 // disk number
  view.setUint16(offset, 0, true); offset += 2 // disk with central dir
  view.setUint16(offset, prepared.length, true); offset += 2
  view.setUint16(offset, prepared.length, true); offset += 2
  view.setUint32(offset, centralTotal, true); offset += 4
  view.setUint32(offset, centralOffset, true); offset += 4
  view.setUint16(offset, 0, true) // comment length

  return out
}
