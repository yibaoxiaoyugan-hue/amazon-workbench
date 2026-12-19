---
name: market-intelligence-report
parent: amazon-competitive-market-monitor
description: 生成监控组维度的 Markdown 报告，引用真实快照与事件
version: 1.0.0
---

# 市场情报报告

## 输入

- groupId

## 输出

- markdown

## 执行步骤

1. 读取监控范围与快照
2. 汇总价格促销
3. 附上事件与影响分析
4. 标注数据缺口

## 调用工具

- 无外部工具（本地确定性计算）

## 异常处理

无数据时输出空报告说明，不填示例数字。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: report`，通过 `monitor.skill.run` 调用（skill=market-intelligence-report）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。