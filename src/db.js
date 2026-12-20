// 数据层：优先用 Node 内置 SQLite（node:sqlite，Node 22+），
// 低版本 Node 或缺少模块时自动退回 JSON 文件存储，保证 clone 下来就能跑。

const fs = require('node:fs')
const path = require('node:path')

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data')

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
}

function loadSqlite() {
  // node:sqlite 在 Node 22 会打印 ExperimentalWarning，这里只屏蔽这一条，避免启动刷屏
  const original = process.emitWarning
  process.emitWarning = function (warning) {
    const msg = typeof warning === 'string' ? warning : (warning && warning.message) || ''
    if (msg.indexOf('SQLite is an experimental feature') > -1) return
    return original.apply(process, arguments)
  }
  try {
    return require('node:sqlite')
  } catch (e) {
    return null
  } finally {
    process.emitWarning = original
  }
}

function createSqliteStore(sqlite) {
  ensureDir()
  const file = path.join(DATA_DIR, 'resumes.db')
  const db = new sqlite.DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec(
    'CREATE TABLE IF NOT EXISTS resumes (' +
    '  id TEXT PRIMARY KEY,' +
    '  edit_key TEXT NOT NULL,' +
    '  data TEXT NOT NULL,' +
    '  created_at INTEGER NOT NULL,' +
    '  updated_at INTEGER NOT NULL' +
    ')'
  )

  const insertStmt = db.prepare(
    'INSERT INTO resumes (id, edit_key, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  )
  const getStmt = db.prepare('SELECT * FROM resumes WHERE id = ?')
  const updateStmt = db.prepare('UPDATE resumes SET data = ?, updated_at = ? WHERE id = ?')
  const deleteStmt = db.prepare('DELETE FROM resumes WHERE id = ?')
  const countStmt = db.prepare('SELECT COUNT(*) AS count FROM resumes')

  function toRecord(row) {
    if (!row) return null
    return {
      id: row.id,
      editKey: row.edit_key,
      data: JSON.parse(row.data),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  }

  return {
    name: 'sqlite',
    file: file,
    create(id, editKey, data) {
      const now = Date.now()
      insertStmt.run(id, editKey, JSON.stringify(data), now, now)
      return { id: id, editKey: editKey, data: data, createdAt: now, updatedAt: now }
    },
    get(id) {
      return toRecord(getStmt.get(id))
    },
    update(id, data) {
      const now = Date.now()
      const info = updateStmt.run(JSON.stringify(data), now, id)
      if (!info.changes) return null
      return { updatedAt: now }
    },
    remove(id) {
      return deleteStmt.run(id).changes > 0
    },
    stats() {
      return { count: Number(countStmt.get().count) || 0 }
    },
    close() {
      db.close()
    }
  }
}

function createJsonStore() {
  ensureDir()
  const file = path.join(DATA_DIR, 'resumes.json')
  let items = {}

  try {
    const raw = fs.readFileSync(file, 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') items = parsed
  } catch (e) {
    items = {}
  }

  function flush() {
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(items), 'utf8')
    fs.renameSync(tmp, file)
  }

  return {
    name: 'json',
    file: file,
    create(id, editKey, data) {
      const now = Date.now()
      items[id] = { editKey: editKey, data: data, createdAt: now, updatedAt: now }
      flush()
      return { id: id, editKey: editKey, data: data, createdAt: now, updatedAt: now }
    },
    get(id) {
      const it = items[id]
      if (!it) return null
      return { id: id, editKey: it.editKey, data: it.data, createdAt: it.createdAt, updatedAt: it.updatedAt }
    },
    update(id, data) {
      const it = items[id]
      if (!it) return null
      it.data = data
      it.updatedAt = Date.now()
      flush()
      return { updatedAt: it.updatedAt }
    },
    remove(id) {
      if (!items[id]) return false
      delete items[id]
      flush()
      return true
    },
    stats() {
      return { count: Object.keys(items).length }
    },
    close() {}
  }
}

function createStore() {
  const sqlite = loadSqlite()
  if (sqlite && typeof sqlite.DatabaseSync === 'function') {
    try {
      return createSqliteStore(sqlite)
    } catch (e) {
      process.stderr.write('[db] SQLite 不可用，改用 JSON 文件存储：' + e.message + '\n')
    }
  }
  return createJsonStore()
}

module.exports = { createStore: createStore, DATA_DIR: DATA_DIR }
