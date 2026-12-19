/* 入门指南注册表：可维护的数据驱动配置（不写死在前端组件里）
 * 前端按 tab / provider / platform 取用，链接指向官方平台，不包含任何真实密钥。 */
'use strict';

const MODEL_GUIDE = {
  title: '如何接入大模型 API？',
  steps: [
    { n: 1, title: '获取 API Key', text: '在大模型服务商平台创建 API Key：',
      links: [
        { label: 'OpenAI', url: 'https://platform.openai.com/api-keys' },
        { label: 'DeepSeek', url: 'https://platform.deepseek.com/' },
        { label: '阿里云百炼', url: 'https://bailian.console.aliyun.com/' },
        { label: '智谱 GLM', url: 'https://open.bigmodel.cn/' },
        { label: 'Kimi', url: 'https://platform.moonshot.cn/' },
        { label: 'Anthropic Claude', url: 'https://console.anthropic.com/' },
        { label: 'Google AI Studio', url: 'https://aistudio.google.com/' }
      ] },
    { n: 2, title: '添加模型配置', text: '在左侧「大模型 API」中点击「添加模型」，填写模型名称、模型 ID 与 API Key。接口地址会自动带出官方推荐值，也可以改成自己的代理地址。' },
    { n: 3, title: '测试并启用', text: '点击「测试连接」验证可用性，成功后即可在 Agent 中调用该模型。测试通过的模型才能设为默认模型。' }
  ],
  cta: { label: '查看详细图文教程', url: 'https://platform.deepseek.com/' },
  faq: [
    { q: '测试成功但余额查询失败？', a: '模型 API Key 与账单查询权限通常是分开的。测试成功只代表模型可调用；余额查询需要对应权限，未授权时会明确显示「余额暂不支持自动查询」。' },
    { q: 'API Key 会保存在浏览器吗？', a: '不会。密钥经服务端 AES-256-GCM 加密后存于 data 目录，前端只显示脱敏片段，日志和数据库都不记录明文。' }
  ]
};

/* 按供应商补充专属说明（选择供应商后右侧指南同步切换） */
const PROVIDER_GUIDES = {
  deepseek: { name: 'DeepSeek', official: 'https://platform.deepseek.com/', keyUrl: 'https://platform.deepseek.com/api_keys',
    models: ['deepseek-chat', 'deepseek-reasoner'], balance: '官方 /user/balance 接口（需凭证具备权限）',
    tips: 'DeepSeek 兼容 OpenAI 协议，Base URL 填 https://api.deepseek.com 即可；余额通过官方 /user/balance 实际查询。' },
  openai: { name: 'OpenAI', official: 'https://platform.openai.com/', keyUrl: 'https://platform.openai.com/api-keys',
    models: ['gpt-4o-mini', 'gpt-4o'], balance: '官方账单接口 /v1/dashboard/billing/credit_grants（需账号权限）',
    tips: '普通项目 API Key 通常没有账单查询权限，测试成功不等于余额接口可用。' },
  qwen: { name: '阿里云百炼 / 通义千问', official: 'https://bailian.console.aliyun.com/', keyUrl: 'https://bailian.console.aliyun.com/',
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'], balance: '暂不支持自动查询，请到百炼控制台查看' },
  zhipu: { name: '智谱 GLM', official: 'https://open.bigmodel.cn/', keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    models: ['glm-4-plus', 'glm-4-air', 'glm-4-flash'], balance: '暂不支持自动查询，请到智谱控制台查看' },
  kimi: { name: '月之暗面 Kimi', official: 'https://platform.moonshot.cn/', keyUrl: 'https://platform.moonshot.cn/console/api-keys',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k'], balance: '暂不支持自动查询，请到 Moonshot 控制台查看' },
  anthropic: { name: 'Anthropic Claude', official: 'https://console.anthropic.com/', keyUrl: 'https://console.anthropic.com/settings/keys',
    models: ['claude-3-5-sonnet-latest'], balance: '暂不支持自动查询，请到 Anthropic 控制台查看' },
  gemini: { name: 'Google Gemini', official: 'https://aistudio.google.com/', keyUrl: 'https://aistudio.google.com/app/apikey',
    models: ['gemini-1.5-flash'], balance: '暂不支持自动查询，请到 Google AI Studio 查看' },
  custom: { name: '自定义 OpenAI-compatible API', official: '', keyUrl: '', models: [],
    balance: '不支持自动查询，请到服务商后台查看', tips: '需要填写完整 Base URL 与模型 ID，可点击「读取模型列表」尝试从 /models 接口拉取。' }
};

const MCP_GUIDE = {
  title: '什么是 MCP，如何配置？',
  steps: [
    { n: 1, title: '了解 MCP', text: 'MCP（Model Context Protocol）是 AI 应用连接外部工具与数据的开放协议。', links: [{ label: 'modelcontextprotocol.io', url: 'https://modelcontextprotocol.io/' }] },
    { n: 2, title: '寻找 MCP 服务', text: '从服务商官方文档获取真实的 Server URL，不要使用未经确认的示例地址。当前工作台已内置「西柚洞察 MCP」配置，可直接测试连接。' },
    { n: 3, title: '配置认证', text: '按服务商要求选择无认证 / Bearer Token / API Key / OAuth，凭证只保存在服务端。' },
    { n: 4, title: '测试并查看工具', text: '点击「测试连接」完成 MCP 初始化并获取工具列表；「查看工具」可看到真实工具名、描述与参数 Schema。' },
    { n: 5, title: '余额 / 配额', text: '西柚 MCP 通过官方 get_account_credit_quota 工具真实查询额度；不支持查询的 MCP 会明确说明，不会编造余额。' }
  ],
  cta: { label: '打开 MCP 官方文档', url: 'https://modelcontextprotocol.io/' },
  faq: [
    { q: '服务器已连接就代表工具都能用吗？', a: '不是。连接成功只代表完成协议初始化并拿到工具清单；具体工具是否能执行，需要单独调用验证，有副作用或收费的工具不会被自动测试。' }
  ]
};

const OFFICE_GUIDE = {
  title: '如何连接办公软件？',
  steps: [
    { n: 1, title: '创建应用或机器人', text: '在对应开放平台创建企业自建应用或群机器人，获取应用凭证。',
      links: [
        { label: '飞书开放平台', url: 'https://open.feishu.cn/' },
        { label: '钉钉开放平台', url: 'https://open.dingtalk.com/' },
        { label: '企业微信开放平台', url: 'https://open.work.weixin.qq.com/' }
      ] },
    { n: 2, title: '配置消息权限与接收对象', text: '开通消息发送权限，设置接收群或成员。飞书也可以用企业自建应用直接发给指定个人。' },
    { n: 3, title: '保存并测试消息', text: '在页面填入凭证并保存，点击「发送测试消息」。只有接口真实返回成功才会记为已连接。' },
    { n: 4, title: '双向交互（可选）', text: '需要在平台配置事件订阅与回调地址；普通 Webhook 只能单向通知，不会被标记为双向连接。' }
  ],
  cta: { label: '打开飞书开放平台', url: 'https://open.feishu.cn/' },
  faq: [
    { q: '测试消息和正式推送有什么区别？', a: '健康检测不会发送业务消息；只有你明确点击「发送测试消息」才会真实推送，并记录平台返回结果。' }
  ]
};

const PLATFORM_GUIDES = {
  feishu: { name: '飞书', official: 'https://open.feishu.cn/', steps: [
    '飞书开放平台创建企业自建应用 → 凭证与基础信息复制 App ID / App Secret',
    '权限管理开启 im:message、im:message:send_as_bot，创建版本并发布',
    '填企业邮箱作为接收对象，保存后点「发送测试消息」验证'
  ] },
  dingtalk: { name: '钉钉', official: 'https://open.dingtalk.com/', steps: [
    '钉钉群设置 → 智能群助手 → 添加自定义机器人，复制 Webhook',
    '如设置关键词或签名，把关键词/密钥一并填入',
    '保存后点「发送测试消息」验证'
  ] },
  wecom: { name: '企业微信', official: 'https://open.work.weixin.qq.com/', steps: [
    '企业微信群 → 群机器人 → 添加机器人，复制 Webhook 地址',
    '保存后点「发送测试消息」验证，接口返回 errcode 0 才算成功'
  ] }
};

function view() {
  return {
    models: MODEL_GUIDE, providers: PROVIDER_GUIDES,
    mcp: MCP_GUIDE, office: OFFICE_GUIDE, platforms: PLATFORM_GUIDES,
    updatedAt: '2026-12-08'
  };
}

module.exports = { view, MODEL_GUIDE, PROVIDER_GUIDES, MCP_GUIDE, OFFICE_GUIDE, PLATFORM_GUIDES };
