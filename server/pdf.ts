import { PDFDocument, rgb, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { type Customer } from '../core/customer'
import { fmt } from '../core/schema'
const ink = rgb(0.09, 0.13, 0.19),
  red = rgb(0.84, 0.03, 0.14),
  sub = rgb(0.34, 0.39, 0.46),
  mist = rgb(0.94, 0.95, 0.965)
let fontData: Buffer | undefined
export async function pdf(c: Customer) {
  const root = path.join(process.env.SystemRoot || 'C:/Windows', 'Fonts')
  const file = ['Deng.ttf', 'simhei.ttf', 'simfang.ttf'].map((f) => path.join(root, f)).find(existsSync)
  if (!file) throw Error('缺少中文字体，请在客户页使用打印另存 PDF')
  fontData ??= readFileSync(file)
  const doc = await PDFDocument.create({ updateMetadata: false })
  doc.registerFontkit(fontkit)
  const font = await doc.embedFont(fontData, { subset: true })
  doc.setTitle('网络服务报价单 V' + c.revision)
  doc.setCreator('联通智链')
  doc.setProducer('联通智链')
  const W = 842,
    H = 595,
    margin = 34
  let page: PDFPage,
    y = 0
  const width = (s: string, size: number) => font.widthOfTextAtSize(s, size)
  const print = (v: string, x: number, top: number, sz: number, color = ink, right = false) => {
    page.drawText(v, { x: right ? x - width(v, sz) : x, y: H - top - sizeAdjust(sz), size: sz, font, color })
  }
  function sizeAdjust(sz: number) {
    return sz * 0.88
  }
  function wrap(v: string, w: number, sz: number) {
    const out: string[] = []
    let row = ''
    for (const ch of v) {
      if (width(row + ch, sz) > w && row) {
        out.push(row)
        row = ''
      }
      row += ch
    }
    out.push(row)
    return out
  }
  const cols = [31, 165, 156, 55, 65, 48, 83, 83, 88]
  const headers = [
    '序号',
    '技术服务',
    '线路',
    '规格',
    '数量 / 单位',
    '税率',
    '未税单价',
    '含税单价',
    '合同含税',
  ]
  function newPage() {
    page = doc.addPage([W, H])
    page.drawRectangle({ x: margin, y: H - 48, width: 5, height: 20, color: red })
    print('网络服务报价单', margin + 14, 26, 20)
    print((c.demo ? '模拟报价    ' : '') + 'V' + c.revision + '    ' + c.date, W - margin, 30, 11, sub, true)
    const title = wrap(c.name, 540, 13)
    title.forEach((s, i) => print(s, margin, 62 + i * 16, 13))
    print('合同期 ' + c.months + ' 个月     人民币元', W - margin, 63, 11, sub, true)
    y = 69 + title.length * 16
    page.drawRectangle({ x: margin, y: H - y - 27, width: W - 2 * margin, height: 27, color: mist })
    let x = margin
    headers.forEach((s, i) => {
      print(s, x + (i >= 6 ? cols[i] - 6 : 6), y + 8, 10, sub, i >= 6)
      x += cols[i]
    })
    y += 27
  }
  newPage()
  for (const i of c.items) {
    const cells = [
      String(i.index),
      i.service,
      i.route,
      i.spec,
      i.qty + ' / ' + i.unit,
      i.tax / 100 + '%',
      fmt(i.net, true),
      fmt(i.gross, true),
      fmt(i.sum, true),
    ]
    const rows = cells.map((s, j) => wrap(s, cols[j] - 11, 10))
    const h = Math.max(...rows.map((r) => r.length)) * 14 + 13
    if (y + h > H - 52) newPage()
    let x = margin
    rows.forEach((arr, j) => {
      arr.forEach((s, n) => print(s, x + (j >= 6 ? cols[j] - 6 : 6), y + 7 + n * 14, 10, ink, j >= 6))
      x += cols[j]
    })
    y += h
    page!.drawLine({
      start: { x: margin, y: H - y },
      end: { x: W - margin, y: H - y },
      thickness: 0.75,
      color: mist,
    })
  }
  if (y + 64 > H - 48) newPage()
  print('合同未税合计   ' + fmt(c.untaxed, true) + ' 元', margin + 4, y + 18, 11, sub)
  print('合同含税合计    ¥ ' + fmt(c.total, true), W - margin, y + 15, 16, red, true)
  print('金额按行计价，未税单价四舍五入到分后汇总。临租与按项费用仅计一次。', margin + 4, y + 43, 9, sub)
  doc.getPages().forEach((p, i) => {
    page = p
    print(c.demo ? '虚构样例，仅供演示' : '本页与同版本报价明细一并使用。', margin, H - 31, 9, sub)
    print(i + 1 + ' / ' + doc.getPageCount(), W - margin, H - 31, 9, sub, true)
  })
  return Buffer.from(await doc.save())
}
