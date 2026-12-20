// 简历工坊 · 零依赖 HTTP 服务（Node 内置模块实现）
// 提供：静态资源 + 简历 REST API

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const resume = require('./src/resume')
const { createStore, DATA_DIR } = require('./src/db')

const PORT = Number(process.env.PORT) || 3000
const PUBLIC_DIR = path.join(__dirname, 'public')
const MAX_BODY = 256 * 1024
const ID_PATTERN = /^[a-f0-9]{6,16}$/i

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

function editKeyOf(req, body) {
  const header = req.headers['x-edit-key']
  if (typeof header === 'string' && header) return header
  if (body && typeof body.editKey === 'string') return body.editKey
  return ''
}

async function handleApi(req, res, pathname) {
  const db = getStore()

  if (pathname === '/api/health' && req.method === 'GET') {
    const stats = db.stats()
    sendJson(res, 200, { ok: true, storage: db.name, resumes: stats.count, uptime: Math.round(process.uptime()) })
    return true
  }

  if (pathname === '/api/resumes' && req.method === 'POST') {
    const body = await readJson(req)
    const data = resume.normalize(body.data || body)
    const record = db.create(resume.newId(), resume.newKey(), data)
    sendJson(res, 201, { id: record.id, editKey: record.editKey, updatedAt: record.updatedAt })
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
    sendJson(res, 200, {
      id: record.id,
      data: record.data,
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
    if (editKeyOf(req, body) !== record.editKey) {
      sendJson(res, 403, { error: '没有编辑权限：密钥不匹配' })
      return true
    }
    const data = resume.normalize(body.data || body)
    const result = db.update(id, data)
    if (!result) {
      sendJson(res, 404, { error: '简历不存在或已被删除' })
      return true
    }
    sendJson(res, 200, { ok: true, updatedAt: result.updatedAt })
    return true
  }

  if (req.method === 'DELETE') {
    const record = db.get(id)
    if (!record) {
      sendJson(res, 404, { error: '简历不存在或已被删除' })
      return true
    }
    const body = await readJson(req)
    if (editKeyOf(req, body) !== record.editKey) {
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

function createServer() {
  return http.createServer(function (req, res) {
    const pathname = (req.url || '/').split('?')[0]

    if (pathname.startsWith('/api/')) {
      handleApi(req, res, pathname)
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

module.exports = { createServer: createServer, PUBLIC_DIR: PUBLIC_DIR, DATA_DIR: DATA_DIR, getStore: getStore }

if (require.main === module) {
  const server = createServer()
  server.listen(PORT, function () {
    const db = getStore()
    process.stdout.write(
      '\n  简历工坊已启动\n' +
      '  地址：http://localhost:' + PORT + '\n' +
      '  存储：' + (db.name === 'sqlite' ? 'SQLite（' + db.file + '）' : 'JSON 文件（' + db.file + '）') + '\n\n'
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
