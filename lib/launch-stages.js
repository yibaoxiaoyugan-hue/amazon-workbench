/* 新品项目管理 · 六大阶段体系
 *
 * 为什么是六大阶段：
 *   旧的 12 个固定节点层级太深（每个小动作都是一个节点），项目一多就看不清进度。
 *   现在收敛成 6 个阶段，每个阶段下挂「可展开的子任务」，层级只有两层：
 *     项目 → 阶段 → 子任务
 *   子任务可以按实际项目增删，不再写死 12 个节点。
 *
 * 与旧 12 节点的关系：新旧并存但对外只暴露六阶段。
 *   旧的 12 个 key 仍作为「证据来源」（选品任务、Listing 产物、诊断记录…），
 *   通过 LEGACY_MAP 折算到新阶段，避免推翻已有的真实数据链路。
 */
'use strict';

/* ---------------- 六大阶段 ---------------- */
const STAGES = [
  {
    code: '01', key: 'research', name: '市场调研',
    desc: '确认产品值得做，并具备上市可行性',
    agent: '选品助手', agentId: 'selection',
    expect: '市场调研报告、产品立项书、产品事实表、认证资料',
    /* 旧 12 节点里的哪几个对应这个阶段 */
    legacy: ['intake', 'research', 'positioning', 'facts'],
    tasks: [
      { key: 'market_size', name: '市场容量分析' },
      { key: 'competitor', name: '竞品分析' },
      { key: 'voc', name: '用户需求与差评分析' },
      { key: 'positioning', name: '产品定位' },
      { key: 'profit', name: '成本及利润测算' },
      { key: 'charter', name: '产品立项' },
      { key: 'supplier', name: '供应商筛选' },
      { key: 'sample', name: '开发打样' },
      { key: 'sample_test', name: '样品测试' },
      { key: 'cert', name: '合规认证' }
    ]
  },
  {
    code: '02', key: 'procure', name: '采购生产',
    desc: '确保产品按计划完成采购和生产',
    agent: '供应链助手', agentId: 'inventory',
    expect: '采购订单、生产排期、验货报告',
    legacy: ['stock'],
    tasks: [
      { key: 'po', name: '下达采购订单' },
      { key: 'schedule', name: '生产排期确认' },
      { key: 'material', name: '物料齐套检查' },
      { key: 'qc', name: '过程/出货验货' },
      { key: 'pack', name: '包装与标签确认' },
      { key: 'leadtime', name: '交期跟踪' },
      { key: 'cost', name: '实际成本核对' },
      { key: 'stock_plan', name: '首批备货量确认' }
    ]
  },
  {
    code: '03', key: 'content', name: '内容制作',
    desc: '完成商品页面及营销素材',
    agent: 'Listing 专家', agentId: 'listing',
    expect: 'Listing 素材包、主图与 A+、关键词库',
    legacy: ['keywords', 'listing'],
    tasks: [
      { key: 'kw_lib', name: '关键词库建设' },
      { key: 'title', name: '标题撰写' },
      { key: 'bullet', name: '五点描述' },
      { key: 'desc', name: '产品描述/A+' },
      { key: 'images', name: '主图与场景图' },
      { key: 'video', name: '产品视频' },
      { key: 'compliance', name: '文案合规检查' },
      { key: 'localize', name: '站点本地化' },
      { key: 'final', name: '素材终审' }
    ]
  },
  {
    code: '04', key: 'promo', name: '推广计划',
    desc: '明确新品上市后的推广策略和节奏',
    agent: '广告优化助手', agentId: 'analytics',
    expect: '推广方案、广告架构、预算与排期',
    legacy: ['ads', 'offsite'],
    tasks: [
      { key: 'goal', name: '推广目标设定' },
      { key: 'arch', name: '广告架构设计' },
      { key: 'kw_group', name: '关键词分组' },
      { key: 'bid', name: '出价策略' },
      { key: 'budget', name: '预算分配' },
      { key: 'coupon', name: '优惠券/秒杀计划' },
      { key: 'offsite', name: '站外推广安排' },
      { key: 'schedule30', name: '30 天推广节奏' },
      { key: 'monitor', name: '效果监控口径' }
    ]
  },
  {
    code: '05', key: 'logistics', name: '物流入仓',
    desc: '确保新品及时入仓并达到可售状态',
    agent: '供应链助手', agentId: 'inventory',
    expect: '发货计划、入仓记录、可售状态',
    legacy: [],
    tasks: [
      { key: 'route', name: '物流方式确认' },
      { key: 'book', name: '订舱/发货预约' },
      { key: 'docs', name: '报关资料' },
      { key: 'ship', name: '出运跟踪' },
      { key: 'customs', name: '清关' },
      { key: 'fc', name: '预约入仓' },
      { key: 'receive', name: '仓库收货确认' },
      { key: 'sellable', name: '可售状态检查' },
      { key: 'inventory', name: '库存核对' }
    ]
  },
  {
    code: '06', key: 'prelaunch', name: '新品上市准备',
    desc: '确保正式上市前所有准备工作完成',
    agent: '新品开发 Agent', agentId: 'launch',
    expect: '上市检查清单、上架记录、ASIN 档案',
    legacy: ['readiness', 'launch'],
    tasks: [
      { key: 'listing_live', name: 'Listing 已上架' },
      { key: 'price', name: '价格与利润复核' },
      { key: 'stock_check', name: '库存可售确认' },
      { key: 'ads_ready', name: '广告已就绪' },
      { key: 'coupon_ready', name: '促销已配置' },
      { key: 'images_check', name: '素材最终检查' },
      { key: 'compliance_check', name: '合规复检' },
      { key: 'review_check', name: 'Readiness 综合审核' },
      { key: 'owner_ok', name: '负责人确认' },
      { key: 'd0', name: '确认实际上市日期' }
    ]
  }
];

const STAGE_MAP = {};
STAGES.forEach(function (s) { STAGE_MAP[s.key] = s; });

/* 旧 12 节点 → 新阶段 key */
const LEGACY_MAP = {};
STAGES.forEach(function (s) {
  (s.legacy || []).forEach(function (k) { LEGACY_MAP[k] = s.key; });
});
/* 旧 review 阶段（上市后复盘）不属于上架前六阶段 */
const POST_LAUNCH_LEGACY = ['review'];

/* 状态字典（与前端一致） */
const ST = {
  done: { label: '已完成', tone: 'green' },
  running: { label: '进行中', tone: 'purple' },
  pending: { label: '待开始', tone: 'gray' },
  blocked: { label: '已延期', tone: 'red' },
  skipped: { label: '已跳过', tone: 'gray' }
};

/* 把旧 12 节点的推导结果折算成六大阶段状态
 * legacyStatuses: { intake:'done', research:'running', ... }
 * 规则：阶段内任一旧节点 blocked → 阶段 blocked；
 *       全部 done → 阶段 done；
 *       有 running 或部分 done → running；
 *       否则 pending。 */
function foldLegacy(legacyStatuses) {
  const out = {};
  STAGES.forEach(function (stage) {
    const keys = stage.legacy || [];
    if (!keys.length) { out[stage.key] = null; return; }   /* null = 没有自动证据 */
    const vals = keys.map(function (k) { return legacyStatuses[k]; }).filter(Boolean);
    if (!vals.length) { out[stage.key] = null; return; }
    if (vals.some(function (v) { return v === 'blocked'; })) out[stage.key] = 'blocked';
    else if (vals.every(function (v) { return v === 'done' || v === 'skipped'; })) out[stage.key] = 'done';
    else if (vals.some(function (v) { return v === 'done' || v === 'running' || v === 'review'; })) out[stage.key] = 'running';
    else out[stage.key] = 'pending';
  });
  return out;
}

/* 项目进度：六个阶段等权，done=1 / running=0.5 / pending=0 / blocked=0 */
function progress(doneCount, total) {
  if (!total) return 0;
  return Math.round(doneCount / total * 100);
}

module.exports = { STAGES, STAGE_MAP, LEGACY_MAP, POST_LAUNCH_LEGACY, ST, foldLegacy, progress };
