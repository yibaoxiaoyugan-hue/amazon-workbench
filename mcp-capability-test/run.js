/* MCP 能力实测：真实调用西柚接口，原始报文完整落盘；不模拟、不推断 */
'use strict';
const fs = require('fs');
const path = require('path');
const mcp = require('../lib/mcp');

const ASIN = 'B0DT4RGDSJ';
const COUNTRY = 'JP';
const START = '2026-11-05';
const END = '2026-12-04';
const USER_TASK = '请调用当前已接入的西柚 MCP，测试以下能力：1.查询指定 Amazon ASIN 的商品基础信息。2.调用 get_asin_info_trends，查询最近 30 天的商品价格趋势。3.检查返回数据是否包含普通售价、Prime 会员价、Coupon 优惠券、Deal 活动、促销价格、优惠信息。4.输出每个字段的原始名称、实际返回值、数据日期。5.区分明确支持的字段、没有返回的字段和 MCP 当前不支持的字段。不要自行模拟数据，不要根据促销价格推断优惠券或活动。最后输出一份 MCP 能力测试报告。';

function creditsOf(data) {
  return (data && data._costCredits !== undefined) ? data._costCredits
    : ((data && data.cost_credits !== undefined) ? data.cost_credits : 0);
}

async function call(tool, args, intent, file) {
  const started = new Date().toISOString();
  const t0 = Date.now();
  try {
    const data = await mcp.callTool(tool, Object.assign({ user_task: USER_TASK }, args), intent);
    const rec = { tool, args, startedAt: started, finishedAt: new Date().toISOString(),
      ms: Date.now() - t0, credits: creditsOf(data), ok: true, error: null, raw: data };
    fs.writeFileSync(path.join(__dirname, file), JSON.stringify(rec, null, 2));
    return rec;
  } catch (e) {
    const rec = { tool, args, startedAt: started, finishedAt: new Date().toISOString(),
      ms: Date.now() - t0, credits: 0, ok: false, error: e.message, raw: null };
    fs.writeFileSync(path.join(__dirname, file), JSON.stringify(rec, null, 2));
    return rec;
  }
}

(async () => {
  const info = await call('get_asin_info', { asins: [ASIN], country: COUNTRY },
    '获取该 ASIN 的商品基础信息，用于 MCP 能力测试', 'raw_get_asin_info.json');
  const trends = await call('get_asin_info_trends',
    { asin: ASIN, start_date: START, end_date: END, country: COUNTRY },
    '获取该 ASIN 最近30天每日价格与优惠字段，用于 MCP 能力测试', 'raw_get_asin_info_trends_30d.json');
  console.log(JSON.stringify({
    info: { ok: info.ok, credits: info.credits, ms: info.ms, error: info.error },
    trends: { ok: trends.ok, credits: trends.credits, ms: trends.ms, error: trends.error },
    totalCredits: info.credits + trends.credits
  }, null, 2));
})().catch(e => { console.error('执行失败:', e.stack); process.exit(1); });
