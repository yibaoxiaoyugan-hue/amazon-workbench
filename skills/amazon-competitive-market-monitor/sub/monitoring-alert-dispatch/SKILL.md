---
name: monitoring-alert-dispatch
parent: amazon-competitive-market-monitor
description: 按规则与渠道推送消息卡片；办公软件未连接时只记录未推送原因
version: 1.0.0
---

# 提醒及消息推送

## 输入

- notificationId

## 输出

- status

## 执行步骤

1. 读取通知与卡片
2. 检查渠道连接状态
3. 站内消息直接送达
4. 外部渠道未连接时记录未推送
5. 记录尝试次数与失败原因

## 调用工具

- 无外部工具（本地确定性计算）

## 异常处理

绝不伪造发送成功。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: dispatch`，通过 `monitor.skill.run` 调用（skill=monitoring-alert-dispatch）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。