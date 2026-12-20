const { describe, it, before, after } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// 测试用临时数据目录，避免污染真实数据
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-workshop-'))
process.env.DATA_DIR = tmpDir

const { createServer } = require('../server')

let server
let base

function request(method, url, body, headers) {
  return fetch(base + url, {
    method: method,
    headers: Object.assign({ 'content-type': 'application/json' }, headers || {}),
    body: body === undefined ? undefined : JSON.stringify(body)
  })
}

describe('简历工坊 API', function () {
  before(async function () {
    server = createServer()
    await new Promise(function (resolve) { server.listen(0, '127.0.0.1', resolve) })
    base = 'http://127.0.0.1:' + server.address().port
  })

  after(function () {
    server.close()
  })

  it('健康检查返回运行状态', async function () {
    const res = await fetch(base + '/api/health')
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.ok, true)
    assert.ok(body.storage === 'sqlite' || body.storage === 'json')
  })

  it('可以创建简历，并通过 GET 读回', async function () {
    const res = await request('POST', '/api/resumes', {
      data: { title: '测试简历', profile: { name: '张三', jobTitle: '后端开发' }, skills: ['Java', 'MySQL'] }
    })
    assert.equal(res.status, 201)

    const created = await res.json()
    assert.match(created.id, /^[a-f0-9]{6,16}$/)
    assert.ok(created.editKey && created.editKey.length >= 32)

    const getRes = await fetch(base + '/api/resumes/' + created.id)
    assert.equal(getRes.status, 200)

    const doc = await getRes.json()
    assert.equal(doc.data.profile.name, '张三')
    assert.deepEqual(doc.data.skills, ['Java', 'MySQL'])
    assert.equal(doc.editKey, undefined, '公开接口不能返回编辑密钥')
  })

  it('缺少或错误密钥时拒绝更新，正确密钥可以更新', async function () {
    const created = await (await request('POST', '/api/resumes', { data: { profile: { name: '李四' } } })).json()

    const forbidden = await request('PUT', '/api/resumes/' + created.id, { data: { profile: { name: '王五' } } })
    assert.equal(forbidden.status, 403)

    const wrongKey = await request('PUT', '/api/resumes/' + created.id,
      { data: { profile: { name: '王五' } } }, { 'x-edit-key': 'not-the-key' })
    assert.equal(wrongKey.status, 403)

    const ok = await request('PUT', '/api/resumes/' + created.id,
      { data: { profile: { name: '王五' } } }, { 'x-edit-key': created.editKey })
    assert.equal(ok.status, 200)

    const doc = await (await fetch(base + '/api/resumes/' + created.id)).json()
    assert.equal(doc.data.profile.name, '王五')
  })

  it('删除需要密钥，删除后再查返回 404', async function () {
    const created = await (await request('POST', '/api/resumes', { data: { profile: { name: '赵六' } } })).json()

    const denied = await request('DELETE', '/api/resumes/' + created.id, undefined, { 'x-edit-key': 'bad' })
    assert.equal(denied.status, 403)

    const ok = await request('DELETE', '/api/resumes/' + created.id, undefined, { 'x-edit-key': created.editKey })
    assert.equal(ok.status, 204)

    const gone = await fetch(base + '/api/resumes/' + created.id)
    assert.equal(gone.status, 404)
  })

  it('非法 ID 返回 400，未知 ID 返回 404', async function () {
    const bad = await fetch(base + '/api/resumes/not-a-valid-id')
    assert.equal(bad.status, 400)

    const missing = await fetch(base + '/api/resumes/abcdef1234')
    assert.equal(missing.status, 404)
  })

  it('请求体过大时返回 413', async function () {
    const huge = 'x'.repeat(300 * 1024)
    const res = await request('POST', '/api/resumes', { data: { summary: huge } })
    assert.equal(res.status, 413)
  })

  it('非法 JSON 返回 400', async function () {
    const res = await fetch(base + '/api/resumes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{ this is not json '
    })
    assert.equal(res.status, 400)
  })

  it('首页与静态资源可以访问', async function () {
    const page = await fetch(base + '/')
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.ok(html.indexOf('简历工坊') > -1)

    const css = await fetch(base + '/styles.css')
    assert.equal(css.status, 200)

    const traversal = await fetch(base + '/../server.js')
    assert.ok(traversal.status === 403 || traversal.status === 404)
  })
})
