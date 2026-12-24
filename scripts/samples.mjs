import fs from 'node:fs'
import { register } from 'tsx/esm/api'
register()
const { workbook } = await import('../server/xlsx.ts')
const { makeZip, esc, ns } = await import('../server/ooxml.ts')
const { typesDocx, officeRel } = await import('../server/docx.ts')
fs.mkdirSync('samples', { recursive: true })
const samples = [
  ['开通地点', '连接地点', '带宽', '产品类型', '主备', '备注', '电路号', '数量'],
  ['郑州市金水区', '/', '200M', '互联网专线', '主', '市区', 'EXT-1', 1],
  ['郑州', '许昌', '20M', '精品网', '主', '比较档位', 'XC20', 1],
  ['郑州', '许昌', '50M', '精品网', '主', '比较档位', 'XC50', 1],
  ['郑州', '许昌', '100M', '精品网', '主', '比较档位', 'XC100', 1],
  ['郑州', '漯河', '20M', '精品网', '主', '分支', 'LH1', 1],
  ['郑州', '漯河', '20M', '精品网', '备线', '灾备', 'LH2', 1],
  ['郑州', '新乡', '20M', '精品网', '主', '分支', 'XX1', 1],
  ['郑州', '成都', '50M', '精品网', '主', '异地', 'CD1', 1],
]
fs.writeFileSync('samples/虚构组网.xlsx', workbook('清和物流', samples, [23, 20, 14, 21, 13, 23, 14, 10]))
const table = [
  [
    '项目名称',
    '技术服务名称',
    '规格',
    '税率',
    '单价（不含税）',
    '单价（含税）单位：元/月',
    '市场价格',
    '备注',
  ],
  ['澄星物流虚构演示', '郑州至安阳主干链路', '20M', '9', '/', '2390', '2680', '标准主线'],
  ['澄星物流虚构演示', '郑州至洛阳备用链路', '50M', '9', '/', '3900', '4200', '独立备线'],
  ['澄星物流虚构演示', '郑州至苏州主干链路', '100M', '9', '/', '6290', '7010', '单线路月租'],
]
const p = (str, b = false) =>
  `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="微软雅黑"/><w:sz w:val="${b ? 23 : 20}"/>${b ? '<w:b/>' : ''}</w:rPr><w:t>${esc(str)}</w:t></w:r></w:p>`
const widths = [1300, 2400, 850, 770, 1700, 1800, 1200, 1600]
const grid = widths.map((k) => '<w:gridCol w:w="' + k + '"/>').join('')
const edges = ['top', 'bottom', 'left', 'right', 'insideH', 'insideV']
  .map((k) => '<w:' + k + ' w:val="single" w:sz="5" w:color="BDC7D1"/>')
  .join('')
const body = table
  .map(
    (row, i) =>
      `<w:tr><w:trPr><w:trHeight w:val="690"/></w:trPr>${row.map((v, j) => `<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="${widths[j]}"/><w:vAlign w:val="center"/>${i === 0 ? '<w:shd w:fill="EFF3F8"/>' : ''}</w:tcPr>${p(v, i === 0)}</w:tc>`).join('')}</w:tr>`,
  )
  .join('')
const doc = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${ns}"><w:body>${p('澄星物流网络询价表（虚构资料）', true)}${p('按月计费，每项各一条。单位为人民币元。')}<w:tbl><w:tblPr><w:tblBorders>${edges}</w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>${p('仅供演示，签章处 __________________')}<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:left="1400" w:top="1300" w:bottom="1300" w:right="1400"/></w:sectPr></w:body></w:document>`
fs.writeFileSync(
  'samples/虚构询价.docx',
  makeZip({
    '[Content_Types].xml': typesDocx,
    '_rels/.rels': officeRel('word/document.xml'),
    'word/document.xml': doc,
  }),
)
fs.writeFileSync(
  'samples/虚构需求.txt',
  '\ufeff郑州市区总部互联网出口 500M；郑州至许昌 20M、50M、100M 比选；郑州至开封 20M 主备；郑州至成都 100M。\r\n',
)
