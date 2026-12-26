import { layout } from './layout.js'

const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const fine = matchMedia('(pointer: fine)').matches
const local = ['localhost', '127.0.0.1'].includes(location.hostname)
document.documentElement.classList.add('js')

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

// ── 글자: 단어마다 가림막을 씌운다
function split(node, from = 0) {
  const words = node.textContent.trim().split(/\s+/)
  node.replaceChildren(...words.flatMap((word, i) => {
    const inner = el('i', { textContent: word })
    inner.style.setProperty('--i', from + i)
    return [i ? ' ' : '', el('span', { className: 'w' }, inner)]
  }))
  return from + words.length
}
$$('[data-split]').reduce((n, node) => split(node, node.closest('h1, .hero p') ? n : 0), 0)

// ── 스크롤: 부드럽게 흐르고, 첫 화면이 그 뒤를 살짝 늦게 따라온다
const lenis = !calm && fine && window.Lenis ? new Lenis({ anchors: true, lerp: 0.11 }) : null
const hero = $('.hero'), nav = $('.nav')
let shown = 0, before = performance.now()
function frame(now) {
  const dt = Math.min(0.05, (now - before) / 1000)
  before = now
  lenis?.raf(now)
  const target = Math.min(1, scrollY / (innerHeight * 0.55))
  shown = calm || Math.abs(target - shown) < 0.0005 ? target : shown + (target - shown) * (1 - Math.exp(-dt * 7))
  hero.style.setProperty('--p', shown.toFixed(4))
  nav.classList.toggle('small', scrollY > 60)
  moveCursor(dt)
  recheck()
  requestAnimationFrame(frame)
}

// 들어오면 나타나고, 위로 되돌아가면 다시 숨는다
const watch = (options) => new IntersectionObserver((entries) => {
  for (const { target, isIntersecting, boundingClientRect } of entries) {
    if (isIntersecting) target.classList.add('in')
    else if (boundingClientRect.top > innerHeight * 0.5) target.classList.remove('in')
  }
}, options)
const reveal = watch({ rootMargin: '0px 0px -8% 0px' })

// ── 커서
const cursor = $('.cursor')
let recheck = () => {}
const at = { x: -100, y: -100, tx: -100, ty: -100 }
function moveCursor(dt) {
  if (!fine) return
  const k = calm ? 1 : 1 - Math.exp(-dt * 28)
  at.x += (at.tx - at.x) * k; at.y += (at.ty - at.y) * k
  cursor.style.transform = `translate3d(${at.x}px, ${at.y}px, 0) translate(-50%, -50%)`
}
if (fine) {
  let near = null, seen = scrollY
  // 커서 아래에 있는 링크 하나가 커서 모양과 재생할 카드를 함께 정한다
  const shape = (target) => {
    if (target === near) return
    const label = target?.closest('.card > a'), last = near?.closest('.card')
    near = target
    if (last && last !== label?.parentElement) stop(last)
    if (label) play(label.parentElement)
    cursor.classList.toggle('big', Boolean(target) && !label)
    cursor.classList.toggle('label', Boolean(label))
    if (label) $('span', cursor).textContent = '해 보기 ↗'
    cursor.style.width = label ? `${$('span', cursor).scrollWidth}px` : ''
  }
  // 커서는 가만히 있고 화면만 움직일 때도 다시 본다
  recheck = () => {
    if (at.tx < 0 || (Math.abs(scrollY - seen) < 1 && near?.isConnected !== false)) return
    seen = scrollY
    shape(document.elementFromPoint(at.tx, at.ty)?.closest('a') ?? null)
  }
  addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return
    if (at.tx < 0) { at.x = event.clientX; at.y = event.clientY; document.documentElement.classList.add('cursor-on') }
    at.tx = event.clientX; at.ty = event.clientY
    cursor.style.opacity = event.target.closest?.('.admin, dialog') ? 0 : 1
    shape(event.target.closest?.('a') ?? null)
  }, { passive: true })
  document.documentElement.addEventListener('pointerleave', () => { cursor.style.opacity = 0; at.tx = -1; shape(null) })
}

// ── 카드
const file = (link, ext) => `media/${link.id}.${ext}?v=${link.v}`

function play(card) {
  const link = card.link
  if (!link.video || card.wanted) return
  let video = $('video', card)
  if (!video) {
    video = el('video', { src: file(link, 'mp4'), muted: true, loop: true, playsInline: true, preload: 'auto' })
    video.setAttribute('muted', '')
    video.addEventListener('playing', () => { if (card.wanted) card.classList.add('live') })
    $('.media', card).append(video)
  }
  card.wanted = true
  video.currentTime = 0
  video.play().catch(() => {}) // 절전 모드에서는 그림만 보여 준다
}
function stop(card) {
  card.wanted = false
  card.classList.remove('live')
  const video = $('video', card)
  if (video) setTimeout(() => { if (!card.wanted) video.pause() }, 350)
}

function makeCard(link, [span, order, tall], index) {
  const media = el('div', { className: 'media' })
  if (link.image) media.append(el('img', { src: file(link, 'jpg'), alt: '', loading: index < 3 ? 'eager' : 'lazy', decoding: 'async' }))
  else media.append(el('b', { textContent: new URL(link.url).hostname.replace(/^www\./, '') }))
  const anchor = el('a', { href: link.url, target: '_blank', rel: 'noopener' }, media, el('h2', { textContent: link.title }))
  if (link.description) anchor.append(el('p', { textContent: link.description }))
  const card = el('article', { className: 'card', link }, anchor)
  card.style.setProperty('--span', span); card.style.setProperty('--order', order); card.style.setProperty('--tall', tall)
  anchor.addEventListener('focus', () => { if (anchor.matches(':focus-visible')) play(card) })
  anchor.addEventListener('blur', () => stop(card))
  return card
}

// 손가락으로 볼 때는 화면 가운데 온 카드가 움직인다
let middle = null
const center = fine ? null : new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting && middle !== target) { if (middle) stop(middle); middle = target; if (!calm) play(target) }
    else if (!isIntersecting && middle === target) { stop(target); middle = null }
  }
}, { rootMargin: '-49% 0px -49% 0px' })

let decorate = null // 내 컴퓨터에서만 붙는 관리 단추
function render(links, options = {}) {
  if (options.decorate) decorate = options.decorate
  const sizes = layout(links.length)
  const cards = links.map((link, i) => makeCard(link, sizes[i], i))
  middle = null
  $('.rows').replaceChildren(...cards)
  $('.empty').hidden = links.length > 0
  $('.empty').textContent = '아직 올린 것이 없어요.'
  for (const [i, card] of cards.entries()) {
    decorate?.(card, card.link, i, links.length)
    if (options.instant) { card.style.transition = 'none'; card.classList.add('in'); requestAnimationFrame(() => requestAnimationFrame(() => { card.style.transition = '' })) }
    reveal.observe(card)
    center?.observe(card)
  }
}

// ── 제목 속 창: 점 → 창 → 플레이 화면이 차례로
function openWindow(links) {
  const box = $('.window'), clips = links.filter((link) => link.video)
  setTimeout(() => box.classList.add('dot'), 420)
  setTimeout(() => box.classList.add('open'), 980)
  if (!clips.length) return
  if (calm) { box.append(el('img', { src: file(clips[0], 'jpg'), alt: '', className: 'on' })); return }
  let index = 0, current = null, visible = true, timer
  const make = (link) => {
    const video = el('video', { src: file(link, 'mp4'), poster: file(link, 'jpg'), muted: true, loop: true, playsInline: true, preload: 'auto' })
    video.setAttribute('muted', '')
    box.append(video)
    return video
  }
  let next = make(clips[0])
  const step = () => {
    clearTimeout(timer)
    if (visible && !document.hidden && (next.readyState >= 2 || !current)) {
      const old = current
      current = next
      void current.offsetWidth
      current.classList.add('on')
      current.play().catch(() => {})
      old?.remove()
      index = (index + 1) % clips.length
      if (clips.length > 1) next = make(clips[index])
    }
    if (clips.length > 1) timer = setTimeout(step, 2600)
  }
  setTimeout(step, 900)
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (current) visible ? current.play().catch(() => {}) : current.pause() }).observe(box)
}

requestAnimationFrame(frame)
document.fonts.ready.then(() => requestAnimationFrame(() => hero.classList.add('in')))

try {
  const response = await fetch('links.json', { cache: local ? 'no-store' : 'default' })
  if (!response.ok) throw new Error(response.status)
  const links = await response.json()
  render(links)
  openWindow(links)
  if (local) (await import('/admin/admin.js')).start({ links, render, el })
} catch (error) {
  console.error(error)
  $('.empty').hidden = false
  $('.empty').textContent = '목록을 불러오지 못했어요. 새로고침해 주세요.'
}

// 바닥이 드러나기 시작하면 글자가 올라온다 (바닥은 늘 화면 아래 붙어 있어 본문 끝으로 판단한다)
const main = $('main'), footer = $('footer')
addEventListener('scroll', () => footer.classList.toggle('in', main.getBoundingClientRect().bottom < innerHeight * 0.72), { passive: true })
footer.addEventListener('focusin', () => (lenis ? lenis.scrollTo('bottom') : scrollTo(0, document.body.scrollHeight)))
