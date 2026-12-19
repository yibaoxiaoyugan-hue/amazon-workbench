---
name: listing-change-detection
parent: amazon-competitive-market-monitor
description: 对标题、五点、主图建立历史版本并做文本/图片差异检测
version: 1.0.0
---

# Listing 变化检测

## 输入

- groupId

## 输出

- versions
- events

## 执行步骤

1. 读取 Listing 历史版本
2. 比较标题/五点/主图
3. 生成差异事件
4. 关联竞品与自家产品
5. 生成内容层面影响分析

## 调用工具

- get_asin_info

## 异常处理

Listing 修改不直接认定为销量变化原因。

## 执行入口

`lib/monitor-center.js` / `lib/monitor-skills.js` → `impl: listingMonitor`，通过 `monitor.skill.run` 调用（skill=listing-change-detection）。

## 审核规则

- 输出必须引用真实数据与采集时间；缺失字段标注状态，不得补零。
- 涉及自家经营结果时，不得在没有自家数据的情况下断言因果。
- 推送类输出必须经过 `monitor.review` 审核。