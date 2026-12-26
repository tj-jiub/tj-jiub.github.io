// 내 컴퓨터에서만 도는 관리 서버. 링크를 고치면 site/ 파일이 바뀌고, "공개하기"가 GitHub로 올린다.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { charsetOf, mediaType, normalizeUrl, readMeta } from './lib.js'
import { record, toPoster, toVideo } from './record.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const SITE = process.env.LINKS_SITE ? resolve(process.env.LINKS_SITE) : join(ROOT, 'site') // 검사할 때는 복사본을 쓴다
const ADMIN = join(ROOT, 'tools', 'admin')
const TRASH = join(ROOT, '.trash')
const PORT = Number(process.env.PORT ?? 4310)
const HOSTS = [`localhost:${PORT}`, `127.0.0.1:${PORT}`]
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.mp4': 'video/mp4' }
const run = promisify(execFile)
const git = async (...args) => (await run('git', ['-C', ROOT, ...args], { windowsHide: true, timeout: 90_000 })).stdout.trim()

class Fail extends Error { constructor(status, message) { super(message); this.status = status } }

const media = (id, ext) => join(SITE, 'media', `${id}.${ext}`)
const load = async () => JSON.parse(await readFile(join(SITE, 'links.json'), 'utf8').catch(() => '[]'))
let queue = Promise.resolve() // 고치는 일은 한 줄로 세운다
const change = (edit) => {
  const job = queue.then(async () => {
    const links = await load()
    const result = await edit(links)
    const temp = join(SITE, 'links.json.tmp')
    await writeFile(temp, `${JSON.stringify(links, null, 2)}\n`)
    await rename(temp, join(SITE, 'links.json'))
    return result
  })
  queue = job.catch(() => {})
  return job
}
const pick = (links, id) => links.find((link) => link.id === id) ?? (() => { throw new Fail(404, '이미 지워진 링크예요.') })()
const mark = (id, values) => change((links) => Object.assign(pick(links, id), values, { v: Date.now() }))

async function readBody(stream, max, cut = false) {
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    chunks.push(chunk)
    if (size > max) { if (cut) break; throw new Fail(413, '파일이 너무 커요. (100MB까지)') }
  }
  return Buffer.concat(chunks)
}

// 넘어가는 주소마다 다시 검사해서 내부 주소로 새지 않게 한다
async function fetchPublic(url, accept) {
  const signal = AbortSignal.timeout(8000)
  for (let hop = 0; hop < 6 && url; hop++) {
    const response = await fetch(url, { redirect: 'manual', signal, headers: { accept, 'accept-language': 'ko,en;q=0.8', 'user-agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)' } })
    const to = response.status >= 300 && response.status < 400 && response.headers.get('location')
    if (!to) return response.ok ? { response, url } : null
    url = normalizeUrl(new URL(to, url).href)
  }
  return null
}

async function fetchMeta(url) {
  try {
    const got = await fetchPublic(url, 'text/html,*/*;q=0.5')
    const type = got?.response.headers.get('content-type') ?? ''
    if (/html/i.test(type)) {
      const bytes = await readBody(got.response.body, 600_000, true)
      let decoder
      try { decoder = new TextDecoder(charsetOf(type, bytes)) } catch { decoder = new TextDecoder() }
      return readMeta(decoder.decode(bytes), got.url)
    }
  } catch (error) { console.warn('제목 읽기 실패', url, error.message) }
  return readMeta('', url)
}

async function savePicture(id, bytes) {
  const temp = join(SITE, 'media', `${id}.part`)
  await writeFile(temp, bytes)
  try { await toPoster(temp, media(id, 'jpg')) } finally { await rm(temp, { force: true }) }
}

const recording = new Map()
async function shoot(id) {
  if (recording.has(id)) return recording.get(id)
  const link = pick(await load(), id)
  const base = join(SITE, 'media', `${id}.new`)
  const job = (async () => {
    try {
      await record(link.url, base)
      const keep = link.cover // 사이트가 준 그림이나 직접 넣은 그림이 있으면 그대로 둔다
      const now = pick(await load(), id) // 찍는 사이 지워졌을 수 있다
      await rename(`${base}.mp4`, media(id, 'mp4'))
      if (!keep || !now.image) await rename(`${base}.jpg`, media(id, 'jpg'))
      return await mark(id, { video: true, image: true })
    } catch (error) {
      if (error instanceof Fail) throw error
      console.warn('찍기 실패', link.url, error.message)
      throw new Fail(502, '화면을 찍지 못했어요. 고치기에서 영상이나 그림을 직접 넣을 수 있어요.')
    } finally {
      await Promise.all(['mp4', 'jpg'].map((ext) => rm(`${base}.${ext}`, { force: true })))
      recording.delete(id)
    }
  })()
  recording.set(id, job)
  return job
}

async function pending() {
  try {
    const changed = (await git('status', '--porcelain', '--', 'site')).length > 0
    const ahead = Number(await git('rev-list', '--count', '@{u}..HEAD').catch(() => '0'))
    return { ready: true, pending: changed || ahead > 0 }
  } catch { return { ready: false, pending: false } }
}

async function publish() {
  if (recording.size) throw new Fail(409, '화면을 찍는 중이에요. 끝나면 다시 눌러 주세요.')
  await queue
  try {
    if ((await git('rev-parse', '--abbrev-ref', 'HEAD')) !== 'main') throw new Fail(409, 'main이 아닌 곳에서는 공개하지 않아요.')
    if (await git('status', '--porcelain', '--', 'site')) {
      await git('add', '--', 'site')
      await git('commit', '-m', '링크 업데이트', '--', 'site')
    }
    await git('push', 'origin', 'main')
  } catch (error) {
    if (error instanceof Fail) throw error
    console.error(error.stderr || error)
    throw new Fail(502, '올리지 못했어요. 인터넷과 GitHub 로그인을 확인해 주세요.')
  }
  return pending()
}

async function api(request, path) {
  const [resource, id, action] = path
  const { method } = request
  const json = async () => { try { return JSON.parse(await readBody(request, 20_000)) ?? {} } catch { throw new Fail(400, '잘못된 요청이에요.') } }
  if (resource === 'status' && method === 'GET') return pending()
  if (method === 'GET') throw new Fail(404, '없는 주소예요.')
  if (!HOSTS.some((host) => request.headers.origin === `http://${host}`)) throw new Fail(403, '이 페이지에서만 바꿀 수 있어요.')
  if (resource === 'publish' && method === 'POST') return publish()
  if (resource !== 'links') throw new Fail(404, '없는 주소예요.')

  if (method === 'POST' && !id) {
    const url = normalizeUrl((await json()).url)
    if (!url) throw new Fail(400, '웹 주소를 확인해 주세요. 예: https://example.com')
    const same = (links) => { if (links.some((link) => link.url === url)) throw new Fail(409, '이미 있는 링크예요.') }
    same(await load())
    const meta = await fetchMeta(url)
    const link = { id: randomBytes(4).toString('hex'), url, title: meta.title, description: meta.description, image: false, video: false, cover: false, v: Date.now() }
    if (meta.image) {
      try {
        const got = await fetchPublic(meta.image, 'image/avif,image/webp,image/png,image/jpeg')
        const bytes = got && (await readBody(got.response.body, 15_000_000))
        if (bytes && mediaType(bytes) === 'image') { await savePicture(link.id, bytes); link.image = link.cover = true }
      } catch (error) { console.warn('그림 읽기 실패', meta.image, error.message) }
    }
    return change((links) => { same(links); links.unshift(link); return link })
  }
  if (!/^[0-9a-f]{8}$/.test(id ?? '')) throw new Fail(404, '없는 링크예요.')
  if (method === 'POST' && action === 'record') return shoot(id)
  if (method === 'PUT' && action === 'media') {
    pick(await load(), id)
    const bytes = await readBody(request, 100_000_000)
    const type = mediaType(bytes)
    if (!type) throw new Fail(400, '그림(JPG, PNG, WebP)이나 영상(MP4, WebM, MOV)만 넣을 수 있어요.')
    try {
      if (type === 'image') { await savePicture(id, bytes); return await mark(id, { image: true, cover: true }) }
      const raw = join(SITE, 'media', `${id}.part`), out = join(SITE, 'media', `${id}.new.mp4`)
      try {
        await writeFile(raw, bytes)
        await toVideo(raw, out)
        await rename(out, media(id, 'mp4'))
        if (!pick(await load(), id).image) await toPoster(media(id, 'mp4'), media(id, 'jpg'))
      } finally { await Promise.all([raw, out].map((file) => rm(file, { force: true }))) }
      return await mark(id, { image: true, video: true })
    } catch (error) {
      if (error instanceof Fail) throw error
      console.warn(error.message)
      throw new Fail(400, '열 수 없는 파일이에요.')
    }
  }
  if (method === 'PATCH' && !action) {
    const { title, description, move } = await json()
    return change((links) => {
      const link = pick(links, id), from = links.indexOf(link)
      if (move === -1 || move === 1) {
        const to = from + move
        if (links[to]) [links[from], links[to]] = [links[to], links[from]]
        return links
      }
      const name = String(title ?? link.title).trim().slice(0, 80)
      if (!name) throw new Fail(400, '제목을 써 주세요.')
      return Object.assign(link, { title: name, description: String(description ?? link.description).trim().slice(0, 160) })
    })
  }
  if (method === 'DELETE' && !action) {
    await mkdir(TRASH, { recursive: true })
    return change(async (links) => {
      const link = pick(links, id), index = links.indexOf(link)
      links.splice(index, 1)
      await writeFile(join(TRASH, `${id}.json`), JSON.stringify({ link, index }))
      for (const ext of ['jpg', 'mp4']) if (existsSync(media(id, ext))) await rename(media(id, ext), join(TRASH, `${id}.${ext}`))
      return {}
    })
  }
  if (method === 'POST' && action === 'restore') {
    const saved = await readFile(join(TRASH, `${id}.json`), 'utf8').then(JSON.parse, () => { throw new Fail(404, '되돌릴 링크가 없어요.') })
    return change(async (links) => {
      if (links.some((link) => link.url === saved.link.url)) throw new Fail(409, '이미 있는 링크예요.')
      for (const ext of ['jpg', 'mp4']) if (existsSync(join(TRASH, `${id}.${ext}`))) await rename(join(TRASH, `${id}.${ext}`), media(id, ext))
      links.splice(saved.index, 0, saved.link)
      await rm(join(TRASH, `${id}.json`), { force: true })
      return links
    })
  }
  throw new Fail(404, '없는 주소예요.')
}

async function files(request, response, pathname) {
  const admin = pathname.startsWith('/admin/')
  const base = admin ? ADMIN : SITE
  const name = admin ? pathname.slice(6) : pathname
  const path = resolve(base, `.${name.endsWith('/') ? `${name}index.html` : name}`)
  if (!path.startsWith(base + sep)) return response.writeHead(403).end()
  const data = await readFile(path).catch(() => null)
  if (!data) return response.writeHead(404).end()
  const headers = { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store', 'accept-ranges': 'bytes' }
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '')
  if (!range) return response.writeHead(200, { ...headers, 'content-length': data.length }).end(data)
  const start = Number(range[1]), end = Math.min(range[2] ? Number(range[2]) : Infinity, data.length - 1)
  if (start > end) return response.writeHead(416, { 'content-range': `bytes */${data.length}` }).end()
  response.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${data.length}`, 'content-length': end - start + 1 }).end(data.subarray(start, end + 1))
}

createServer(async (request, response) => {
  try {
    if (!HOSTS.includes(request.headers.host)) return response.writeHead(403).end()
    const pathname = decodeURIComponent(new URL(request.url, `http://${HOSTS[0]}`).pathname)
    if (!pathname.startsWith('/api/')) return await files(request, response, pathname)
    const result = await api(request, pathname.slice(5).split('/'))
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(result))
  } catch (error) {
    if (!(error instanceof Fail)) console.error(error)
    if (response.headersSent) return response.end()
    response.writeHead(error.status ?? 500, { 'content-type': 'application/json', connection: 'close' }).end(JSON.stringify({ error: error instanceof Fail ? error.message : '문제가 생겼어요. 다시 해 주세요.' }))
  }
}).listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}`))
