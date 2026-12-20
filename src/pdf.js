// 服务端导出 PDF：直接调用本机已安装的 Chrome / Edge 无头模式，
// 不引入 Playwright 之类的重依赖（省掉几百 MB 的 Chromium 下载）。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

const TIMEOUT_MS = Number(process.env.PDF_TIMEOUT_MS) || 30000

function candidates() {
  const list = []
  if (process.env.BROWSER_PATH) list.push(process.env.BROWSER_PATH)

  if (process.platform === 'win32') {
    list.push(
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    )
  } else if (process.platform === 'darwin') {
    list.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    )
  } else {
    list.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge'
    )
  }
  return list
}

let cached = null

function findBrowser() {
  if (cached !== null) return cached
  cached = ''
  const list = candidates()
  for (let i = 0; i < list.length; i += 1) {
    try {
      if (fs.existsSync(list[i])) {
        cached = list[i]
        break
      }
    } catch (e) {
      // 忽略无权限路径
    }
  }
  return cached
}

function cleanup(file) {
  try { fs.unlinkSync(file) } catch (e) {}
}

/**
 * 把指定 URL 渲染成 PDF，返回临时文件路径（调用方负责删除）
 * @param {string} url 必须是无头浏览器能直接访问的地址
 * @returns {Promise<string>}
 */
function renderPdf(url) {
  return new Promise(function (resolve, reject) {
    const exe = findBrowser()
    if (!exe) {
      const err = new Error('服务器上没有找到 Chrome / Edge，无法服务端导出')
      err.status = 501
      reject(err)
      return
    }

    const stamp = Date.now() + '-' + Math.random().toString(16).slice(2)
    const out = path.join(os.tmpdir(), 'resume-workshop-' + stamp + '.pdf')
    const profile = path.join(os.tmpdir(), 'resume-workshop-profile-' + stamp)

    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--no-pdf-header-footer',
      '--virtual-time-budget=6000',
      '--user-data-dir=' + profile,
      '--print-to-pdf=' + out,
      url
    ]

    let settled = false
    const child = spawn(exe, args, { stdio: 'ignore' })

    const timer = setTimeout(function () {
      if (settled) return
      settled = true
      try { child.kill() } catch (e) {}
      cleanup(out)
      const err = new Error('PDF 渲染超时')
      err.status = 504
      reject(err)
    }, TIMEOUT_MS)

    child.on('error', function (err) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      cleanup(out)
      const e = new Error('启动浏览器失败：' + err.message)
      e.status = 500
      reject(e)
    })

    child.on('exit', function (code) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { fs.rmSync(profile, { recursive: true, force: true }) } catch (e) {}

      if (code === 0 && fs.existsSync(out)) {
        resolve(out)
      } else {
        cleanup(out)
        const err = new Error('浏览器渲染失败（退出码 ' + code + '）')
        err.status = 500
        reject(err)
      }
    })
  })
}

module.exports = { findBrowser: findBrowser, renderPdf: renderPdf, cleanup: cleanup }
