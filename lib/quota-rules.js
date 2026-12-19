/* 西柚 MCP 调用消耗规则（提取自 MCP 工具描述，与 ~/.workbuddy/mcp.json 的 _xydcQuotaInfo 一致）。
   仅作展示说明，实时额度数字一律调用 get_account_credit_quota 现场获取。 */
'use strict';

const RULES = {
  '巡检系统常用工具': {
    'get_account_credit_quota': '0 credits（查询额度免费）',
    'get_asin_info': '2 credits / ASIN（支持批量，单次最多 100 个）',
    'get_asin_bsr': '2 credits / 次（空结果仍收 2 点，查询失败不收费）',
    'get_asin_variations': '工具描述未标注具体数值',
    'get_asin_info_trends': '工具描述标注「查询范围越长消耗越高」，未给出固定数值'
  },
  '类目与关键词工具': {
    'generate_category_insight_resource': '500 credits / 次（命中已有资源也收费）',
    'search_market_insight_categories': '按返回 cost_credits 计费，无固定值',
    'get_category_sales_ranking': '5 credits / 每 5 个代表 ASIN（不足一档向上取整）',
    'get_category_new_release_ranking': '5 credits / 每 5 个代表 ASIN',
    'get_category_surging_ranking': '5 credits / 每 5 个代表 ASIN',
    'get_category_primary_asins': '5 credits / 每 5 个代表 ASIN',
    'get_primary_asin_children': '5 credits / 每 20 个子 ASIN',
    'get_category_asin_competition': '5 credits / 次',
    'get_category_brand_competition': '5 credits / 次',
    'get_category_review_analysis': '5 credits / 次',
    'get_category_seasonality': '5 credits / 次',
    'get_category_keyword_analysis': '5 credits / 次（固定，附带趋势不额外收费）',
    'get_category_keywords': '1 credit / 每 20 个关键词',
    'get_category_brand_market_size': '5 credits / 每 5 个品牌',
    'get_category_market_size_trends': '5 credits / 每 6 个月历史（近 30 天汇总不额外收费）',
    'get_category_new_release_opportunity_trends': '5 credits / 每 6 个月趋势',
    'get_category_price_segment_trends': '5 credits / 三个价格带合计每 6 个不同月份',
    'get_category_brand_sales_trends': 'ceil((最大历史月份数+1)/6) × 请求品牌数 × 2 credits',
    'translate_keywords': '2 credits / 次（单次最多 100 词，重复输入计入）'
  }
};

const NOTE = '一次调用只扣周月额度或某一个额度包，不拆分；额度基于已入账消耗，近期调用可能尚未完成扣费。工具描述未标注具体数值的，以返回体 cost_credits 为准。';

module.exports = { RULES, NOTE };
