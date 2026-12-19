---
name: review-voc-analysis
parent: amazon-competitive-market-monitor
description: 统计评分与评论数量趋势；评论明细未接入时明确说明，不虚构评论内容
version: 1.0.0
---

# 评论及消费者需求分析

## 输入

- groupId

## 输出

- voc

## 执行步骤

1. 读取各 ASIN 快照中的评分与评论数
2. 计算变化
3. 检查评论明细数据源
4. 输出可分析的结论与数据缺口

## 调用工具

- 无外部工具（本地确定性计算）

## 异常处理

评论明细未接入时只输出统计，不生成痛点、购买原因等文本结论。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: vocAnalysis`，通过 `monitor.skill.run` 调用（skill=review-voc-analysis）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。