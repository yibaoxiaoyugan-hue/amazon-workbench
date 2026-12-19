---
name: competitive-impact-analysis
parent: amazon-competitive-market-monitor
description: 把竞品变化与当前监控组的自家产品关联，输出事实/计算/推测与风险等级
version: 1.0.0
---

# 竞争影响分析

## 输入

- eventId

## 输出

- impact

## 执行步骤

1. 读取事件与双方快照
2. 校验自家数据可用性
3. 计算价差与到手价
4. 判断风险等级
5. 输出缺失数据与观察指标

## 调用工具

- 无外部工具（本地确定性计算）

## 异常处理

缺少自家销量/转化/广告数据时只做潜在影响判断。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: impactAnalysis`，通过 `monitor.skill.run` 调用（skill=competitive-impact-analysis）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。