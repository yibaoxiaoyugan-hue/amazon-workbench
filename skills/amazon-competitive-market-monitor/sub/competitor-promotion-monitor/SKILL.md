---
name: competitor-promotion-monitor
parent: amazon-competitive-market-monitor
description: 识别 Coupon、会员价、Deal 活动的新增、取消与变化
version: 1.0.0
---

# 促销监控

## 输入

- groupId

## 输出

- events[]

## 执行步骤

1. 读取促销历史
2. 比较 Coupon 列表与 Deal 文本
3. 校验 Coupon 金额/比例可解析性
4. 按规则生成促销事件

## 调用工具

- 无外部工具（本地确定性计算）

## 异常处理

解析不了的 Coupon 文案标记「无法解析」，不猜测折扣力度。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: promotionMonitor`，通过 `monitor.skill.run` 调用（skill=competitor-promotion-monitor）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。