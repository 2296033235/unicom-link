import {
  openPackage,
  readTable,
  ns,
  serialize,
  makeZip,
  attr,
  children,
  elements,
  type Element,
  esc,
} from './ooxml'
import { columns } from './importer'
import { type Atlas, type Project } from '../core/schema'
import { calculate, withoutTax } from '../core/pricing'
import { customerData, type Customer } from '../core/customer'

const num = (v: number) => (v / 100).toFixed(2)
function put(cell: Element, value: string) {
  const doc = cell.ownerDocument!
  const ps = children(cell, 'p')
  let p = ps[0]
  if (!p) {
    p = doc.createElementNS(ns, 'w:p')
    cell.appendChild(p)
  }
  const runs = children(p, 'r')
  let r = runs[0]
  if (!r) {
    r = doc.createElementNS(ns, 'w:r')
    p.appendChild(r)
  }
  let t = children(r, 't')[0]
  if (!t) {
    t = doc.createElementNS(ns, 'w:t')
    r.appendChild(t)
  }
  // Source placeholders can use a three-character indent. Reset it only in the populated cells.
  for (const indent of [...elements(p, 'ind'), ...elements(p, 'pStyle')])
    indent.parentNode?.removeChild(indent)
  for (const jc of elements(p, 'jc')) jc.setAttributeNS(ns, 'w:val', 'center')
  t.textContent = value
  for (const other of elements(cell, 't')) if (other !== t) other.textContent = ''
}
export const typesDocx =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
export const officeRel = (target: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="${target}"/></Relationships>`
function internalDoc(project: Project, atlas: Atlas, docId: string, files: Record<string, string>) {
  const { rows, doc, tbl } = readTable(files),
    cols = columns(rows[0].data)
  if (cols.net < 0 || cols.gross < 0 || cols.tax < 0)
    throw Error('原表缺少税率或含税、未税列，不能按格式回填')
  const calc = calculate(project.draft, project.book, atlas, project.sources, project.grants)
  const sources = Object.values(project.sources).filter((s) => s.doc === docId)
  for (const s of sources) {
    const r = rows[s.row! - 1],
      line = project.draft.lines.find((l) => l.origin === s.id),
      q = line ? calc.byId[line.id] : undefined
    if (!r) continue
    const trPr = children(r.tr, 'trPr')[0]
    if (trPr && !children(trPr, 'cantSplit').length)
      trPr.insertBefore(doc.createElementNS(ns, 'w:cantSplit'), trPr.firstChild)
    if (line?.product === 'vpn' && s.row && rows[s.row]?.data[cols.service] === s.service)
      for (const cell of r.cells)
        for (const pp of elements(cell, 'pPr'))
          pp.insertBefore(doc.createElementNS(ns, 'w:keepNext'), pp.firstChild)
    const matched = q?.gross != null && q?.net != null
    const gross = matched ? q!.gross : s.gross
    const tax = matched ? q!.tax : s.line.tax
    if (tax != null) put(r.cells[cols.tax], String(tax / 100))
    if (line?.speed && line.speed !== s.line.speed) put(r.cells[cols.spec], line.speed + 'M')
    else if (line?.product === 'other' && line.spec.length > 5) {
      put(r.cells[cols.spec], line.spec)
      for (const style of elements(r.cells[cols.spec], 'sz')) style.setAttributeNS(ns, 'w:val', '17')
    }
    put(r.cells[cols.net], gross != null && tax != null ? num(withoutTax(gross, tax)) : '待核')
    put(r.cells[cols.gross], gross == null ? '待询价' : num(gross))
  }
  const tag = doc.createElementNS(ns, 'w:p')
  const p = (v: string) => {
    const r = doc.createElementNS(ns, 'w:r'),
      pr = doc.createElementNS(ns, 'w:rPr'),
      color = doc.createElementNS(ns, 'w:color'),
      size = doc.createElementNS(ns, 'w:sz')
    color.setAttributeNS(ns, 'w:val', 'B31226')
    size.setAttributeNS(ns, 'w:val', '18')
    pr.appendChild(color)
    pr.appendChild(size)
    r.appendChild(pr)
    const t = doc.createElementNS(ns, 'w:t')
    t.textContent = v
    r.appendChild(t)
    tag.appendChild(r)
  }
  p('内部复核稿 V' + project.rev + '　缺价沿用原表含税参考，按行反算未税。仅供内部核对，禁止对外报价。')
  tbl.parentNode!.insertBefore(tag, tbl)
  const head = children(rows[0].tr, 'trPr')[0] || doc.createElementNS(ns, 'w:trPr')
  if (!head.parentNode) rows[0].tr.insertBefore(head, rows[0].tr.firstChild)
  if (!children(head, 'tblHeader').length) head.appendChild(doc.createElementNS(ns, 'w:tblHeader'))
  files['word/document.xml'] = serialize(doc)
  // Remove package properties and their relationships. Keep the table, section layout and original formatting.
  for (const part of Object.keys(files)) if (part.startsWith('docProps/')) delete files[part]
  files['_rels/.rels'] = officeRel('word/document.xml')
  files['[Content_Types].xml'] = files['[Content_Types].xml'].replace(
    /<Override\b[^>]*docProps\/[^>]*\/>/g,
    '',
  )
  return makeZip(files)
}
// Customer documents are freshly built. Only numerical layout values and merge geometry may cross the boundary.
function publicDoc(c: Customer, files: Record<string, string>) {
  const { rows } = readTable(files),
    h = columns(rows[0].data)
  if (
    rows[0].cells.length !== 8 ||
    h.service !== 1 ||
    h.spec !== 2 ||
    h.tax !== 3 ||
    h.net !== 4 ||
    h.gross !== 5 ||
    h.market !== 6 ||
    h.remark !== 7
  )
    throw Error('当前客户模板列结构未核准，请使用 Excel 或 PDF')
  if (c.items.some((i) => !i.sourceRow) || new Set(c.items.map((i) => i.sourceRow)).size !== c.items.length)
    throw Error('当前方案含模板外或拆分明细，请使用 Excel 或 PDF 交付')
  const map = new Map(c.items.map((i) => [i.sourceRow!, i]))
  const para = (v: string, sz = 22, align = 'center', bold = false) =>
    `<w:p><w:pPr><w:spacing w:before="35" w:after="35"/><w:jc w:val="${align}"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="仿宋"/><w:sz w:val="${sz}"/>${bold ? '<w:b/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(v)}</w:t></w:r></w:p>`
  const widths = [900, 2050, 850, 590, 1200, 1200, 900, 1100]
  const cells = (values: string[], spans: string[] = [], header = false) =>
    values
      .map(
        (v, j) =>
          `<w:tc><w:tcPr><w:tcW w:w="${widths[j]}" w:type="dxa"/>${spans[j] || ''}<w:vAlign w:val="center"/></w:tcPr>${para(v, header ? 19 : 20)}</w:tc>`,
      )
      .join('')
  const tr = (v: string, head = false) =>
    `<w:tr><w:trPr><w:cantSplit/>${head ? '<w:tblHeader/>' : ''}<w:trHeight w:val="614" w:hRule="atLeast"/></w:trPr>${v}</w:tr>`
  let table = tr(
    cells(
      ['项目名称', '技术服务名称', '规格', '税率', '单价（不含税）元', '单价（含税）元', '市场价格', '备注'],
      [],
      true,
    ),
    true,
  )
  const merge = ['<w:vMerge w:val="restart"/>', '<w:vMerge/>']
  let name = '',
    sn = ''
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]
    if (new Set(r.cells).size < 7) continue
    const entry = map.get(i + 1)
    const serviceStart =
      attr(elements(r.cells[1], 'vMerge')[0] || r.cells[1], 'val') !== 'continue' &&
      (!elements(r.cells[1], 'vMerge').length || attr(elements(r.cells[1], 'vMerge')[0], 'val') === 'restart')
    if (serviceStart) sn = ''
    if (!entry) continue
    const spans = [merge[+!!name], sn === entry.service ? merge[1] : merge[0]]
    table += tr(
      cells(
        [
          name ? '' : c.name,
          sn === entry.service ? '' : entry.service,
          entry.spec,
          entry.tax / 100 + '%',
          num(entry.net),
          num(entry.gross),
          '—',
          entry.qty + ' ' + (entry.unit === '月' || entry.unit === '年' ? '条/' + entry.unit : entry.unit),
        ],
        spans,
      ),
    )
    name = c.name
    sn = entry.service
  }
  table += tr(
    `<w:tc><w:tcPr><w:gridSpan w:val="8"/></w:tcPr>${para('合同含税合计 ' + num(c.total) + ' 元，未税 ' + num(c.untaxed) + ' 元')}</w:tc>`,
  )
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((s) => `<w:${s} w:val="single" w:sz="4" w:color="222222"/>`)
    .join('')
  const body =
    para(c.name + '询价表', 32, 'center', true) +
    para(
      (c.demo ? '模拟报价　' : '') + 'V' + c.revision + '　合同期 ' + c.months + ' 个月　金额单位为人民币元',
      21,
      'left',
    ) +
    `<w:tbl><w:tblPr><w:tblW w:w="8790" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr><w:tblGrid>${widths.map((w) => '<w:gridCol w:w="' + w + '"/>').join('')}</w:tblGrid>${table}</w:tbl>` +
    para('注　单位报价保留两位小数。', 21, 'left') +
    para('承包商名称（盖章）                                  ', 22, 'right') +
    para('法定代表人（法定授权代表人）签名                      ', 22, 'right') +
    para('日期                                      ', 22, 'right')
  return makeZip({
    '[Content_Types].xml': typesDocx,
    '_rels/.rels': officeRel('word/document.xml'),
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${ns}"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440"/></w:sectPr></w:body></w:document>`,
  })
}
export function word(project: Project, atlas: Atlas, docId: string, buf: Buffer, internal: boolean) {
  const files = openPackage(buf)
  if (internal) return internalDoc(project, atlas, docId, files)
  if (
    project.draft.lines.some(
      (l) => l.layer === 'plan' && l.include && (!l.origin || project.sources[l.origin]?.doc !== docId),
    )
  )
    throw Error('有其他来源的项目，请使用 Excel 或 PDF 输出整份方案')
  return publicDoc(customerData(project, atlas), files)
}
