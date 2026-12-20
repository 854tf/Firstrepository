const crypto = require('node:crypto')

const TEMPLATES = ['classic', 'sidebar', 'compact']
const THEMES = ['#2E7D6F', '#2F5FD0', '#8A5CF6', '#D9534F', '#0F766E', '#1F2937']
const MAX_ITEMS = 20

function text(value, max) {
  if (value === null || value === undefined) return ''
  return String(value).replace(/\r\n/g, '\n').trim().slice(0, max)
}

function asList(value) {
  return Array.isArray(value) ? value.slice(0, MAX_ITEMS) : []
}

function pickTheme(theme) {
  const t = theme && typeof theme === 'object' ? theme : {}
  const size = Number(t.size)
  return {
    template: TEMPLATES.indexOf(t.template) > -1 ? t.template : 'classic',
    accent: /^#[0-9a-fA-F]{6}$/.test(String(t.accent || '')) ? String(t.accent).toUpperCase() : THEMES[0],
    size: size >= 12 && size <= 18 ? Math.round(size) : 14
  }
}

function pickProfile(profile) {
  const p = profile && typeof profile === 'object' ? profile : {}
  return {
    name: text(p.name, 30),
    jobTitle: text(p.jobTitle, 40),
    phone: text(p.phone, 30),
    email: text(p.email, 60),
    city: text(p.city, 30),
    website: text(p.website, 80),
    github: text(p.github, 80)
  }
}

function normalize(input) {
  const src = input && typeof input === 'object' ? input : {}
  return {
    title: text(src.title, 60) || '未命名简历',
    theme: pickTheme(src.theme),
    profile: pickProfile(src.profile),
    summary: text(src.summary, 900),
    experiences: asList(src.experiences).map(function (item) {
      const it = item && typeof item === 'object' ? item : {}
      return {
        company: text(it.company, 40),
        role: text(it.role, 40),
        period: text(it.period, 30),
        desc: text(it.desc, 900)
      }
    }),
    projects: asList(src.projects).map(function (item) {
      const it = item && typeof item === 'object' ? item : {}
      return {
        name: text(it.name, 50),
        role: text(it.role, 40),
        period: text(it.period, 30),
        link: text(it.link, 100),
        desc: text(it.desc, 900)
      }
    }),
    education: asList(src.education).map(function (item) {
      const it = item && typeof item === 'object' ? item : {}
      return {
        school: text(it.school, 50),
        major: text(it.major, 40),
        degree: text(it.degree, 20),
        period: text(it.period, 30)
      }
    }),
    skills: asList(src.skills).map(function (s) { return text(s, 20) }).filter(Boolean)
  }
}

function blank() {
  return normalize({})
}

function newId() {
  return crypto.randomBytes(5).toString('hex')
}

function newKey() {
  return crypto.randomBytes(16).toString('hex')
}

function sample() {
  return normalize({
    title: 'Java 后端 · 校招简历',
    theme: { template: 'classic', accent: THEMES[0], size: 14 },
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
      {
        school: '南京师范大学泰州学院',
        major: '计算机科学与技术',
        degree: '本科',
        period: '2023.09 – 2027.06'
      }
    ],
    skills: ['Java', 'Spring Boot', 'Spring Cloud', 'MySQL', 'Redis', 'RocketMQ', 'Docker', 'Git', 'Python', 'Vue3']
  })
}

module.exports = {
  TEMPLATES: TEMPLATES,
  THEMES: THEMES,
  normalize: normalize,
  blank: blank,
  sample: sample,
  newId: newId,
  newKey: newKey
}
