import {
  makeLine,
  policy,
  id,
  route,
  bw,
  type Atlas,
  type Line,
  type Sources,
  type Book,
  type ScriptItem,
  type Draft,
} from './schema'
export function sampleBook(): Book {
  const speeds = [5, 10, 20, 30, 50, 100, 200, 300, 500, 800, 1000, 2000, 5000, 10000]
  const values = [240, 300, 420, 530, 760, 1040, 1580, 2040, 2620, 3200, 3980, 6690, 10800, 16800]
  return {
    id: 'demo-v1',
    name: '演示资费 1.0',
    demo: true,
    status: 'published',
    created: new Date().toISOString(),
    policy: { ...policy, markup: 1000, assumptions: false },
    notes: [
      '所有金额、赠送资源和核准均为虚构，仅用于离线评估。',
      '省际及低于基线须模拟省级审批。互联网接入按郑州业务区分档。',
    ],
    net: speeds.map((speed, i) => ({
      speed,
      standard: values[i] * 500,
      urban: values[i] * 150,
      county: values[i] * 120,
      fusion: values[i] * 180,
      v4: speed >= 500 ? 16 : speed >= 100 ? 8 : 4,
      v6: speed >= 100 ? '/56' : '/64',
      ref: '演示 · 互联网 N' + (i + 1),
    })),
    wan: speeds.map((speed, i) => ({
      speed,
      localStd: values[i] * 1000,
      longStd: values[i] * 3000,
      local: values[i] * 100,
      intra: values[i] * 450,
      inter: values[i] * 600,
      ref: '演示 · 精品网 W' + (i + 1),
    })),
  }
}
export function demoDraft(atlas: Atlas, large = false) {
  const list: Line[] = [
    makeLine({
      product: 'net',
      aLabel: '郑州总部',
      b: '',
      area: 'urban',
      speed: 500,
      locked: true,
      minSpeed: 200,
    }),
    ...['110000', '310000', '440100', '510100', '610100', '650100', '411000', '410700', '411100'].map(
      (b, i) => makeLine({ b, speed: [100, 100, 50, 50, 20, 20, 20, 20, 20][i], minSpeed: i < 2 ? 50 : 10 }),
    ),
    makeLine({ b: '310000', speed: 20, kind: 'backup', locked: true }),
    ...['420100', '230100', '530100', '350100'].map((b, i) =>
      makeLine({ b, speed: [50, 100, 100, 50][i], layer: 'existing' }),
    ),
  ]
  if (large) {
    const cities = Object.values(atlas).filter(
      (p) => p.level === 2 && p.id !== '410100' && !list.some((l) => l.b === p.id),
    )
    for (let i = 0; i < 103; i++)
      list.push(
        makeLine({ b: cities[(i * 3) % cities.length].id, speed: [20, 50, 100][i % 3], circuit: 'L' + i }),
      )
    for (const speed of [50, 100]) list.push(makeLine({ b: '411000', speed }))
  }
  const sources: Sources = {}
  list.forEach((l, i) => {
    l.origin = l.id
    sources[l.id] = {
      id: l.id,
      where: '虚构需求 第 ' + (i + 1) + ' 条',
      tag: 'demo',
      raw: route(l, atlas) + ' ' + bw(l.speed) + ' ' + (l.kind === 'backup' ? '备线' : '主线'),
      line: { ...l },
    }
  })
  const draft: Draft = {
    name: large ? '远山物流 · 百线压力样例' : '星瀚科技 · 全国组网',
    months: 12,
    bookId: 'demo-v1',
    lines: list,
  }
  return { draft, sources, decisions: {}, grants: {} }
}
export const defaultScripts = (): ScriptItem[] =>
  [
    [
      '首次报价',
      '介绍本次报价',
      '我把这次的报价按线路拆开了。已确认的部分合起来是{金额}，还需询价的单独留了一列。您看我们先从总部出口过，还是先看各地的主备需求？',
    ],
    [
      '价格异议',
      '先对齐计费条件',
      '咱们先核对一下两边的带宽、合同期和 IP 数量是否一致。可以保留关键线路，其他部分我再给您算一版，看看一年能省多少。',
    ],
    [
      '方案调整',
      '请客户确认升档范围',
      '我会保留原方案，先预演这次调整。您可以直接看地图上变动的线路，确认哪些要一起采购，哪些只选一档。',
    ],
    [
      '续约',
      '核对原合同',
      '续约前我们一起确认下当前月租、剩余周期、地址资源和备线使用情况。我会把继续使用和调整带宽两套费用列出来。',
    ],
    [
      '首次报价',
      '项目跟进',
      '关于{方案}，我把已匹配部分按{月数}个月计算。待确认的项目我会逐项标明，等您确定后再出正式版本。',
    ],
  ].map(([category, title, body], i) => ({ id: id(), category, title, body, star: i === 0 }))
