import { inflateRawSync, crc32 } from 'node:zlib'
import { DOMParser, XMLSerializer, type Element, type Document, type Node } from '@xmldom/xmldom'
import { zipSync, strToU8 } from 'fflate'
import { posix } from 'node:path'
export type { Element, Document }
export const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
export const xml = (s: string) =>
  new DOMParser({
    onError: (level) => {
      if (level !== 'warning') throw Error('XML 文档不完整')
    },
  }).parseFromString(s, 'application/xml')
export const serialize = (e: Node) => new XMLSerializer().serializeToString(e)
export const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
export const elements = (node: Element | Document, tag: string) =>
  Array.from(node.getElementsByTagNameNS('*', tag))
export const attr = (node: Element, key: string) =>
  node.getAttributeNS(ns, key) || node.getAttribute('w:' + key) || node.getAttribute(key) || ''
export const children = (el: Element, name: string) =>
  Array.from(el.childNodes).filter((n) => n.nodeType === 1 && (n as Element).localName === name) as Element[]
export function makeZip(files: Record<string, string | Uint8Array>) {
  return Buffer.from(
    zipSync(
      Object.fromEntries(Object.entries(files).map(([n, v]) => [n, typeof v === 'string' ? strToU8(v) : v])),
      { level: 6 },
    ),
  )
}
export function openPackage(data: Buffer) {
  // Only inflate bounded, allowlisted XML parts into memory. Never extract to a user path.
  if (data.length < 22 || data.length > 8 * 1024 * 1024) throw Error('文件须为不超过 8 MB 的标准 Office 文档')
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0 || end + 22 > data.length) throw Error('无法读取 Office 文件，请另存为 .xlsx 或 .docx')
  let pos = data.readUInt32LE(end + 16),
    total = 0
  const n = data.readUInt16LE(end + 10)
  if (n > 400 || pos > data.length || data.readUInt16LE(end + 4)) throw Error('文档分卷或条目过多')
  const files: Record<string, string> = Object.create(null)
  for (let i = 0; i < n; i++) {
    if (pos + 46 > end || data.readUInt32LE(pos) !== 0x02014b50) throw Error('压缩目录无效')
    const flags = data.readUInt16LE(pos + 8),
      mode = data.readUInt16LE(pos + 10),
      crc = data.readUInt32LE(pos + 16)
    const size = data.readUInt32LE(pos + 20),
      length = data.readUInt32LE(pos + 24),
      nameLen = data.readUInt16LE(pos + 28)
    const off = data.readUInt32LE(pos + 42),
      name = data.subarray(pos + 46, pos + 46 + nameLen).toString()
    pos += 46 + nameLen + data.readUInt16LE(pos + 30) + data.readUInt16LE(pos + 32)
    if (
      !name ||
      name.startsWith('/') ||
      name.includes('..') ||
      name.includes('\\') ||
      name.includes('\0') ||
      flags & 1 ||
      name in files ||
      /vbaproject|activex|embedded|embeddings|externallinks/i.test(name)
    )
      throw Error('禁止宏、外部工作簿、加密文件或异常路径')
    if (!/(\.xml|\.rels)$/i.test(name)) continue
    if (
      length > 6 * 1024 * 1024 ||
      (total += length) > 20 * 1024 * 1024 ||
      off + 30 > end ||
      data.readUInt32LE(off) !== 0x04034b50
    )
      throw Error('文档展开后过大或结构异常')
    const start = off + 30 + data.readUInt16LE(off + 26) + data.readUInt16LE(off + 28)
    if (start + size > end || ![0, 8].includes(mode)) throw Error('压缩方式不支持')
    const bin = data.subarray(start, start + size)
    const raw = mode === 8 ? inflateRawSync(bin, { maxOutputLength: length + 1 }) : bin
    if (raw.length !== length || crc32(raw) !== crc) throw Error('文档校验失败')
    const s = new TextDecoder('utf-8', { fatal: true }).decode(raw)
    if (/<!DOCTYPE|<!ENTITY|macroEnabled|TargetMode\s*=\s*["']External/i.test(s))
      throw Error('文档含外部引用、宏或不受支持的声明，请另存静态副本')
    files[name] = s
  }
  if (!files['[Content_Types].xml']) throw Error('缺少文件类型声明')
  return files
}
export const asNum = (s?: string) => {
  const v = s?.replace(/[,\s，￥¥]/g, '').match(/^-?\d+(?:\.\d+)?/)
  return v ? Number(v[0]) : null
}
export const cents = (s?: string) => {
  const n = asNum(s)
  return n == null ? null : Math.round(n * 100)
}
export const speedValue = (s: string) => {
  const m = /(\d+(?:\.\d+)?)\s*([MG])(?:bps|B|带宽)?/i.exec(s)
  return m ? +m[1] * (m[2].toUpperCase() === 'G' ? 1000 : 1) : 0
}
export type Sheet = {
  name: string
  rows: Map<number, Record<string, string>>
  data: (addr: string) => string
  merged: string[]
}
export function readWorkbook(files: Record<string, string>): Sheet[] {
  const wb = files['xl/workbook.xml']
  if (!wb) throw Error('未找到 Excel 工作簿')
  const ss = files['xl/sharedStrings.xml']
    ? elements(xml(files['xl/sharedStrings.xml']), 'si').map((si) =>
        elements(si, 't')
          .map((t) => t.textContent)
          .join('')
          .trim(),
      )
    : []
  const rels = elements(xml(files['xl/_rels/workbook.xml.rels']), 'Relationship')
  const sheets = elements(xml(wb), 'sheet')
  if (sheets.length > 25) throw Error('请拆分工作簿，最多 25 张表')
  return sheets.map((sh) => {
    const name = sh.getAttribute('name') || '工作表'
    const target = rels.find((r) => r.getAttribute('Id') === sh.getAttribute('r:id'))?.getAttribute('Target')
    const file = files[posix.resolve('/xl', target || '').slice(1)]
    if (!file) throw Error('工作表引用不完整')
    const doc = xml(file),
      rows = new Map<number, Record<string, string>>(),
      merged: string[] = []
    const cells = elements(doc, 'c')
    if (cells.length > 50000) throw Error('请拆分过大的数据表')
    const get = (a: string) => {
      const m = /^([A-Z]+)(\d+)$/.exec(a)
      return m ? rows.get(+m[2])?.[m[1]] || '' : ''
    }
    const put = (row: number, col: string, v: string) => {
      if (!rows.has(row)) rows.set(row, {})
      rows.get(row)![col] = v
    }
    for (const c of cells) {
      const m = /^([A-Z]{1,3})(\d+)$/.exec(c.getAttribute('r') || '')
      if (!m) continue
      const raw = elements(c, 'v')[0]?.textContent || '',
        type = c.getAttribute('t')
      const val =
        type === 's'
          ? ss[+raw]
          : type === 'inlineStr'
            ? elements(c, 't')
                .map((t) => t.textContent)
                .join('')
            : raw
      if (val?.trim()) put(+m[2], m[1], val.trim())
    }
    let expanded = 0
    for (const mc of elements(doc, 'mergeCell')) {
      const ref = mc.getAttribute('ref') || ''
      merged.push(ref)
      const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref)
      if (!m || m[1] !== m[3]) continue
      const value = get(m[1] + m[2])
      if (!value) continue
      if ((expanded += +m[4] - +m[2]) > 20000) throw Error('合并区域超出处理上限')
      for (let i = +m[2] + 1; i <= +m[4]; i++) put(i, m[1], value)
    }
    return { name, rows, data: get, merged }
  })
}
export function readTable(files: Record<string, string>) {
  const file = files['word/document.xml']
  if (!file) throw Error('未找到 Word 正文')
  const doc = xml(file),
    tables = elements(doc, 'tbl')
  if (!tables.length) throw Error('请使用包含服务名称、规格的 Word 表格')
  const tbl = tables.find((t) => /规格|带宽/.test(elements(t, 'tr')[0]?.textContent || '')) || tables[0]
  const trs = children(tbl, 'tr')
  if (trs.length > 510) throw Error('表格行数过多')
  const last: string[] = [],
    rows = trs.map((tr) => {
      const data: string[] = []
      const cells: Element[] = []
      for (const cell of children(tr, 'tc')) {
        const v = elements(cell, 't')
          .map((t) => t.textContent || '')
          .join('')
          .trim()
        const span = elements(cell, 'gridSpan')[0],
          merge = elements(cell, 'vMerge')[0]
        const width = span ? +attr(span, 'val') : 1
        if (!(width >= 1 && width <= 128)) throw Error('合并列数异常')
        for (let i = 0; i < width; i++) {
          const n = data.length
          if (!merge || attr(merge, 'val') === 'restart') last[n] = v
          data.push(last[n] || '')
          cells.push(cell)
        }
      }
      return { data, cells, tr }
    })
  return { doc, tbl, rows }
}
