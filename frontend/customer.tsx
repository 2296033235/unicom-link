import { createRoot } from 'react-dom/client'
import { Printer } from 'lucide-react'
import type { Customer } from '../core/customer'
import './customer.css'
const root = createRoot(document.getElementById('root')!)
const currency = (v: number) =>
  '¥' + (v / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
function Presentation({ quote: c }: { quote: Customer }) {
  return (
    <main>
      <header>
        <div>
          <img src="/icon.svg" alt="" />
          联通智链
        </div>
        <button onClick={() => print()}>
          <Printer />
          打印
        </button>
      </header>
      <section>
        <p>
          {c.demo ? '模拟报价　' : ''}网络服务报价单　V{c.revision}　{c.date}
        </p>
        <h1>{c.name}</h1>
        <div className="summary">
          <div>
            <p>合同含税金额</p>
            <b>{currency(c.total)}</b>
          </div>
          <div>
            <p>合同未税金额</p>
            <strong>{currency(c.untaxed)}</strong>
          </div>
          <div>
            <p>合同期限</p>
            <strong>{c.months} 个月</strong>
          </div>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {['服务', '线路', '规格', '数量 / 单位', '税率', '未税单价', '含税单价', '合同含税'].map(
                  (h) => (
                    <th key={h}>{h}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {c.items.map((r, i) => (
                <tr key={i}>
                  <td>{r.service}</td>
                  <td>{r.route}</td>
                  <td>{r.spec}</td>
                  <td>
                    {r.qty} / {r.unit}
                  </td>
                  <td>{r.tax / 100}%</td>
                  <td>{currency(r.net)}</td>
                  <td>{currency(r.gross)}</td>
                  <td>{currency(r.sum)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note">
          合计 {c.items.length} 项。单价四舍五入到分后按数量与周期汇总，临租和按项费用仅计一次。
          {c.demo && '所有金额均为虚构，仅供演示。'}
        </p>
      </section>
    </main>
  )
}
async function show() {
  const token = location.hash.slice(1)
  history.replaceState(null, '', '/customer.html')
  const r = await fetch('/api/customer', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
  if (!r.ok) throw Error('凭据已过期，请重新打开报价。')
  root.render(<Presentation quote={await r.json()} />)
}
show().catch(() => root.render(<main>展示凭证已失效，请由销售重新打开报价。</main>))
