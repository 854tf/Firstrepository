/* 简历工坊 · 前端逻辑（无框架、无构建） */

const ACCENTS = ['#2E7D6F', '#2F5FD0', '#8A5CF6', '#D9534F', '#0F766E', '#1F2937']
const KEYS_STORE = 'resume-workshop:keys'
const DRAFT_STORE = 'resume-workshop:draft'
const PAPER_WIDTH = 794

const state = {
  id: null,
  editKey: '',
  data: null,
  readonly: false,
  dirty: false,
  saveTimer: 0,
  rafId: 0,
  protected: false,
  accessKey: '',
  pdfReady: false,
  openMap: { basic: true, summary: true, exp: true, proj: false, edu: true, skills: true, share: false }
}

const $ = (sel) => document.querySelector(sel)

/* ---------------- 数据 ---------------- */

function blankData() {
  return {
    title: '未命名简历',
    theme: { template: 'classic', accent: ACCENTS[0], size: 14 },
    profile: { name: '', jobTitle: '', phone: '', email: '', city: '', website: '', github: '' },
    summary: '',
    experiences: [],
    projects: [],
    education: [],
    skills: []
  }
}

function ensureShape(input) {
  const base = blankData()
  const d = input && typeof input === 'object' ? input : {}
  const theme = d.theme || {}
  return {
    title: typeof d.title === 'string' ? d.title : base.title,
    theme: {
      template: ['classic', 'sidebar', 'compact'].includes(theme.template) ? theme.template : 'classic',
      accent: /^#[0-9a-fA-F]{6}$/.test(theme.accent || '') ? theme.accent : base.theme.accent,
      size: Number(theme.size) >= 12 && Number(theme.size) <= 18 ? Number(theme.size) : 14
    },
    profile: Object.assign({}, base.profile, d.profile || {}),
    summary: typeof d.summary === 'string' ? d.summary : '',
    experiences: Array.isArray(d.experiences) ? d.experiences : [],
    projects: Array.isArray(d.projects) ? d.projects : [],
    education: Array.isArray(d.education) ? d.education : [],
    skills: Array.isArray(d.skills) ? d.skills : []
  }
}

function readKeys() {
  try { return JSON.parse(localStorage.getItem(KEYS_STORE) || '{}') || {} } catch (e) { return {} }
}

function rememberKey(id, key) {
  const keys = readKeys()
  keys[id] = key
  try { localStorage.setItem(KEYS_STORE, JSON.stringify(keys)) } catch (e) {}
}

function setPath(path, value) {
  const parts = path.split('.')
  let obj = state.data
  for (let i = 0; i < parts.length - 1; i += 1) obj = obj[parts[i]]
  obj[parts[parts.length - 1]] = value
}

/* ---------------- 工具 ---------------- */

function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function lines(text) {
  return String(text || '').split('\n').map(function (s) { return s.trim() }).filter(Boolean)
}

function toast(message) {
  const el = $('#toast')
  el.textContent = message
  el.classList.add('show')
  clearTimeout(toast.timer)
  toast.timer = setTimeout(function () { el.classList.remove('show') }, 2600)
}

async function api(method, url, body, headers) {
  const init = {
    method: method,
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {})
  }
  if (body !== undefined) init.body = JSON.stringify(body)
  const res = await fetch(url, init)
  const text = await res.text()
  let payload = null
  try { payload = text ? JSON.parse(text) : null } catch (e) { payload = null }
  if (!res.ok) {
    const err = new Error((payload && payload.error) || ('请求失败（' + res.status + '）'))
    err.status = res.status
    throw err
  }
  return payload
}

/* ---------------- 编辑器 ---------------- */

function field(label, path, value, placeholder, type) {
  return '<label class="field"><span class="f-label">' + label + '</span>' +
    '<input class="f-input" data-bind="' + path + '" type="' + (type || 'text') + '" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '">' +
    '</label>'
}

function area(label, path, value, placeholder, rows) {
  return '<label class="field"><span class="f-label">' + label + '</span>' +
    '<textarea class="f-input" data-bind="' + path + '" rows="' + (rows || 3) + '" placeholder="' + esc(placeholder) + '">' + esc(value) + '</textarea>' +
    '</label>'
}

function section(key, title, count, body, hint) {
  const open = state.openMap[key] ? ' open' : ''
  return '<details class="sec" data-sec="' + key + '"' + open + '>' +
    '<summary><span class="sec-title">' + title + '</span>' +
    (count ? '<span class="sec-count">' + count + '</span>' : '') +
    '</summary>' +
    '<div class="sec-body">' + body + (hint ? '<p class="sec-hint">' + hint + '</p>' : '') + '</div>' +
    '</details>'
}

function expItem(item, index) {
  const it = item || {}
  return '<div class="item">' +
    '<div class="item-head"><span class="item-badge">经历 ' + (index + 1) + '</span>' +
    '<button type="button" class="mini-btn" data-del="experiences" data-index="' + index + '">删除</button></div>' +
    '<div class="grid2">' +
    field('公司 / 组织', 'experiences.' + index + '.company', it.company, '例如：某互联网公司') +
    field('岗位', 'experiences.' + index + '.role', it.role, '例如：后端开发实习生') +
    '</div>' +
    field('时间', 'experiences.' + index + '.period', it.period, '2025.07 – 2025.10') +
    area('做了什么（一行一条）', 'experiences.' + index + '.desc', it.desc, '负责 xx 模块，用 xx 方案把 xx 指标从 A 提到 B', 4) +
    '</div>'
}

function projItem(item, index) {
  const it = item || {}
  return '<div class="item">' +
    '<div class="item-head"><span class="item-badge">项目 ' + (index + 1) + '</span>' +
    '<button type="button" class="mini-btn" data-del="projects" data-index="' + index + '">删除</button></div>' +
    '<div class="grid2">' +
    field('项目名称', 'projects.' + index + '.name', it.name, '例如：实验室设备管理系统') +
    field('担任角色', 'projects.' + index + '.role', it.role, '独立开发 / 后端负责人') +
    '</div>' +
    field('时间', 'projects.' + index + '.period', it.period, '2025.03 – 2025.06') +
    field('项目链接', 'projects.' + index + '.link', it.link, 'github.com/you/repo') +
    area('项目内容（一行一条）', 'projects.' + index + '.desc', it.desc, '技术栈 + 你解决的问题 + 结果', 4) +
    '</div>'
}

function eduItem(item, index) {
  const it = item || {}
  return '<div class="item">' +
    '<div class="item-head"><span class="item-badge">教育 ' + (index + 1) + '</span>' +
    '<button type="button" class="mini-btn" data-del="education" data-index="' + index + '">删除</button></div>' +
    '<div class="grid2">' +
    field('学校', 'education.' + index + '.school', it.school, '学校名称') +
    field('专业', 'education.' + index + '.major', it.major, '计算机科学与技术') +
    '</div>' +
    '<div class="grid2">' +
    field('学历', 'education.' + index + '.degree', it.degree, '本科 / 硕士') +
    field('时间', 'education.' + index + '.period', it.period, '2023.09 – 2027.06') +
    '</div>' +
    '</div>'
}

function shareBody() {
  const status = state.protected
    ? '已开启：别人打开只读链接时，必须先输入访问密码。'
    : '未开启：拿到只读链接的人都能直接查看。'

  return '<div class="share-box">' +
    '<p class="share-status' + (state.protected ? ' on' : '') + '">' + status + '</p>' +
    '<label class="field"><span class="f-label">访问密码（4–64 位）</span>' +
    '<input class="f-input" id="sharePassword" type="password" autocomplete="new-password" maxlength="64" placeholder="' +
    (state.protected ? '输入新密码可覆盖现有密码' : '设置后分享链接需要密码') + '"></label>' +
    '<div class="share-actions">' +
    '<button type="button" class="btn dark" data-act="set-password">保存密码</button>' +
    (state.protected ? '<button type="button" class="btn ghost" data-act="clear-password">取消密码</button>' : '') +
    '</div>' +
    '</div>'
}

function renderEditor() {
  const d = state.data
  const p = d.profile

  const basic =
    '<div class="grid2">' +
    field('姓名', 'profile.name', p.name, '你的姓名') +
    field('求职方向', 'profile.jobTitle', p.jobTitle, '例如：Java 后端开发工程师') +
    '</div>' +
    '<div class="grid2">' +
    field('手机', 'profile.phone', p.phone, '138-0000-0000') +
    field('邮箱', 'profile.email', p.email, 'you@example.com', 'email') +
    '</div>' +
    '<div class="grid2">' +
    field('城市', 'profile.city', p.city, '深圳') +
    field('GitHub', 'profile.github', p.github, 'github.com/yourname') +
    '</div>' +
    field('个人网站 / 作品集', 'profile.website', p.website, '可选')

  const summary = area('一两句话说清你的定位', 'summary', d.summary,
    '例如：计算机本科应届生，主攻 Java 后端，做过日均 3 万请求的项目，擅长用压测和慢查询定位瓶颈。', 5)

  const expBody = d.experiences.map(expItem).join('') +
    '<button type="button" class="add-btn" data-add="experiences">+ 添加工作 / 实习经历</button>'

  const projBody = d.projects.map(projItem).join('') +
    '<button type="button" class="add-btn" data-add="projects">+ 添加项目经历</button>'

  const eduBody = d.education.map(eduItem).join('') +
    '<button type="button" class="add-btn" data-add="education">+ 添加教育经历</button>'

  const skillsBody =
    '<label class="field"><span class="f-label">技能（用逗号或顿号分隔）</span>' +
    '<input class="f-input" data-bind="skills" value="' + esc(d.skills.join('、')) + '" placeholder="Java、Spring Boot、MySQL、Redis"></label>' +
    '<div class="chips" id="skillChips">' + d.skills.map(function (s) {
      return '<span class="chip">' + esc(s) + '</span>'
    }).join('') + '</div>'

  $('#editor').innerHTML =
    section('basic', '基本信息', 0, basic) +
    section('summary', '个人优势', 0, summary, '建议 2–4 句：身份 + 技术栈 + 一个能证明能力的数字。') +
    section('exp', '工作 / 实习经历', d.experiences.length, expBody, '没有实习也没关系，把课程项目、竞赛、开源贡献按这个结构写。') +
    section('proj', '项目经历', d.projects.length, projBody, '每条尽量写清「用什么技术、解决了什么问题、结果是多少」。') +
    section('edu', '教育经历', d.education.length, eduBody) +
    section('skills', '技能标签', d.skills.length, skillsBody) +
    section('share', '分享与访问密码', 0, shareBody(), '密码只保存加盐哈希，忘了只能重设；编辑链接（带密钥）不受密码影响。')

  $('#templateSwitch').querySelectorAll('button').forEach(function (btn) {
    btn.classList.toggle('on', btn.dataset.tpl === d.theme.template)
  })
  $('#accentPicker').querySelectorAll('button').forEach(function (btn) {
    btn.classList.toggle('on', btn.dataset.accent.toUpperCase() === d.theme.accent.toUpperCase())
  })
  $('#sizeSelect').value = String(d.theme.size)
}

function updateSkillChips() {
  const box = $('#skillChips')
  if (!box) return
  box.innerHTML = state.data.skills.map(function (s) { return '<span class="chip">' + esc(s) + '</span>' }).join('')
}

/* ---------------- 预览渲染 ---------------- */

function sec(title, body) {
  if (!body) return ''
  return '<section class="p-sec"><h2 class="p-h2">' + title + '</h2>' + body + '</section>'
}

function listHTML(text, cls) {
  const ls = lines(text)
  if (!ls.length) return ''
  return '<ul class="' + (cls || 'p-list') + '">' + ls.map(function (l) {
    return '<li>' + esc(l) + '</li>'
  }).join('') + '</ul>'
}

function contactHTML(p, withSep) {
  const items = [p.phone, p.email, p.city, p.website, p.github].filter(Boolean)
  if (!items.length) return ''
  const sep = withSep ? '<span class="sep">·</span>' : ''
  return items.map(esc).join(sep)
}

function chipsHTML(skills) {
  if (!skills || !skills.length) return ''
  return '<div class="p-chips">' + skills.map(function (s) {
    return '<span class="p-chip">' + esc(s) + '</span>'
  }).join('') + '</div>'
}

function entryHTML(title, period, desc, extra) {
  if (!title && !desc && !period) return ''
  return '<div class="entry">' +
    '<div class="entry-head"><span class="entry-title">' + esc(title) + '</span>' +
    (period ? '<span class="entry-time">' + esc(period) + '</span>' : '') + '</div>' +
    (extra || '') +
    listHTML(desc) +
    '</div>'
}

function eduEntryHTML(e) {
  const title = [e.school, e.major].filter(Boolean).join(' · ')
  const extra = e.degree ? '<span class="entry-tag">' + esc(e.degree) + '</span>' : ''
  return entryHTML(title, e.period, '', extra)
}

function emptyHint() {
  return '<div class="paper-empty">' +
    '<strong>这里是你的简历</strong>' +
    '<span>在左侧填写姓名、经历，右侧会实时排版</span>' +
    '<span>不知道怎么写？点右上角「示例」看一份完整的样子</span>' +
    '</div>'
}

function classicHTML(d) {
  const p = d.profile
  const hasContent = p.name || d.summary || d.experiences.length || d.projects.length || d.education.length || d.skills.length
  const contacts = contactHTML(p, true)

  const exps = d.experiences.map(function (e) {
    const title = [e.company, e.role].filter(Boolean).join(' · ')
    return entryHTML(title, e.period, e.desc)
  }).join('')

  const projs = d.projects.map(function (e) {
    const title = [e.name, e.role].filter(Boolean).join(' · ')
    const extra = e.link ? '<p class="entry-link">' + esc(e.link) + '</p>' : ''
    return entryHTML(title, e.period, e.desc, extra)
  }).join('')

  const edus = d.education.map(eduEntryHTML).join('')

  return (hasContent ? '' : emptyHint()) +
    '<header class="c-head">' +
    '<h1 class="c-name' + (p.name ? '' : ' is-empty') + '">' + (esc(p.name) || '你的姓名') + '</h1>' +
    (p.jobTitle ? '<p class="c-role">' + esc(p.jobTitle) + '</p>' : '') +
    (contacts ? '<p class="c-contact">' + contacts + '</p>' : '') +
    '</header>' +
    sec('个人优势', d.summary ? '<p class="p-text">' + esc(d.summary).replace(/\n/g, '<br>') + '</p>' : '') +
    sec('工作 / 实习经历', exps) +
    sec('项目经历', projs) +
    sec('教育经历', edus) +
    sec('技能标签', chipsHTML(d.skills))
}

function sidebarHTML(d) {
  const p = d.profile
  const hasContent = p.name || d.summary || d.experiences.length || d.projects.length || d.education.length || d.skills.length
  const sideContact = [p.phone, p.email, p.city, p.website, p.github].filter(Boolean)

  const exps = d.experiences.map(function (e) {
    return entryHTML([e.company, e.role].filter(Boolean).join(' · '), e.period, e.desc)
  }).join('')

  const projs = d.projects.map(function (e) {
    const extra = e.link ? '<p class="entry-link">' + esc(e.link) + '</p>' : ''
    return entryHTML([e.name, e.role].filter(Boolean).join(' · '), e.period, e.desc, extra)
  }).join('')

  const edus = d.education.map(function (e) {
    return '<div class="s-edu">' +
      '<div class="s-edu-school">' + esc(e.school) + '</div>' +
      (e.major ? '<div class="s-edu-major">' + esc(e.major) + (e.degree ? ' · ' + esc(e.degree) : '') + '</div>' : '') +
      (e.period ? '<div class="s-edu-time">' + esc(e.period) + '</div>' : '') +
      '</div>'
  }).join('')

  return (hasContent ? '' : emptyHint()) +
    '<aside class="s-side">' +
    '<div class="s-name">' +
    '<h1 class="' + (p.name ? '' : 'is-empty') + '">' + (esc(p.name) || '你的姓名') + '</h1>' +
    (p.jobTitle ? '<p class="s-role">' + esc(p.jobTitle) + '</p>' : '') +
    '</div>' +
    (sideContact.length ? '<div class="s-block"><h3>联系方式</h3><ul class="s-list">' +
      sideContact.map(function (c) { return '<li>' + esc(c) + '</li>' }).join('') + '</ul></div>' : '') +
    (d.skills.length ? '<div class="s-block"><h3>技能</h3>' + chipsHTML(d.skills) + '</div>' : '') +
    (edus ? '<div class="s-block"><h3>教育经历</h3>' + edus + '</div>' : '') +
    '</aside>' +
    '<div class="s-main">' +
    sec('个人优势', d.summary ? '<p class="p-text">' + esc(d.summary).replace(/\n/g, '<br>') + '</p>' : '') +
    sec('工作 / 实习经历', exps) +
    sec('项目经历', projs) +
    '</div>'
}

function compactHTML(d) {
  const p = d.profile
  const hasContent = p.name || d.summary || d.experiences.length || d.projects.length || d.education.length || d.skills.length
  const contactList = [p.phone, p.email, p.city, p.website, p.github].filter(Boolean)
  const contacts = contactList.map(esc).join('<br>')

  const exps = d.experiences.map(function (e) {
    return entryHTML([e.company, e.role].filter(Boolean).join(' · '), e.period, e.desc)
  }).join('')

  const projs = d.projects.map(function (e) {
    const extra = e.link ? '<p class="entry-link">' + esc(e.link) + '</p>' : ''
    return entryHTML([e.name, e.role].filter(Boolean).join(' · '), e.period, e.desc, extra)
  }).join('')

  const edus = d.education.map(eduEntryHTML).join('')

  return (hasContent ? '' : emptyHint()) +
    '<header class="k-head">' +
    '<div class="k-name-box">' +
    '<h1 class="' + (p.name ? '' : 'is-empty') + '">' + (esc(p.name) || '你的姓名') + '</h1>' +
    (p.jobTitle ? '<p class="k-role">' + esc(p.jobTitle) + '</p>' : '') +
    '</div>' +
    (contacts ? '<p class="k-contact">' + contacts + '</p>' : '') +
    '</header>' +
    sec('个人优势', d.summary ? '<p class="p-text">' + esc(d.summary).replace(/\n/g, '<br>') + '</p>' : '') +
    sec('工作 / 实习经历', exps) +
    sec('项目经历', projs) +
    sec('教育经历', edus) +
    sec('技能标签', chipsHTML(d.skills))
}

function renderPreview() {
  const d = state.data
  const paper = $('#paper')
  paper.className = 'paper tpl-' + d.theme.template
  paper.style.setProperty('--accent', d.theme.accent)
  paper.style.setProperty('--fs', d.theme.size + 'px')

  if (d.theme.template === 'sidebar') paper.innerHTML = sidebarHTML(d)
  else if (d.theme.template === 'compact') paper.innerHTML = compactHTML(d)
  else paper.innerHTML = classicHTML(d)

  document.title = (d.profile.name || '我的') + ' · 简历工坊'
}

function schedulePreview() {
  if (state.rafId) return
  state.rafId = requestAnimationFrame(function () {
    state.rafId = 0
    renderPreview()
    fit()
  })
}

function fit() {
  const wrap = $('#paperWrap')
  const holder = $('#holder')
  const paper = $('#paper')
  if (!holder || !wrap || !paper) return

  const avail = Math.max(300, holder.clientWidth)
  const scale = Math.min(1, avail / PAPER_WIDTH)
  const offset = Math.max(0, (avail - PAPER_WIDTH * scale) / 2)

  wrap.style.transformOrigin = 'top left'
  wrap.style.transform = 'translate(' + offset + 'px, 0) scale(' + scale + ')'
  holder.style.height = Math.ceil(paper.offsetHeight * scale + 24) + 'px'
}

/* ---------------- 保存 ---------------- */

function setSaveState(text, mode) {
  const el = $('#saveState')
  el.textContent = text
  el.dataset.mode = mode || ''
}

function queueSave() {
  state.dirty = true
  setSaveState(state.readonly ? '只读' : '编辑中…', 'dirty')
  clearTimeout(state.saveTimer)
  state.saveTimer = setTimeout(function () { doSave() }, 800)
}

async function doSave() {
  if (state.readonly || !state.dirty) return
  setSaveState('保存中…', 'saving')
  try {
    if (!state.id) {
      const res = await api('POST', '/api/resumes', { data: state.data })
      state.id = res.id
      state.editKey = res.editKey
      state.protected = !!res.protected
      rememberKey(res.id, res.editKey)
      history.replaceState(null, '', '#/edit/' + res.id)
    } else {
      const res = await api('PUT', '/api/resumes/' + state.id, { data: state.data }, { 'X-Edit-Key': state.editKey })
      state.protected = !!res.protected
    }
    state.dirty = false
    setSaveState('已保存', 'saved')
    try { localStorage.removeItem(DRAFT_STORE) } catch (e) {}
  } catch (err) {
    setSaveState('保存失败', 'error')
    toast(err.message || '保存失败，请检查网络')
  }
}

function saveDraft() {
  if (state.readonly || state.id) return
  try { localStorage.setItem(DRAFT_STORE, JSON.stringify(state.data)) } catch (e) {}
}

/* ---------------- 路由与加载 ---------------- */

async function load(id, readonly) {
  let res
  try {
    const headers = {}
    if (state.accessKey) headers['X-Access-Key'] = state.accessKey
    res = await api('GET', '/api/resumes/' + id, undefined, headers)
  } catch (err) {
    if (err.status === 401) {
      showGate(id)
      return
    }
    toast(err.message || '简历加载失败')
    startNew()
    return
  }

  hideGate()
  state.id = id
  state.data = ensureShape(res.data)
  state.protected = !!res.protected
  const keys = readKeys()
  state.editKey = keys[id] || ''
  state.readonly = readonly || !state.editKey
  applyMode()
  renderEditor()
  renderPreview()
  fit()
}

function showGate(id) {
  state.gateId = id
  const gate = $('#gate')
  gate.hidden = false
  const err = $('#gateErr')
  err.hidden = true
  $('#gateInput').value = ''
  setTimeout(function () { $('#gateInput').focus() }, 30)
}

function hideGate() {
  $('#gate').hidden = true
}

function startNew() {
  state.id = null
  state.editKey = ''
  state.accessKey = ''
  state.protected = false
  state.readonly = false
  let draft = null
  try { draft = JSON.parse(localStorage.getItem(DRAFT_STORE) || 'null') } catch (e) { draft = null }
  state.data = ensureShape(draft || blankData())
  state.dirty = false
  history.replaceState(null, '', '#/')
  applyMode()
  renderEditor()
  renderPreview()
  fit()
  setSaveState(draft ? '本地草稿' : '未保存', draft ? 'dirty' : '')
}

function applyMode() {
  document.body.classList.toggle('readonly', state.readonly)
  const bar = $('#readonlyBar')
  bar.hidden = !state.readonly
  if (state.readonly) {
    $('#btnSample').hidden = true
    $('#btnImport').hidden = true
    setSaveState('只读', '')
  } else {
    $('#btnSample').hidden = false
    $('#btnImport').hidden = false
  }
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '')
  const mark = raw.indexOf('?')
  const pathPart = mark === -1 ? raw : raw.slice(0, mark)
  const params = new URLSearchParams(mark === -1 ? '' : raw.slice(mark + 1))
  return { path: pathPart, params: params }
}

function route() {
  const view = parseHash().path
  const r = view.match(/^\/r\/([a-f0-9]+)$/i)
  const edit = view.match(/^\/edit\/([a-f0-9]+)$/i)
  if (r) { hideGate(); load(r[1], true) }
  else if (edit) {
    if (state.id === edit[1] && !state.dirty) return
    load(edit[1], false)
  } else startNew()
}

/* ---------------- 分享密码与服务端导出 ---------------- */

async function applyPassword(value) {
  if (!state.id) await doSave()
  if (!state.id) {
    toast('先填写内容，保存之后才能设置密码')
    return
  }
  try {
    const res = await api('PUT', '/api/resumes/' + state.id,
      { data: state.data, password: value || '' },
      { 'X-Edit-Key': state.editKey })
    state.protected = !!res.protected
    state.dirty = false
    setSaveState('已保存', 'saved')
    renderEditor()
    toast(res.protected ? '已开启访问密码，分享链接需要密码' : '已取消访问密码')
  } catch (err) {
    toast(err.message || '设置密码失败')
  }
}

async function exportServerPdf() {
  if (!state.id) await doSave()
  if (!state.id) {
    toast('先填写内容再导出')
    return
  }

  const btn = $('#btnServerPdf')
  btn.disabled = true
  toast('服务器正在生成 PDF…')
  try {
    const headers = { 'X-Edit-Key': state.editKey }
    if (state.accessKey) headers['X-Access-Key'] = state.accessKey

    const res = await fetch('/api/resumes/' + state.id + '/pdf', { method: 'POST', headers: headers })
    if (!res.ok) {
      let message = '导出失败'
      try {
        const payload = await res.json()
        if (payload && payload.error) message = payload.error
      } catch (e) {}
      throw new Error(message)
    }

    const blob = await res.blob()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = (state.data.profile.name || '简历') + '-简历.pdf'
    a.click()
    setTimeout(function () { URL.revokeObjectURL(a.href) }, 1500)
    toast('PDF 已生成并开始下载')
  } catch (err) {
    toast((err.message || '服务端导出失败') + '，改用浏览器打印')
    setTimeout(function () { window.print() }, 400)
  } finally {
    btn.disabled = false
  }
}

async function checkCapabilities() {
  try {
    const res = await api('GET', '/api/health')
    state.pdfReady = !!(res && res.pdf)
    $('#btnServerPdf').hidden = !state.pdfReady
  } catch (e) {
    $('#btnServerPdf').hidden = true
  }
}

/* ---------------- 交互 ---------------- */

function bindEvents() {
  const editor = $('#editor')

  $('#gateForm').addEventListener('submit', async function (e) {
    e.preventDefault()
    const pw = $('#gateInput').value.trim()
    if (!pw) return
    state.accessKey = pw
    await load(state.gateId, true)
    if (!$('#gate').hidden) {
      $('#gateInput').value = pw
      const err = $('#gateErr')
      err.textContent = '密码不对，请再试一次'
      err.hidden = false
      $('#gateInput').focus()
      $('#gateInput').select()
    }
  })

  editor.addEventListener('input', function (e) {
    const el = e.target
    const bind = el.dataset.bind
    if (!bind) return
    if (bind === 'skills') {
      state.data.skills = el.value.split(/[,，、\n]+/).map(function (s) { return s.trim() }).filter(Boolean).slice(0, 24)
      updateSkillChips()
    } else {
      setPath(bind, el.value)
    }
    saveDraft()
    queueSave()
    schedulePreview()
  })

  editor.addEventListener('click', function (e) {
    const act = e.target.closest('[data-act]')
    if (act) {
      const name = act.dataset.act
      if (name === 'set-password') {
        const input = $('#sharePassword')
        const pw = input ? input.value.trim() : ''
        if (pw.length < 4) {
          toast('密码至少 4 位')
          return
        }
        applyPassword(pw)
      } else if (name === 'clear-password') {
        if (!confirm('取消后，拿到链接的人无需密码就能查看，继续吗？')) return
        applyPassword('')
      }
      return
    }

    const addBtn = e.target.closest('[data-add]')
    if (addBtn) {
      const key = addBtn.dataset.add
      if (key === 'experiences') state.data.experiences.push({ company: '', role: '', period: '', desc: '' })
      if (key === 'projects') state.data.projects.push({ name: '', role: '', period: '', link: '', desc: '' })
      if (key === 'education') state.data.education.push({ school: '', major: '', degree: '', period: '' })
      state.openMap[key === 'experiences' ? 'exp' : key === 'projects' ? 'proj' : 'edu'] = true
      renderEditor()
      queueSave()
      schedulePreview()
      return
    }

    const delBtn = e.target.closest('[data-del]')
    if (delBtn) {
      const key = delBtn.dataset.del
      const index = Number(delBtn.dataset.index)
      state.data[key].splice(index, 1)
      renderEditor()
      queueSave()
      schedulePreview()
    }
  })

  editor.addEventListener('toggle', function (e) {
    const details = e.target.closest('details')
    if (!details) return
    state.openMap[details.dataset.sec] = details.open
  }, true)

  $('#templateSwitch').addEventListener('click', function (e) {
    const btn = e.target.closest('button[data-tpl]')
    if (!btn || state.readonly) return
    state.data.theme.template = btn.dataset.tpl
    renderEditor()
    queueSave()
    schedulePreview()
  })

  $('#accentPicker').addEventListener('click', function (e) {
    const btn = e.target.closest('button[data-accent]')
    if (!btn || state.readonly) return
    state.data.theme.accent = btn.dataset.accent
    renderEditor()
    queueSave()
    schedulePreview()
  })

  $('#sizeSelect').addEventListener('change', function (e) {
    if (state.readonly) return
    state.data.theme.size = Number(e.target.value)
    queueSave()
    schedulePreview()
  })

  $('#btnSample').addEventListener('click', function () {
    if (state.readonly) return
    if (!confirm('填入示例内容会覆盖当前内容，继续吗？')) return
    state.data = ensureShape(sampleData)
    renderEditor()
    queueSave()
    schedulePreview()
    toast('已填入示例，可以直接改成自己的内容')
  })

  $('#btnImport').addEventListener('click', function () { $('#fileInput').click() })

  $('#fileInput').addEventListener('change', function (e) {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = function () {
      try {
        const parsed = JSON.parse(String(reader.result))
        state.data = ensureShape(parsed.data || parsed)
        state.id = null
        state.editKey = ''
        history.replaceState(null, '', '#/')
        renderEditor()
        queueSave()
        schedulePreview()
        toast('导入成功，正在保存…')
      } catch (err) {
        toast('导入失败：文件不是合法的简历 JSON')
      }
      e.target.value = ''
    }
    reader.readAsText(file, 'utf-8')
  })

  $('#btnExport').addEventListener('click', function () {
    const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), data: state.data }, null, 2)
    const blob = new Blob([payload], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = (state.data.profile.name || '简历') + '.json'
    a.click()
    setTimeout(function () { URL.revokeObjectURL(a.href) }, 1000)
  })

  $('#btnShare').addEventListener('click', async function () {
    if (!state.id) await doSave()
    if (!state.id) {
      toast('保存成功后才能分享')
      return
    }
    const url = location.origin + location.pathname + '#/r/' + state.id
    const tip = state.protected ? '只读链接已复制（对方需要输入访问密码）：' : '只读链接已复制：'
    try {
      await navigator.clipboard.writeText(url)
      toast(tip + url)
    } catch (e) {
      window.prompt(tip, url)
    }
  })

  $('#btnServerPdf').addEventListener('click', exportServerPdf)

  $('#btnPrint').addEventListener('click', function () {
    renderPreview()
    fit()
    setTimeout(function () { window.print() }, 60)
  })

  $('#mobileTabs').addEventListener('click', function (e) {
    const btn = e.target.closest('button[data-tab]')
    if (!btn) return
    document.body.classList.toggle('tab-preview', btn.dataset.tab === 'preview')
    $('#mobileTabs').querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', b === btn)
    })
    setTimeout(fit, 30)
  })

  window.addEventListener('hashchange', route)
  window.addEventListener('resize', function () { fit() })

  document.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      doSave()
    }
  })
}

/* ---------------- 启动 ---------------- */

const sampleData = {
  title: 'Java 后端 · 校招简历',
  theme: { template: 'classic', accent: '#2E7D6F', size: 14 },
  profile: {
    name: '李思远',
    jobTitle: 'Java 后端开发工程师',
    phone: '138-0000-0000',
    email: 'lisiyuan@example.com',
    city: '深圳',
    github: 'github.com/example',
    website: ''
  },
  summary: '计算机科学与技术本科应届生，主攻 Java 后端与分布式系统。熟悉 Spring Boot、MySQL、Redis，做过日均 3 万请求的校园二手交易平台；习惯用压测数据和慢查询日志定位性能瓶颈，能独立完成从建表到上线的完整链路。',
  experiences: [
    {
      company: '某互联网公司',
      role: '后端开发实习生',
      period: '2026.03 – 2026.08',
      desc: '参与订单中心重构，把 12 张宽表拆成 4 个领域表，接口平均响应从 420ms 降到 130ms\n负责优惠券发放接口，用 Redis 预扣减 + 本地消息表解决超发问题，压测 800 QPS 无重复核销\n补充 30 个单元测试，订单模块行覆盖率从 41% 提升到 76%'
    },
    {
      company: '校园二手交易平台',
      role: '核心开发（4 人团队）',
      period: '2025.09 – 2026.01',
      desc: '设计商品检索方案，MySQL 全文索引 + Redis 缓存热点，搜索 P99 从 900ms 降到 210ms\n搭建 Docker Compose 一键启动环境，新人本地起服务从半天缩短到 10 分钟'
    }
  ],
  projects: [
    {
      name: '实验室设备管理系统',
      role: '独立开发',
      period: '2025.03 – 2025.06',
      link: 'github.com/example/lab-equipment',
      desc: 'Spring Boot + MyBatis-Plus + Vue3，覆盖设备入库、借用、归还、报废全流程\n用状态机约束借用流转，避免脏数据；导出 Excel 对账单，管理员每月少做 6 小时手工统计'
    },
    {
      name: '轻量 RAG 知识库',
      role: '后端 + 算法',
      period: '2025.10 – 2025.12',
      link: '',
      desc: '基于 LangChain + 本地向量库搭建文档问答，切块策略与召回阈值做了 5 组对比实验\n召回准确率从 62% 提升到 81%，单次问答平均耗时 1.8s'
    }
  ],
  education: [
    { school: '南京师范大学泰州学院', major: '计算机科学与技术', degree: '本科', period: '2023.09 – 2027.06' }
  ],
  skills: ['Java', 'Spring Boot', 'Spring Cloud', 'MySQL', 'Redis', 'RocketMQ', 'Docker', 'Git', 'Python', 'Vue3']
}

function buildAccentPicker() {
  $('#accentPicker').innerHTML = ACCENTS.map(function (c) {
    return '<button type="button" data-accent="' + c + '" style="--c:' + c + '" aria-label="主题色 ' + c + '"></button>'
  }).join('')
}

function readBoot() {
  const meta = document.querySelector('meta[name="resume-boot"]')
  if (!meta) return null
  try {
    const bin = atob(meta.getAttribute('content') || '')
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
    const parsed = JSON.parse(new TextDecoder('utf-8').decode(bytes))
    return parsed && parsed.data ? parsed : null
  } catch (e) {
    return null
  }
}

function boot() {
  buildAccentPicker()
  bindEvents()

  // 服务端打印页会把简历数据以 meta 内联进来，这里同步渲染，避免无头浏览器截到空白页
  const bootPack = readBoot()
  if (bootPack) {
    state.id = bootPack.id || null
    state.data = ensureShape(bootPack.data)
    state.protected = !!bootPack.protected
    state.readonly = true
    document.body.classList.add('print-mode')
    applyMode()
    renderEditor()
    renderPreview()
    fit()
    setTimeout(fit, 120)
    return
  }

  route()
  fit()
  setTimeout(fit, 300)
  checkCapabilities()
}

boot()
