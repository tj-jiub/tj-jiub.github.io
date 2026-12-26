// 사이트마다 무엇을 눌러 보일지. 여기 없는 사이트는 천천히 훑어 내린다.
const glide = (page, to, ms) => page.evaluate(([to, ms]) => new Promise((done) => {
  const box = document.scrollingElement, from = box.scrollTop, goal = Math.min(to, box.scrollHeight - innerHeight), t0 = performance.now()
  document.documentElement.style.scrollBehavior = 'auto'
  const step = (now) => {
    const t = Math.min(1, (now - t0) / ms), e = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2
    box.scrollTop = from + (goal - from) * e
    t < 1 ? requestAnimationFrame(step) : done()
  }
  requestAnimationFrame(step)
}), [to, ms])

const glideTo = async (page, target, ms = 1100) => {
  const y = await target.evaluate((node) => node.getBoundingClientRect().top + document.scrollingElement.scrollTop - innerHeight * 0.3)
  await glide(page, y, ms)
}

const browse = {
  async play(page) {
    await page.waitForTimeout(700)
    const height = await page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight)
    if (height > 80) {
      await glide(page, Math.min(height, 900), 2400); await page.waitForTimeout(500)
      if (height > 900) { await glide(page, Math.min(height, 1900), 2400); await page.waitForTimeout(500) }
      await glide(page, 0, 1600)
    } else { // 한 화면짜리는 커서를 따라 움직이는 것이 있을 수 있다
      for (let i = 0; i <= 60; i++) { await page.mouse.move(640 + Math.sin(i / 9) * 380, 400 + Math.cos(i / 13) * 200); await page.waitForTimeout(90) }
    }
  },
}

const tap = async (page, target, wait = 700) => { await target.click({ timeout: 4000 }); await page.waitForTimeout(wait) }

// 참을 인 택배: 게임이 가진 검사용 손잡이(__g)로 한 프레임씩 넘기며 찍는다. 큰길 → 계단 앞 싸움.
const delivery = {
  game: true,
  url: (url) => `${url}?quick`,
  poster: 2,
  before: (page) => page.addInitScript(() => { localStorage.pd3 = JSON.stringify({ day: 2, own: { motor: 1 }, taste: 1 }) }),
  async frames(page, shot) {
    await page.waitForFunction('window.__g?.ready', null, { timeout: 55_000, polling: 200 })
    await page.click('#go')
    await page.waitForTimeout(400)
    const roll = async (seconds, each = '') => {
      for (let i = 0; i < seconds * 30; i++) {
        await page.evaluate(([i, each]) => { const g = window.__g; new Function('g', 'i', each)(g, i); g.tick(1 / 30); g.draw() }, [i, each])
        await shot()
      }
    }
    await page.evaluate(() => {
      const g = window.__g, P = g.P
      g.free = true; g.manual = 1
      for (let i = 0; i < 120; i++) g.tick(0.05) // 첫 안내가 사라질 때까지
      const r = g.rides.find((r) => r.kind === 'motor')
      for (const o of g.rides) if (o !== r) o.pos.set(-20, 0, -90)
      r.pos.set(60.35, 0, -138); r.yaw = r.steer = 0; r.v = 7
      g.ride = r; P.pos.copy(r.pos); P.yaw = 0; P.pitch = -0.04; g.rv.wait = 0; g.stick.y = 0.6
      for (let i = 0; i < 20; i++) g.tick(0.05)
    })
    await roll(5)
    await page.evaluate(() => {
      const g = window.__g, P = g.P
      g.ride = null; g.stick.x = g.stick.y = 0; P.hp = 100; g.HD.block = 0
      const home = g.w.homes.find((h) => h.name === '장미맨션 401호'), m = home.npc
      P.v.set(0, 0, 0); P.pos.copy(home.out).lerp(home.at, -0.75); P.pos.y = P.eyeY = home.y
      const look = (p) => { const d = p.clone().sub(g.cam.position); P.yaw = Math.atan2(d.x, d.z); P.pitch = Math.asin(d.y / d.length()) }
      window.__look = () => look(m.head)
      g.tick(0.05); m.ring()
      for (let i = 0; i < 160 && !['door', 'talk'].includes(m.st); i++) g.tick(0.05)
      const back = P.pos.clone().sub(m.pos).setY(0).normalize()
      P.pos.copy(m.pos).addScaledVector(back, 1.15); P.pos.y = P.eyeY = home.y; g.tick(0.02)
      window.__look(); m.cd = 9; m.guts = false
    })
    await roll(4, "if (i < 95) window.__look(); if (i > 24 && i % 13 === 0) g.attack('punch')")
  },
}

// 맞짱타자: 무한 도전에 들어가 화면에 보이는 글자를 실제로 친다
const KEYS = Object.fromEntries([...'ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔㅁㄴㅇㄹㅎㅗㅓㅏㅣㅋㅌㅊㅍㅠㅜㅡ'].map((c, i) => [c, `Key${'QWERTYUIOPASDFGHJKLZXCVBNM'[i]}`]))
Object.assign(KEYS, { ㅃ: 'Shift+KeyQ', ㅉ: 'Shift+KeyW', ㄸ: 'Shift+KeyE', ㄲ: 'Shift+KeyR', ㅆ: 'Shift+KeyT', ㅒ: 'Shift+KeyO', ㅖ: 'Shift+KeyP', ' ': 'Space' })
const typing = async (page, seconds, gap) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
    const now = await page.evaluate(() => ({ want: document.querySelector('#kb')?.dataset.want?.[0] ?? '', talk: !document.querySelector('#talk').hidden, teach: Boolean(document.querySelector('.teach')) }))
    if (now.talk || now.teach) { await page.keyboard.press('Enter'); await page.waitForTimeout(80); continue }
    const key = KEYS[now.want] ?? (/^[!-~]$/.test(now.want) ? now.want : null)
    if (key) await page.keyboard.press(key)
    await page.waitForTimeout(gap)
  }
}
const typeFight = {
  game: true,
  before: (page) => page.addInitScript(() => { localStorage.setItem('matjjang-taja', JSON.stringify({ seen3: true, speed: 9 })) }),
  async ready(page) {
    const menu = (text) => page.locator('#btns button', { hasText: text }).first()
    await menu('시작').click({ timeout: 40_000 })
    await page.locator('#themes button', { hasText: '복싱' }).click()
    await menu('무한 도전').click()
    await typing(page, 5, 60)
  },
  play: (page) => typing(page, 12, 55),
}

const SCENES = {
  'tj-jiub.github.io/matjjang-taja/': typeFight,
  'tj-jiub.github.io/patience-delivery/': delivery,
  'akkida-web.vercel.app': {
    async play(page) {
      await page.waitForTimeout(700)
      const sample = page.getByRole('button', { name: '예시 음원 쓰기' })
      await glideTo(page, sample); await page.waitForTimeout(300)
      await tap(page, sample, 1200)
      const run = page.getByRole('button', { name: '맞추고 분석하기' })
      await glideTo(page, run, 800); if (await run.isEnabled()) await tap(page, run, 2200)
      await page.waitForTimeout(600)
      await glide(page, (await page.evaluate(() => document.scrollingElement.scrollTop)) + 620, 1800); await page.waitForTimeout(900)
    },
  },
  'dobok-care.vercel.app': {
    // 옆 목록은 빼고 휴대폰만 가운데에
    ready: (page) => page.addStyleTag({ content: '.side{position:absolute!important;opacity:0!important}.stage{justify-content:center!important;display:flex!important;padding:0!important}.phone{zoom:.66;margin:24px auto!important}' }),
    async play(page) {
      await page.waitForTimeout(600)
      for (const name of ['1 시작', '2 도장 연결', '3 주 몇 회', '4 운동 요일', '6 홈', '7 도복 맡기기', '8 진행 상황', '9 반납', '12 도장 현황', '13 오늘']) {
        await page.locator('button').filter({ hasText: new RegExp(`^\\s*${name.replace(' ', '\\s*')}`) }).first().evaluate((node) => node.click()).catch(() => {})
        await page.waitForTimeout(850)
      }
    },
  },
  'keyboard-sound-simulator-git-main-tj-jiubs-projects.vercel.app': {
    async play(page) {
      await page.waitForTimeout(900)
      await glide(page, 870, 1800); await page.waitForTimeout(700)
      await tap(page, page.locator('button', { hasText: '리스트형' }), 1100)
      const chip = (name) => page.locator('#demo button', { hasText: name })
      const first = chip('도각도각')
      await glideTo(page, first, 1300); await page.waitForTimeout(200)
      for (const name of ['도각도각', '찰칵찰칵', '타닥타닥', '철컹']) await tap(page, chip(name), 900)
      await glide(page, 0, 1600)
    },
  },
}

export const sceneFor = (url) => {
  const { hostname, pathname } = new URL(url)
  return SCENES[hostname + pathname] ?? SCENES[hostname] ?? browse
}
