---
name: competitive-strategy-recommendation
parent: amazon-competitive-market-monitor
description: 基于影响分析生成可执行的运营建议，并推荐协同助手
version: 1.0.0
---

# 运营策略建议

## 输入

- eventId

## 输出

- suggestions
- agents

## 执行步骤

1. 读取影响分析
2. 按变化类型匹配策略库
3. 排除违反平台规则的action
4. 标注需要人工授权的事项

## 调用工具

- 无外部工具（本地确定性计算）

## 异常处理

不直接建议改价；改价/广告/Listing 变更必须人工授权。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: recommend`，通过 `monitor.skill.run` 调用（skill=competitive-strategy-recommendation）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。