---
name: market-new-product-radar
parent: amazon-competitive-market-monitor
description: 监控类目新品榜，发现高相关度新品；站点或类目接口不支持时明确返回
version: 1.0.0
---

# 市场新品发现

## 输入

- groupId

## 输出

- candidates[]

## 执行步骤

1. 读取自家产品类目 ID
2. 校验站点支持范围
3. 调用类目新品榜
4. 按价格带/卖点计算相关度
5. 写入候选

## 调用工具

- get_category_new_release_ranking

## 异常处理

日本站不在类目榜单支持范围内，返回「数据源不支持」，不生成候选。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: marketRadar`，通过 `monitor.skill.run` 调用（skill=market-new-product-radar）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。