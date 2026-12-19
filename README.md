# 羊帆出海 · 亚马逊 AI 运营工作台（amazon-workbench）

零依赖 Node.js（≥18）+ 原生 JS 的跨境电商运营工作台：Listing 巡检、竞品监控、选品、Listing 生成、广告优化师、Agent 协作等模块统一在一个单页应用里。

## 快速启动（新电脑恢复运行）

```bash
# 1. 克隆仓库后进入目录
cd amazon-workbench

# 2. 启动（零 npm 依赖，不需要 npm install）
node server.js
# 打开 http://localhost:3000

# 可选：换端口 / 指定数据目录
PORT=3100 node server.js
LI_DATA_DIR=/path/to/data node server.js
```

> 首次启动会在**项目外的默认数据目录** `.runtime-data/listing-inspection/`（与项目目录同级）下自动创建 `db.json`（空库）；也可用 `LI_DATA_DIR` 指定目录。该目录不提交到 Git（里面会包含 API 密钥与真实业务数据），重新发布项目不会覆盖它；从旧机器迁移时单独拷贝这个数据目录即可。项目内 `data/` 仅作为旧版本兼容与父目录不可写时的退化位置。

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `server.js` | HTTP 服务 + `/api/rpc` 统一 RPC 入口 |
| `lib/` | 后端业务模块（巡检引擎、选品、广告优化师、Agent、连接器等） |
| `public/` | 前端单页应用（`public/js/*.js` 为各页面视图，`public/css/app.css`） |
| `skills/` | Agent Skill 定义（含 14 个选品 Skill、合规审核 Skill 等） |
| `tests/` | 85 个测试文件，零依赖运行（DOM 桩模拟浏览器） |
| `migrations/` | JSON 库集合补齐 / 种子数据脚本 |
| `data/` | **运行时私有数据，不入库**：`db.json`、`secrets.json`（各模型/西柚 MCP 密钥）、`connector-key`（本地加密密钥） |

## 运行测试

```bash
npm test            # 全量（约 1 分钟）
node tests/xxx.test.js   # 单个测试
```

测试不需要 `npm install`（`devDependencies` 里的 jsdom 实际未被测试引用）。

## 恢复运行时需要补的私有配置

`data/` 不入库，新电脑上如果想用真实数据：

1. **拷贝旧机器的 `data/` 整个目录**到项目根目录（包含 `db.json`、`secrets.json`、`connector-key`）。
2. 或者在新机器上进「系统设置 → 连接中心」重新填写：西柚 MCP Token、文本模型 API Key、图片模型 API Key，再跑 `npm run migrate` / `npm run seed` 初始化种子数据。

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` / `LI_PORT` | `3000` | 服务监听端口 |
| `LI_DATA_DIR` | 项目外 `.runtime-data/listing-inspection`（若可写）或项目内 `data/` | JSON 数据库目录 |
| `LI_ACCEPTANCE` | 未设置 | `=1` 时开启验收模拟接口（仅竞品监控测试用，生产不要开） |

## 账号登录

- 全新空库（`data/db.json` 里 `users` 为空）：打开 `/login.html` 会进入「首次部署 · 创建管理账号」，直接建第一个管理员账号即可。
- 拷贝了旧机器的 `data/`：用原来账号的邮箱/手机号 + 口令登录。
- 账号数据在 `data/db.json` 的 `users` 集合里。
