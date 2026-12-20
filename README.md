# 简历工坊 · Resume Workshop

> 左边填、右边看，三套模板随手切换，一键导出**一页纸 A4 PDF**。零运行时依赖，`node server.js` 就能跑。

[![License: MIT](https://img.shields.io/badge/license-MIT-2E7D6F.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D18-339933.svg)](https://nodejs.org)
[![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](#技术选型)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-2F5FD0.svg)](#贡献)

![界面截图](docs/screenshot.png)

## 这个项目解决什么问题

写简历最麻烦的不是"没内容"，而是三件事：

1. **改了排版就乱**：Word 里删一行，下面的分页、对齐全崩；
2. **不知道写多长**：写着写着变成两页半，HR 只扫 5 秒；
3. **投递版本难管理**：投 Java 岗、投测试岗各要一份，来回改容易串。

简历工坊的做法是：**内容与排版分离**。你只负责往左栏填字，右侧固定是 A4 纸的真实版式，所见即所得；模板随时切换，内容一个字都不用改；导出时走浏览器原生打印，拿到的是矢量文字、可被 ATS 正常解析的 PDF。

## 功能

**编辑**

- 基本信息 / 个人优势 / 工作经历 / 项目经历 / 教育经历 / 技能标签，六块结构覆盖校招与社招
- 经历、项目、教育都可以增删，支持多条
- 每条经历按"一行一条"写，自动渲染成项目符号列表
- 输入即排版，无需点保存（800ms 防抖自动存），也支持 `Ctrl/Cmd + S`
- 示例内容一键填入，照着改比从空白页写快得多
- JSON 导入 / 导出，方便备份和跨设备迁移

**排版**

- 三套模板：经典单栏、左右分栏、紧凑版
- 6 种主题色 + 5 档字号，`--accent` / `--fs` 两个 CSS 变量驱动全篇
- A4 尺寸（794 × 1123 px 屏幕模拟，打印时切换毫米单位），实时缩放适配窗口
- 移动端可用：底部「编辑 / 预览」切换

**协作与分享**

- 每份简历有独立 ID 和 32 字节编辑密钥，密钥只存在你自己的浏览器里
- 「分享」复制只读链接，对方打开只能看、只能打印，改不了
- 服务端不返回密钥，别人拿到链接也拿不到编辑权限

**工程**

- 零运行时依赖：只用 Node 内置 `http` / `fs` / `node:sqlite`
- 数据层双实现：Node 22+ 用 SQLite，低版本自动回退 JSON 文件，克隆就能跑
- 8 个接口测试（创建、读取、鉴权、删除、越界、静态资源、路径穿越），GitHub Actions 跑 Node 20 / 22 双版本
- 响应头带 CSP、`nosniff`、`no-referrer`；请求体限制 256KB；静态资源防目录穿越

## 三套模板

| 经典单栏 | 左右分栏 | 紧凑版 |
| --- | --- | --- |
| ![经典](docs/template-classic.png) | ![分栏](docs/template-sidebar.png) | ![紧凑](docs/template-compact.png) |
| 投递通用，信息密度均衡 | 联系方式、技能、教育收进侧栏，主栏留给经历 | 字号更紧、行距更小，适合内容多又要压到一页 |

## 快速开始

需要 Node.js 18 及以上（推荐 22，可直接用内置 SQLite）。

```bash
git clone https://github.com/<your-name>/resume-workshop.git
cd resume-workshop
npm start
```

打开 <http://localhost:3000>，点右上角「示例」就能看到完整效果。

开发时用 `npm run dev`（Node 18.11+ 的 `--watch` 自动重启）。

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口 |
| `DATA_DIR` | `./data` | 数据目录，SQLite 文件或 JSON 文件放这里 |

## 导出 PDF 的正确姿势

1. 点右上角「导出 PDF」；
2. 目标打印机选「**另存为 PDF**」；
3. 「边距」选 **无**，「缩放」保持默认 100%，勾选「背景图形」；
4. 保存。

这样出来的就是严格一页 A4、文字可选中可搜索的 PDF，不是图片，ATS 能正常读。

> 为什么不用服务端渲染 PDF？因为浏览器打印的字体、换行、断页就是用户在预览里看到的那一份，不用维护第二套排版逻辑，也不用装 Chromium。等真要批量导出时再上 Playwright，成本也不高。

## 接口

所有接口返回 JSON，编辑器通过 `X-Edit-Key` 头鉴权。

| 方法 | 路径 | 说明 | 鉴权 |
| --- | --- | --- | --- |
| `POST` | `/api/resumes` | 新建简历，返回 `id` 与 `editKey` | 否 |
| `GET` | `/api/resumes/:id` | 读取简历（不返回 `editKey`） | 否 |
| `PUT` | `/api/resumes/:id` | 覆盖更新，body 为 `{ "data": {...} }` | 是 |
| `DELETE` | `/api/resumes/:id` | 删除 | 是 |
| `GET` | `/api/health` | 健康检查，返回存储类型与简历数量 | 否 |

```bash
# 新建
curl -s -X POST http://localhost:3000/api/resumes \
  -H 'content-type: application/json' \
  -d '{"data":{"profile":{"name":"李思远"},"skills":["Java"]}}'

# 更新（把 <id>、<editKey> 换成上一步返回的值）
curl -s -X PUT http://localhost:3000/api/resumes/<id> \
  -H 'content-type: application/json' \
  -H 'x-edit-key: <editKey>' \
  -d '{"data":{"profile":{"name":"李思远","jobTitle":"后端开发"}}}'
```

字段在服务端统一做白名单与长度截断（`src/resume.js`），前端乱传不会撑爆数据库。

## 目录结构

```
resume-workshop/
├── server.js              # HTTP 服务：REST API + 静态资源
├── src/
│   ├── db.js              # 数据层（SQLite / JSON 双实现）
│   └── resume.js          # 简历结构校验、默认值、示例数据
├── public/
│   ├── index.html         # 单页应用
│   ├── app.js             # 编辑器逻辑、实时渲染、自动保存
│   ├── styles.css         # 应用界面样式
│   └── resume.css         # 三套模板 + 打印样式
├── test/api.test.js       # 接口测试（node:test）
├── docs/                  # 截图
├── Dockerfile
└── .github/workflows/ci.yml
```

## 部署

**Docker**

```bash
docker build -t resume-workshop .
docker run -d -p 3000:3000 -v $(pwd)/data:/data --name resume resume-workshop
```

**Render / Railway / Fly.io**

- 构建命令：`npm install`（没有依赖，秒过）
- 启动命令：`node server.js`
- 挂一个持久磁盘，把 `DATA_DIR` 指过去（免费实例重启会清空本地磁盘）

**自己的服务器**

```bash
git clone ... && cd resume-workshop
nohup node server.js > app.log 2>&1 &
```

前面套 Nginx 反代并配 HTTPS 即可；应用本身不写日志文件、不做缓存，重启无状态。

## 技术选型说明

| 选择 | 原因 |
| --- | --- |
| 原生 HTML/CSS/JS | 这个体量用 React 要引入构建链，收益不抵成本；也方便你 fork 后直接改 |
| 零依赖后端 | 没有 `npm install` 等待、没有供应链风险、没有原生模块编译失败 |
| `node:sqlite` + JSON 回退 | Node 22 自带 SQLite 足够用；旧版本自动降级，保证 `git clone` 后一定能跑 |
| 浏览器打印而非服务端 PDF | 预览与输出完全一致，且省掉 Chromium 依赖 |
| CSS 变量控制主题 | 换色只改一个变量，模板与主题解耦 |

## 测试

```bash
npm test
```

覆盖：健康检查、创建读取、错误密钥拒绝更新、正确密钥更新、删除鉴权与 404、非法 ID、超大请求体 413、非法 JSON 400、静态页面与路径穿越防护。

## 已知限制

- 只读链接是"知道链接就能看"，没有密码保护；敏感简历建议自建实例并加访问控制
- 单机 SQLite，不支持多实例水平扩展（真要扩展，把 `src/db.js` 换成 Postgres 即可，接口不变）
- 模板目前三种，没有做自由拖拽布局

## Roadmap

- [ ] 更多模板：学术 CV、英文版、时间轴样式
- [ ] 密码保护与链接有效期
- [ ] 服务端批量导出 PDF（Playwright）
- [ ] 版本历史与 diff
- [ ] 中英文一键切换

## 贡献

Issue 和 PR 都欢迎。改动前先跑一遍 `npm test`；提 PR 时说明改了什么、为什么这么改。新增模板请只加 CSS 类，不要动 `app.js` 里的渲染骨架。

## License

[MIT](LICENSE) © 2026 Resume Workshop contributors
