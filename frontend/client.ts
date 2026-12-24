import type { Atlas, Place, Viewer, Project } from '../core/schema'
let session = sessionStorage.getItem('local-session') || ''
export async function post<T = any>(op: string, body: any = {}, file?: File): Promise<T> {
  const r = await fetch('/api/' + op, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': file ? 'application/octet-stream' : 'application/json',
      ...(file ? { 'X-File-Name': encodeURIComponent(file.name) } : {}),
      Authorization: 'Bearer ' + session,
    },
    body: file || JSON.stringify(body),
  })
  if (!r.ok) throw Object.assign(Error((await r.json()).error), { status: r.status })
  return r.headers.get('content-type')?.includes('json') ? r.json() : (r.blob() as any)
}
export async function connect() {
  const code = window.location.hash.slice(1)
  if (code) {
    history.replaceState(null, '', '/')
    session = (await post('enter', { ticket: code })).auth
    sessionStorage.setItem('local-session', session)
  }
  if (!session) throw Error('请从本机启动入口打开工作台。')
  const viewer = await post<Viewer>('index')
  const remembered = sessionStorage.getItem('active-project')
  const target =
    viewer.projects.find((p) => p.id === remembered) ||
    (viewer.role === 'review' ? viewer.projects.find((p) => p.stage === 'pending') : undefined) ||
    viewer.projects[0]
  const [data, project] = await Promise.all([
    fetch('/geo/places.json').then((r) => r.json()) as Promise<Place[]>,
    post<Project>('read', { id: target.id }),
  ])
  const atlas: Atlas = Object.fromEntries(data.map((p) => [p.id, p]))
  return { atlas, viewer, project }
}
export async function saveFile(name: string, body: any) {
  const bytes = await post<Blob>('export', body)
  const url = URL.createObjectURL(bytes)
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: name.replace(/[\\/:*?"<>|]/g, '-'),
  })
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
