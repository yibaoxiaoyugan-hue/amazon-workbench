---
name: keyword-rank-monitor
parent: amazon-competitive-market-monitor
description: 以监控组为单位记录自家与竞品在同一关键词下的自然排名变化
version: 1.0.0
---

# 关键词排名监控

## 输入

- groupId

## 输出

- ranks[]

## 执行步骤

1. 读取监控关键词
2. 调用 get_asin_keywords 取真实排名
3. 区分未进前 50 / 无排名 / 采集失败
4. 比较相邻两次排名
5. 按 10 位阈值生成事件

## 调用工具

- get_asin_keywords

## 异常处理

接口只返回出现过展示的搜索词：未返回记「未进入采集范围」，有自然位但无 totalRank 记「自然位未返回位次」，广告位（sp/sb/sbv）有 totalRank 时正常展示，任何缺失都不用 0 代替。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: keywordMonitor`，通过 `monitor.skill.run` 调用（skill=keyword-rank-monitor）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。