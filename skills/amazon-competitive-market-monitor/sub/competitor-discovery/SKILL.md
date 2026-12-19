---
name: competitor-discovery
parent: amazon-competitive-market-monitor
description: 围绕自家产品所在类目发现潜在竞品，给出相关度、价格、卖点与推荐理由，经用户确认后加入监控组
version: 1.0.0
---

# 潜在竞品发现

## 输入

- groupId

## 输出

- candidates[]

## 执行步骤

1. 读取监控组与自家产品类目 ID
2. 检查站点是否被类目榜单接口支持
3. 调用类目榜单接口取候选 ASIN
4. 逐一补充价格/品牌/评分
5. 计算与自家产品的相关度
6. 写入候选列表等待人工确认

## 调用工具

- get_category_new_release_ranking
- get_category_primary_asins
- get_asin_info

## 异常处理

类目接口仅支持 US/CA/MX/BR/UK/DE/FR/IT/ES；日本站不支持时明确返回「数据源不支持」，候选为空，不生成假竞品。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: discover`，通过 `monitor.skill.run` 调用（skill=competitor-discovery）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。