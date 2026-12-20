const crypto = require('node:crypto')

// 密码只存 scrypt 派生值，不存明文；盐每次随机
function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(String(password), s, 32).toString('hex')
  return { hash: hash, salt: s }
}

function verifyPassword(password, hash, salt) {
  if (!password || !hash || !salt) return false
  try {
    const expected = Buffer.from(String(hash), 'hex')
    const actual = crypto.scryptSync(String(password), String(salt), 32)
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
  } catch (e) {
    return false
  }
}

// 编辑密钥比较同样走定长比较，避免时序侧信道
function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8')
  const right = Buffer.from(String(b || ''), 'utf8')
  if (left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}

module.exports = {
  hashPassword: hashPassword,
  verifyPassword: verifyPassword,
  safeEqual: safeEqual
}
