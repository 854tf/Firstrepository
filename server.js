// 简历工坊 · 零依赖 HTTP 服务（Node 内置模块实现）
// 提供：静态资源 + 简历 REST API + 服务端 PDF 导出

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const resume = require('./src/resume')
const auth = require('./src/auth')
const pdf = require('./src/pdf')
const { createStore, DATA_DIR } = require('./src/db')

const PORT = Number(process.env.PORT) || 3000
const PUBLIC_DIR = path.join(__dirname, 'public')
const MAX_BODY = 256 * 1024
const ID_PATTERN = /^[a-f0-9]{6,16}$/i
const PRINT_TTL = 2 * 60 * 1000
const PRINT_SECRET = process.env.PRINT_SECRET || crypto.randomBytes(32).toString('hex')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
}

let store = null
function getStore() {
  if (!store) store = createStore()
  return store
}

function baseHeaders(extra) {
  return Object.assign({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'self'; form-action 'self'"
  }, extra || {})
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, baseHeaders({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  }))
  res.end(body)
}

function sendText(res, status, text, type) {
  const body = Buffer.from(String(text), 'utf8')
  res.writeHead(status, baseHeaders({
    'Content-Type': type || 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  }))
  res.end(body)
}

function readJson(req) {
  return new Promise(function (resolve, reject) {
    const chunks = []
    let size = 0

    req.on('data', function (chunk) {
      size += chunk.length
      if (size <= MAX_BODY) chunks.push(chunk)
    })

    req.on('end', function () {
      if (size > MAX_BODY) {
        const err = new Error('提交内容过大，上限 256KB')
        err.status = 413
        reject(err)
        return
      }
      if (!chunks.length) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (e) {
        const err = new Error('请求体不是合法 JSON')
        err.status = 400
        reject(err)
      }
    })

    req.on('error', function () {
      const err = new Error('读取请求失败')
      err.status = 400
      reject(err)
    })
  })
}

function headerValue(req, name) {
  const value = req.headers[name]
  if (Array.isArray(value)) return String(value[0] || '')
  return typeof value === 'string' ? value : ''
}

function editKeyOf(req, body) {
  const header = headerValue(req, 'x-edit-key')
  if (header) return header
  if (body && typeof body.editKey === 'string') return body.editKey
  return ''
}

// undefined = 不改密码；null = 清除密码；string = 设置新密码
function passwordIntent(value) {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  const pw = String(value)
  if (pw.length < 4) {
    const err = new Error('访问密码至少 4 位')
    err.status = 400
    throw err
  }
  if (pw.length > 64) {
    const err = new Error('访问密码最多 64 位')
    err.status = 400
    throw err
  }
  return pw
}

/* ---------------- 打印令牌（给无头浏览器短时放行） ---------------- */

function signPrintToken(id) {
  const exp = Date.now() + PRINT_TTL
  const sig = crypto.createHmac('sha256', PRINT_SECRET).update(id + '.' + exp).digest('hex').slice(0, 32)
  return exp + '.' + sig
}

function verifyPrintToken(id, token) {
  const parts = String(token || '').split('.')
  if (parts.length !== 2) return false
  const exp = Number(parts[0])
  if (!exp || exp < Date.now()) return false
  const expect = crypto.createHmac('sha256', PRINT_SECRET).update(id + '.' + exp).digest('hex').slice(0, 32)
  return auth.safeEqual(parts[1], expect)
}

/* ---------------- 读权限 ---------------- */

function canRead(req, record, url) {
  if (auth.safeEqual(headerValue(req, 'x-edit-key'), record.editKey)) return true
  if (!record.passwordHash) return true

  const accessKey = headerValue(req, 'x-access-key')
  if (accessKey && auth.verifyPassword(accessKey, record.passwordHash, record.passwordSalt)) return true

  const token = url.searchParams.get('ptoken') || headerValue(req, 'x-ptoken')
  if (token && verifyPrintToken(record.id, token)) return true

  return false
}

/* ---------------- PDF 输出 ---------------- */

function sendPdf(req, res, record) {
  const token = signPrintToken(record.id)
  const port = req.socket.localPort
  const url = 'http://127.0.0.1:' + port + '/print/' + record.id + '?ptoken=' + encodeURIComponent(token)

  return pdf.renderPdf(url).then(function (file) {
    const stat = fs.statSync(file)
    const name = (record.data.profile.name || 'resume') + '-简历.pdf'
    res.writeHead(200, baseHeaders({
      'Content-Type': 'application/pdf',
      'Content-Length': stat.size,
      'Content-Disposition': 'attachment; filename="' + encodeURIComponent(name) + '"; filename*=UTF-8\'\'' + encodeURIComponent(name),
      'Cache-Control': 'no-store'
    }))

    const stream = fs.createReadStream(file)
    stream.pipe(res)
    const done = function () { pdf.cleanup(file) }
    stream.on('close', done)
    stream.on('error', function () {
      pdf.cleanup(file)
      res.destroy()
    })
  })
}

/* ---------------- API ---------------- */

async function handleApi(req, res, pathname, url) {
  const db = getStore()

  if (pathname === '/api/health' && req.method === 'GET') {
    const stats = db.stats()
    sendJson(res, 200, {
      ok: true,
      storage: db.name,
      resumes: stats.count,
      pdf: !!pdf.findBrowser(),
      uptime: Math.round(process.uptime())
    })
    return true
  }

  if (pathname === '/api/resumes' && req.method === 'POST') {
    const body = await readJson(req)
    const data = resume.normalize(body.data || body)
    const password = passwordIntent(body.password)
    const credential = password ? auth.hashPassword(password) : null
    const record = db.create(resume.newId(), resume.newKey(), data, credential)
    sendJson(res, 201, {
      id: record.id,
      editKey: record.editKey,
      updatedAt: record.updatedAt,
      protected: !!record.passwordHash
    })
    return true
  }

  // /api/resumes/:id/pdf
  const pdfMatch = pathname.match(/^\/api\/resumes\/([^/]+)\/pdf$/)
  if (pdfMatch) {
    const id = pdfMatch[1]
    if (!ID_PATTERN.test(id)) {
      sendJson(res, 400, { error: '简历 ID 格式不正确' })
      return true
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: '请使用 POST' })
      return true
    }
    const record = db.get(id)
    if (!record) {
      sendJson(res, 404, { error: '简历不存在或已被删除' })
      return true
    }
    if (!canRead(req, record, url)) {
      sendJson(res, 401, { error: '该简历已加密，需要访问密码', locked: true })
      return true
    }
    await sendPdf(req, res, record)
    return true
  }

  const match = pathname.match(/^\/api\/resumes\/([^/]+)$/)
  if (!match) return false

  const id = match[1]
  if (!ID_PATTERN.test(id)) {
    sendJson(res, 400, { error: '简历 ID 格式不正确' })
    return true
  }

  if (req.method === 'GET') {
    const record = db.get(id)
    if (!record) {
      sendJson(res, 404, { error: '简历不存在或已被删除' })
      return true
    }
    if (!canRead(req, record, url)) {
      sendJson(res, 401, { error: '该简历已设置访问密码', locked: true })
      return true
    }
    sendJson(res, 200, {
      id: record.id,
      data: record.data,
      protected: !!record.passwordHash,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt
    })
    return true
  }

  if (req.method === 'PUT') {
    const record = db.get(id)
    if (!record) {
      sendJson(res, 404, { error: '简历不存在或已被删除' })
      return true
    }
    const body = await readJson(req)
    if (!auth.safeEqual(editKeyOf(req, body), record.editKey)) {
      sendJson(res, 403, { error: '没有编辑权限：密钥不匹配' })
      return true
    }

    const intent = passwordIntent(body.password)
    let credential
    if (intent === null) credential = null
    else if (typeof intent === 'string') credential = auth.hashPassword(intent)
    // intent === undefined → credential 保持 undefined，表示密码不变

    const data = resume.normalize(body.data || body)
    const result = db.update(id, data, credential)
    if (!result) {
      sendJson(res, 404, { error: '简历不存在或已被删除' })
      return true
    }
    sendJson(res, 200, {
      ok: true,
      updatedAt: result.updatedAt,
      protected: !!(result.passwordHash)
    })
    return true
  }

  if (req.method === 'DELETE') {
    const record = db.get(id)
    if (!record) {
      sendJson(res, 404, { error: '简历不存在或已被删除' })
      return true
    }
    const body = await readJson(req)
    if (!auth.safeEqual(editKeyOf(req, body), record.editKey)) {
      sendJson(res, 403, { error: '没有删除权限：密钥不匹配' })
      return true
    }
    db.remove(id)
    res.writeHead(204, baseHeaders({ 'Cache-Control': 'no-store' }))
    res.end()
    return true
  }

  sendJson(res, 405, { error: '不支持的请求方法' })
  return true
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed')
    return
  }

  let rel
  try {
    rel = decodeURIComponent(pathname)
  } catch (e) {
    sendText(res, 400, 'Bad Request')
    return
  }

  if (rel === '/' || rel === '') rel = '/index.html'
  if (rel.indexOf('\0') > -1) {
    sendText(res, 400, 'Bad Request')
    return
  }

  let file = path.resolve(path.join(PUBLIC_DIR, rel))
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) {
    sendText(res, 403, 'Forbidden')
    return
  }

  fs.stat(file, function (err, stat) {
    if (err) {
      sendText(res, 404, '页面不存在')
      return
    }
    if (stat.isDirectory()) file = path.join(file, 'index.html')

    fs.readFile(file, function (readErr, buf) {
      if (readErr) {
        sendText(res, 404, '页面不存在')
        return
      }
      const ext = path.extname(file).toLowerCase()
      const isHtml = ext === '.html'
      const headers = baseHeaders({
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Content-Length': buf.length,
        'Cache-Control': isHtml ? 'no-store' : 'public, max-age=3600'
      })
      res.writeHead(200, headers)
      res.end(req.method === 'HEAD' ? undefined : buf)
    })
  })
}

let INDEX_CACHE = null

function indexHtml() {
  if (INDEX_CACHE === null) INDEX_CACHE = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8')
  return INDEX_CACHE
}

// 打印页：把简历数据以 meta 内联进 HTML，无头浏览器渲染时不需要再等接口
function servePrintPage(req, res, pathname, url) {
  const match = pathname.match(/^\/print\/([^/]+)$/)
  if (!match || !ID_PATTERN.test(match[1])) {
    sendText(res, 404, '页面不存在')
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed')
    return
  }

  const record = getStore().get(match[1])
  if (!record) {
    sendText(res, 404, '简历不存在或已被删除')
    return
  }
  if (!canRead(req, record, url)) {
    sendText(res, 401, '这份简历需要访问密码，请打开只读链接并输入密码后查看。')
    return
  }

  const pack = Buffer.from(JSON.stringify({
    id: record.id,
    protected: !!record.passwordHash,
    data: record.data
  }), 'utf8').toString('base64')

  const html = indexHtml().replace('<head>', '<head>\n  <meta name="resume-boot" content="' + pack + '">')
  const buf = Buffer.from(html, 'utf8')
  res.writeHead(200, baseHeaders({
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store'
  }))
  res.end(req.method === 'HEAD' ? undefined : buf)
}

function createServer() {
  return http.createServer(function (req, res) {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1')
    const pathname = parsed.pathname

    if (pathname.startsWith('/print/')) {
      servePrintPage(req, res, pathname, parsed)
      return
    }

    if (pathname.startsWith('/api/')) {
      handleApi(req, res, pathname, parsed)
        .then(function (handled) {
          if (!handled) sendJson(res, 404, { error: '接口不存在' })
        })
        .catch(function (err) {
          const status = err && err.status ? err.status : 500
          if (status >= 500) process.stderr.write('[api] ' + (err && err.stack ? err.stack : err) + '\n')
          if (!res.headersSent) sendJson(res, status, { error: err.message || '服务器内部错误' })
          else res.end()
        })
      return
    }

    serveStatic(req, res, pathname)
  })
}

module.exports = {
  createServer: createServer,
  PUBLIC_DIR: PUBLIC_DIR,
  DATA_DIR: DATA_DIR,
  getStore: getStore
}

if (require.main === module) {
  const server = createServer()
  server.listen(PORT, function () {
    const db = getStore()
    process.stdout.write(
      '\n  简历工坊已启动\n' +
      '  地址：http://localhost:' + PORT + '\n' +
      '  存储：' + (db.name === 'sqlite' ? 'SQLite（' + db.file + '）' : 'JSON 文件（' + db.file + '）') + '\n' +
      '  服务端 PDF：' + (pdf.findBrowser() ? '可用' : '未检测到 Chrome / Edge（前端会自动回退到浏览器打印）') + '\n\n'
    )
  })

  const shutdown = function () {
    server.close(function () {
      const db = getStore()
      if (db && typeof db.close === 'function') db.close()
      process.exit(0)
    })
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
