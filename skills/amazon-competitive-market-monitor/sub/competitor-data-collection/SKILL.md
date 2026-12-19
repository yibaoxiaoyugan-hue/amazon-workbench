---
name: competitor-data-collection
parent: amazon-competitive-market-monitor
description: 按监控组采集自家产品与竞品的价格、促销、BSR、评分、Listing 字段，写入标准化快照
version: 1.0.0
---

# 竞品数据采集

## 输入

- groupId
- level
- force

## 输出

- run
- snapshots

## 执行步骤

1. 读取监控组与竞品关联
2. 检查西柚 MCP 可用性
3. 逐 ASIN 调用 get_asin_info / get_asin_bsr / get_asin_info_trends
4. 标准化字段并标注状态
5. 写入快照、价格历史、Listing 版本
6. 记录 credits、失败原因与复用情况

## 调用工具

- get_asin_info
- get_asin_bsr
- get_asin_info_trends

## 异常处理

单个 ASIN 采集失败只记录失败，不生成任何变化事件，也不把失败当作下架。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: collect`，通过 `monitor.skill.run` 调用（skill=competitor-data-collection）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。