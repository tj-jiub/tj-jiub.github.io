import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { charsetOf, mediaType, normalizeUrl, readMeta } from '../tools/lib.js'
import { layout } from '../site/layout.js'

test('주소를 다듬고 위험한 주소는 거절한다', () => {
  assert.equal(normalizeUrl(' example.com/a '), 'https://example.com/a')
  assert.equal(normalizeUrl('example.com:8080/a'), 'https://example.com:8080/a')
  for (const bad of ['', null, 'javascript:alert(1)', 'data:text/html,x', 'file:///c:/', 'https://u:p@a.com', 'http://localhost:3000',
    'http://127.0.0.1', 'http://2130706433', 'http://0x7f.1', 'http://10.0.0.1', 'http://192.168.0.1', 'http://169.254.169.254/', 'http://[::1]/',
    'http://a.local', '아무 말']) assert.equal(normalizeUrl(bad), null, String(bad))
})

test('제목, 설명, 그림을 읽는다', () => {
  assert.deepEqual(readMeta(`<!-- <meta property="og:title" content="가짜"> --><title>탭</title><meta content='A &amp; B &#44032;' property='og:title'>
    <meta name=description content="큰 > 설명"><meta property="og:image" content="/og.jpg?a=1&amp;b=2">`, 'https://a.com/x/'),
  { title: 'A & B 가', description: '큰 > 설명', image: 'https://a.com/og.jpg?a=1&b=2' })
  assert.deepEqual(readMeta('', 'https://www.a.com/'), { title: 'a.com', description: '', image: null })
  assert.equal(readMeta('<meta property="og:image" content="http://127.0.0.1/a.png">', 'https://a.com').image, null)
})

test('글자 형식을 찾는다', () => {
  const bytes = (text) => new TextEncoder().encode(text)
  assert.equal(charsetOf('text/html; charset=EUC-KR', bytes('')), 'EUC-KR')
  assert.equal(charsetOf('text/html', bytes('<meta charset="euc-kr">')), 'euc-kr')
  assert.equal(charsetOf(null, bytes('<p>')), 'utf-8')
})

test('그림과 영상은 첫 바이트로 구분하고 SVG는 거절한다', () => {
  assert.equal(mediaType(Buffer.from([0xff, 0xd8, 0xff, 0])), 'image')
  assert.equal(mediaType(Buffer.from('\0\0\0 ftypisom', 'latin1')), 'video')
  assert.equal(mediaType(Buffer.from('\0\0\0 ftypavif', 'latin1')), 'image')
  assert.equal(mediaType(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])), 'video')
  assert.equal(mediaType(Buffer.from('<svg xmlns=')), null)
  assert.equal(mediaType(Buffer.alloc(0)), null)
})

test('몇 개든 모든 줄이 12칸을 꽉 채운다', () => {
  for (let n = 0; n <= 30; n++) {
    const cells = layout(n)
    assert.equal(cells.length, n)
    let row = 0
    for (const [span, order] of cells) {
      if (order === 0) assert.equal(row % 12, 0, `${n}개`)
      row += span
    }
    assert.equal(row % 12, 0, `${n}개`)
  }
})

test('공개할 목록이 온전하다', () => {
  const links = JSON.parse(readFileSync(new URL('../site/links.json', import.meta.url), 'utf8'))
  assert.equal(new Set(links.map((link) => link.url)).size, links.length)
  for (const link of links) {
    assert.equal(normalizeUrl(link.url), link.url)
    assert.ok(link.title && /^[0-9a-f]{8}$/.test(link.id))
    if (link.image) readFileSync(new URL(`../site/media/${link.id}.jpg`, import.meta.url))
    if (link.video) readFileSync(new URL(`../site/media/${link.id}.mp4`, import.meta.url))
  }
})
