import { makeZip, esc } from './ooxml'
import { officeRel } from './docx'
import { type Customer } from '../core/customer'
const prolog = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const colors = ['182332', 'FFFFFF', '6A7282', 'C90C2D']
const fonts = colors
  .map(
    (color, i) =>
      `<font>${i === 0 || i === 2 ? '' : '<b/>'}<sz val="${[10, 10, 10, 16][i]}"/><color rgb="FF${color}"/><name val="Microsoft YaHei"/></font>`,
  )
  .join('')
const styles =
  prolog +
  `<styleSheet xmlns="${main}">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00;[Red](#,##0.00);0.00"/></numFmts>
<fonts count="4">${fonts}</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${['252F40', 'F2F5F8', 'FCE6EA'].map((c) => '<fill><patternFill patternType="solid"><fgColor rgb="FF' + c + '"/><bgColor indexed="64"/></patternFill></fill>').join('')}</fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10">${[
    [0, 0, 0],
    [3, 0, 0],
    [2, 0, 0],
    [1, 2, 0],
    [0, 0, 164],
    [0, 3, 0],
    [0, 3, 164],
    [0, 4, 0],
    [0, 4, 164],
    [0, 0, 0],
  ]
    .map(
      ([font, fill, fmt], i) =>
        `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyFont="1" applyAlignment="1" applyNumberFormat="1" applyFill="1"><alignment horizontal="${fmt ? 'right' : i === 9 ? 'center' : 'left'}" vertical="center" wrapText="1" indent="1"/></xf>`,
    )
    .join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
export type Cell = string | number | { v: string | number; style: number }
export function workbook(title: string, rows: Cell[][], widths: number[], quote = false) {
  const end = String.fromCharCode(64 + widths.length)
  const data = rows
    .map(
      (row, i) =>
        `<row r="${i + 1}" ht="${quote ? (i === 0 ? 40 : i === 1 ? 25 : i === 2 ? 27 : i === rows.length - 1 ? 32 : Math.max(32, 16 * Math.ceil(Math.max(String(row[1]).length / 10, String(row[2]).length / 13)))) : 23}" customHeight="1">${row
          .map((val, j) => {
            const v = typeof val === 'object' ? val.v : val
            const s =
              typeof val === 'object'
                ? val.style
                : quote
                  ? i === 0
                    ? 1
                    : i === 1
                      ? 2
                      : i === 2
                        ? 3
                        : i === rows.length - 1
                          ? j >= 7
                            ? 8
                            : 7
                          : j >= 7
                            ? i % 2
                              ? 4
                              : 6
                            : i % 2
                              ? 0
                              : 5
                  : i === 0
                    ? 3
                    : 0
            return `<c r="${String.fromCharCode(65 + j)}${i + 1}" s="${s}" ${typeof v === 'number' ? 't="n"><v>' + v + '</v>' : 't="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is>'}</c>`
          })
          .join('')}</row>`,
    )
    .join('')
  const pane = quote ? 3 : 1
  const sheet =
    prolog +
    `<worksheet xmlns="${main}" xmlns:r="${rel}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${end}${rows.length}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${pane}" topLeftCell="A${pane + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('')}</cols><sheetData>${data}</sheetData>${quote ? `<autoFilter ref="A3:${end}${rows.length - 1}"/><mergeCells count="2"><mergeCell ref="A1:${end}1"/><mergeCell ref="A2:${end}2"/></mergeCells>` : ''}<pageMargins left="0.28" right="0.28" top="0.55" bottom="0.55" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`
  return makeZip({
    '[Content_Types].xml':
      prolog +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[
        ['workbook', 'sheet.main'],
        ['styles', 'styles'],
        ['worksheets/sheet1', 'worksheet'],
      ]
        .map(
          ([a, b]) =>
            '<Override PartName="/xl/' +
            a +
            '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' +
            b +
            '+xml"/>',
        )
        .join('')}</Types>`,
    '_rels/.rels': officeRel('xl/workbook.xml'),
    'xl/workbook.xml':
      prolog +
      `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="${esc(title)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':
      prolog +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': sheet,
  })
}
export function excel(c: Customer) {
  return workbook(
    '网络报价',
    [
      [c.name + '　网络服务报价单'],
      [
        (c.demo ? '模拟报价　' : '') +
          'V' +
          c.revision +
          '　' +
          c.date +
          '　合同期 ' +
          c.months +
          ' 个月　单位为人民币元，单价按分四舍五入',
      ],
      [
        '序号',
        '技术服务',
        '线路',
        '规格',
        '计价单位',
        '数量',
        '税率',
        '未税单价',
        '含税单价',
        '合同未税',
        '合同含税',
      ],
      ...c.items.map((i) => [
        i.index,
        i.service,
        i.route,
        i.spec,
        i.unit,
        i.qty,
        i.tax / 100 + '%',
        i.net / 100,
        i.gross / 100,
        i.untaxed / 100,
        i.sum / 100,
      ]),
      ['合计', '', '', '', '', '', '', '', '', c.untaxed / 100, c.total / 100],
    ],
    [10, 25, 30, 12, 15, 10, 10, 17, 17, 19, 19],
    true,
  )
}
