---
name: competitor-price-monitor
parent: amazon-competitive-market-monitor
description: 比较同一 ASIN 相邻两次真实快照，按用户阈值识别售价、会员价、到手价变化
version: 1.0.0
---

# 价格监控

## 输入

- groupId

## 输出

- events[]

## 执行步骤

1. 读取两次有效快照
2. 重算价格差与百分比
3. 解析 Coupon 与会员价
4. 匹配价格规则阈值
5. 写入价格事件与影响分析

## 调用工具

- 无外部工具（本地确定性计算）

## 异常处理

任一快照价格缺失则跳过比较，不推断。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: priceMonitor`，通过 `monitor.skill.run` 调用（skill=competitor-price-monitor）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。