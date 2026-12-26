// 화면·파일과 무관한 순수 함수. node --test로 검사한다.
export function normalizeUrl(input) {
  let text = String(input ?? '').trim()
  if (!text) return null
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text) || /^[^/:]+:\d/.test(text)) text = `https://${text}`
  let url
  try { url = new URL(text) } catch { return null }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null
  if (isPrivateHost(url.hostname)) return null
  return url.href
}

export function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  if (host.startsWith('[')) return true // IPv6 직접 주소는 쓸 일이 없다
  if (!host.includes('.') || /\.(local|localhost|internal|lan|home|arpa)$/.test(host)) return true
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false
  const [a, b] = host.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168)
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', mdash: '—', ndash: '–', hellip: '…' }
export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code) => {
    if (code[0] !== '#') return NAMED[code.toLowerCase()] ?? all
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1))
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
  })
}

const tidy = (text, max) => decodeEntities(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

export function charsetOf(contentType, bytes) {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 2048))
  return /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8'
}

export function readMeta(html, baseUrl) {
  const page = html.replace(/<!--[\s\S]*?-->/g, '')
  const meta = {}
  for (const [tag] of page.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const attr = (name) => {
      const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
      return m && (m[1] ?? m[2] ?? m[3])
    }
    const key = (attr('property') ?? attr('name'))?.toLowerCase()
    const content = attr('content')
    if (key && content && !(key in meta)) meta[key] = content
  }
  const host = new URL(baseUrl).hostname.replace(/^www\./, '')
  let image = null
  const src = tidy(meta['og:image:secure_url'] ?? meta['og:image'] ?? meta['twitter:image'], 2000)
  if (src) { try { image = normalizeUrl(new URL(src, baseUrl).href) } catch {} }
  return {
    title: tidy(meta['og:title'], 80) || tidy(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(page)?.[1], 80) || host,
    description: tidy(meta['og:description'] ?? meta.description, 160),
    image,
  }
}

// 파일 이름이나 보낸 쪽 말을 믿지 않고 첫 바이트로 판단한다 (SVG는 스크립트를 담을 수 있어 제외)
export function mediaType(bytes) {
  const ascii = String.fromCharCode(...bytes.slice(0, 12))
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image'
  if (ascii.startsWith('\x89PNG') || ascii.startsWith('GIF8')) return 'image'
  if (ascii.startsWith('RIFF') && ascii.slice(8) === 'WEBP') return 'image'
  if (/^ftyp(avif|heic|mif1)/.test(ascii.slice(4))) return 'image'
  if (ascii.slice(4, 8) === 'ftyp' || ascii.startsWith('\x1aE\xdf\xa3')) return 'video'
  return null
}
