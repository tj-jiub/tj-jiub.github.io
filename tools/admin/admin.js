// 내 컴퓨터에서 열었을 때만 붙는 관리 화면. 공개 페이지에는 올라가지 않는다.
let links, render, el, editing, timer
const busy = new Set()
const $ = (selector, root = document) => root.querySelector(selector)

async function call(path, method = 'GET', data) {
  const raw = data instanceof Blob
  let response
  try { response = await fetch(`/api/${path}`, { method, body: raw ? data : data && JSON.stringify(data) }) }
  catch { throw new Error('관리 프로그램이 꺼져 있어요. start.cmd를 다시 켜 주세요.') }
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error ?? '문제가 생겼어요. 다시 해 주세요.')
  return result
}

const draw = () => { render(links, { decorate, instant: true }); status() }
const update = (link) => { links = links.map((old) => (old.id === link.id ? link : old)); draw() }

async function status() {
  const { ready, pending } = await call('status').catch(() => ({}))
  $('#publish').disabled = !ready || !pending || busy.size > 0
  $('#publish').textContent = !ready ? 'GitHub 연결 안 됨' : pending ? '바뀐 내용 공개하기' : '모두 공개됨'
}

function say(message, undo) {
  const toast = $('#toast')
  clearTimeout(timer)
  $('span', toast).textContent = message
  $('button', toast).hidden = !undo
  $('button', toast).onclick = () => { toast.hidden = true; undo() }
  toast.hidden = false
  timer = setTimeout(() => { toast.hidden = true }, undo ? 8000 : 5000)
}
const safely = (task) => task().catch((error) => say(error.message))

function decorate(card, link, index, count) {
  const tool = (text, label, action, disabled = false) => {
    const button = el('button', { type: 'button', textContent: text, disabled, onclick: () => safely(action) })
    button.setAttribute('aria-label', `${link.title} ${label}`)
    return button
  }
  card.dataset.id = link.id
  card.append(el('div', { className: 'admin tools' },
    tool('앞으로', '앞으로 옮기기', () => move(link, -1), index === 0),
    tool('뒤로', '뒤로 옮기기', () => move(link, 1), index === count - 1),
    tool('고치기', '고치기', async () => openEdit(link)),
    tool('삭제', '삭제', () => remove(link))))
  if (busy.has(link.id)) card.querySelector('.media').append(el('em', { className: 'shooting', textContent: '플레이 화면 찍는 중' }))
}

async function move(link, by) {
  links = await call(`links/${link.id}`, 'PATCH', { move: by })
  draw()
  const [back, forward] = document.querySelectorAll(`[data-id="${link.id}"] .tools button`)
  ;(by < 0 ? (back.disabled ? forward : back) : forward.disabled ? back : forward).focus()
}

async function remove(link) {
  await call(`links/${link.id}`, 'DELETE')
  links = links.filter((other) => other.id !== link.id)
  draw()
  say('지웠어요.', () => safely(async () => { links = await call(`links/${link.id}/restore`, 'POST'); draw() }))
}

async function shoot(link) {
  busy.add(link.id); draw()
  try { const done = await call(`links/${link.id}/record`, 'POST'); busy.delete(link.id); update(done) }
  catch (error) { busy.delete(link.id); draw(); say(error.message) }
}

function onSubmit(form, action) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const button = $('.primary', form), error = $('.error', form), label = button.textContent
    error.textContent = ''; button.disabled = true; button.textContent = '잠시만요'
    try { await action() } catch (problem) { error.textContent = problem.message }
    button.disabled = false; button.textContent = label
  })
}

function openEdit(link) {
  editing = link
  $('#title').value = link.title
  $('#description').value = link.description
  $('#file').value = ''
  $('.error', $('#edit')).textContent = ''
  $('#edit').showModal()
}
const saveText = () => call(`links/${editing.id}`, 'PATCH', { title: $('#title').value, description: $('#description').value })

export function start(page) {
  ({ links, render, el } = page)
  document.head.append(el('link', { rel: 'stylesheet', href: '/admin/admin.css' }))
  const panel = el('form', { id: 'add', className: 'admin' })
  panel.innerHTML = `
    <label for="url">새 링크</label>
    <input id="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="주소를 붙여넣으세요" required>
    <button class="primary">추가</button>
    <button type="button" id="publish" disabled>모두 공개됨</button>
    <p class="error" role="alert"></p>`
  const dialog = el('dialog', { id: 'edit' })
  dialog.setAttribute('aria-labelledby', 'edit-title')
  dialog.innerHTML = `<form method="dialog">
    <h2 id="edit-title">고치기</h2>
    <label for="title">제목</label><input id="title" maxlength="80" required>
    <label for="description">설명</label><textarea id="description" maxlength="160" rows="3"></textarea>
    <label for="file">그림이나 플레이 영상 넣기</label><input id="file" type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime">
    <button type="button" id="again">플레이 화면 다시 찍기</button>
    <p class="error" role="alert"></p>
    <div class="actions"><button type="button" id="close">닫기</button><button class="primary">저장</button></div>
  </form>`
  const toast = el('div', { id: 'toast', className: 'admin', hidden: true }, el('span'), el('button', { type: 'button', textContent: '되돌리기' }))
  toast.setAttribute('role', 'status')
  $('#works').prepend(panel)
  document.body.append(dialog, toast)

  onSubmit(panel, async () => {
    const link = await call('links', 'POST', { url: $('#url').value })
    links = [link, ...links]
    $('#url').value = ''
    shoot(link)
  })
  $('#url').oninput = () => { $('.error', panel).textContent = '' }
  onSubmit($('form', dialog), async () => {
    let link = await saveText()
    const file = $('#file').files[0]
    if (file) link = await call(`links/${editing.id}/media`, 'PUT', file)
    update(link)
    dialog.close()
  })
  $('#again').onclick = async () => {
    try { const link = await saveText(); update(link); dialog.close(); shoot(link) }
    catch (error) { $('.error', dialog).textContent = error.message }
  }
  $('#close').onclick = () => dialog.close()
  $('#publish').onclick = () => safely(async () => {
    $('#publish').disabled = true; $('#publish').textContent = '올리는 중'
    try { await call('publish', 'POST'); say('올렸어요. 1분쯤 뒤 공개 페이지에 보여요.') } finally { await status() }
  })
  draw()
}
