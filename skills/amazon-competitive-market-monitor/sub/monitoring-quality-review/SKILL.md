---
name: monitoring-quality-review
parent: amazon-competitive-market-monitor
description: 推送前校验 ASIN、站点、币种、快照有效性、价格计算、规则触发、重复、免打扰与措辞
version: 1.0.0
---

# 监控结果审核

## 输入

- eventId

## 输出

- checks
- blocking

## 执行步骤

1. 数据审核
2. AI 分析审核
3. 消息审核
4. 输出阻塞项与修正建议

## 调用工具

- 无外部工具（本地确定性计算）

## 异常处理

审核未通过时阻止推送，并记录失败原因。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: review`，通过 `monitor.skill.run` 调用（skill=monitoring-quality-review）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。