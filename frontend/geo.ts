// The desktop server supplies decoded JSON. Static hosts serve the same gzipped bytes as .bin.
declare const STATIC_DEMO: boolean
export async function loadGeo(name: string) {
  if (typeof STATIC_DEMO === 'undefined' || !STATIC_DEMO) return fetch('/geo/' + name + '.json')
  const response = await fetch('geo/' + name + '.json.bin')
  if (!response.ok || !response.body) throw Error('地图数据未载入')
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip')))
}
