// 사이트를 열어 실제로 움직이는 화면을 찍는다. 크롬과 ffmpeg가 필요하다.
//   node tools/record.mjs <주소> <저장할 이름>   → 이름.mp4, 이름.jpg
import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { sceneFor } from './scenes.mjs'

// 사이트는 창을 좁게 띄워야 카드 안에서도 글씨가 읽힌다. 게임은 크게 찍는다.
const SITE = { width: 960, height: 600 }, GAME = { width: 1280, height: 800 }

export const ffmpeg = (...args) => new Promise((done, fail) => {
  const run = spawn('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] })
  let error = ''
  run.stderr.on('data', (chunk) => { error += chunk })
  run.on('error', fail)
  run.on('close', (code) => (code ? fail(new Error(error.slice(-400) || `ffmpeg ${code}`)) : done()))
})

const FILL = 'scale=1280:800:force_original_aspect_ratio=increase:flags=lanczos,crop=1280:800,setsar=1'
export const toVideo = (input, out, before = [], fill = FILL) =>
  ffmpeg(...before, '-i', input, '-an', '-t', '14', '-vf', `${fill},fps=30`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-maxrate', '2200k', '-bufsize', '4400k', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out)
export const toPoster = (input, out, at = 0) =>
  ffmpeg('-ss', String(at), '-i', input, '-frames:v', '1', '-vf', FILL, '-q:v', '4', out)

export async function record(url, base) {
  const scene = sceneFor(url), game = scene.game ?? false
  const dir = await mkdtemp(join(tmpdir(), 'links-'))
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio'] })
  try {
    const page = await browser.newPage({ viewport: game ? GAME : SITE, deviceScaleFactor: game ? 1 : 4 / 3, colorScheme: 'dark', locale: 'ko-KR' })
    await scene.before?.(page)
    await page.goto(scene.url?.(url) ?? url, { waitUntil: 'load', timeout: 25_000 }).catch((error) => { if (error.name !== 'TimeoutError') throw error })
    await page.waitForTimeout(1200)
    await scene.ready?.(page)
    const frames = []
    if (scene.frames) {
      // 게임이 한 장씩 넘기게 해 주면 그대로 30프레임으로 받는다
      let n = 0
      await scene.frames(page, async () => {
        const file = join(dir, `${String(n++).padStart(5, '0')}.jpg`)
        await page.screenshot({ path: file, type: 'jpeg', quality: 90 })
      })
      await toVideo(join(dir, '%05d.jpg'), `${base}.mp4`, ['-framerate', '30'])
    } else {
      await page.screenshot({ path: `${base}.jpg`, type: 'jpeg', quality: 84 })
      const cdp = await page.context().newCDPSession(page)
      const writes = []
      cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
        const file = join(dir, `${frames.length}.jpg`)
        frames.push({ file, at: metadata.timestamp })
        writes.push(writeFile(file, Buffer.from(data, 'base64')))
        cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
      })
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92 })
      const start = Date.now()
      await scene.play(page)
      await page.waitForTimeout(400)
      const end = Date.now()
      await cdp.send('Page.stopScreencast')
      await Promise.all(writes)
      if (!frames.length) throw new Error('찍힌 화면이 없다')
      const last = frames[0].at + (end - start) / 1000
      const lines = frames.map((f, i) => `file '${f.file.replaceAll('\\', '/')}'\nduration ${Math.max(0.001, (frames[i + 1]?.at ?? last) - f.at).toFixed(4)}`)
      await writeFile(join(dir, 'list.txt'), `${lines.join('\n')}\nfile '${frames.at(-1).file.replaceAll('\\', '/')}'\n`)
      await toVideo(join(dir, 'list.txt'), `${base}.mp4`, ['-f', 'concat', '-safe', '0'], 'setsar=1')
    }
    if (scene.frames) await toPoster(`${base}.mp4`, `${base}.jpg`, scene.poster ?? 0)
  } finally {
    await browser.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await record(process.argv[2], process.argv[3])
