const player = document.querySelector('#film'),
  button = document.querySelector('#play'),
  msg = document.querySelector('#video-error')
const chapters = [...document.querySelectorAll('[data-start]')]
player.controls = false
button.hidden = false
function select() {
  let current = chapters.filter((b) => player.currentTime >= Number(b.dataset.start)).at(-1)
  for (const b of chapters) b.setAttribute('aria-current', String(b === current))
}
async function play(start) {
  msg.hidden = true
  player.controls = true
  button.hidden = true
  if (typeof start === 'number') player.currentTime = start
  try {
    await player.play()
  } catch (e) {
    if (e.name !== 'AbortError') player.controls = true
  }
}
button.onclick = () => play(0)
player.onclick = () => {
  if (!player.controls) play(0)
}
player.onended = () => {
  player.controls = false
  player.currentTime = 0
  button.hidden = false
  player.load()
  select()
}
player.ontimeupdate = select
player.addEventListener('error', () => {
  msg.hidden = false
  button.hidden = true
})
for (const b of chapters)
  b.onclick = () => {
    play(Number(b.dataset.start))
    if (player.getBoundingClientRect().top < 0)
      player.scrollIntoView({
        block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
  }
select()
