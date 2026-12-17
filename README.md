# Support Relay · 文档能打开，为什么搜不到？

[用三页 PDF 试一次](https://aaadam-983.github.io/support-relay/) · [查看 OCR 漏检](https://aaadam-983.github.io/support-relay/#bench) · [118 条反馈索引](https://aaadam-983.github.io/support-relay/#evidence) · [旧版客服沙盒](SANDBOX.md)

在知识库问答中，用户能看见扫描件上的字，检索器可能一个字也没收到。这个工具把排查提前到入库前。先看哪一页缺字，对照原件修正，再验证刚才搜不到的词。它是独立的浏览器原型，未接入 Cherry Studio，也不需要发送文件到大模型服务。

## 先试第二页

打开示例，左边能看到取件码 **ORBIT-42**，右边的提取结果却为空。点击「本页识别 OCR」，核对识别出的取件码，再点「保存并复查」。同一个关键词会从 0 页变为命中第 2 页。撤销后回到 0 页。

右上角可导出交接单，只包含页码、字符计数、状态、命中页码与建议，不含文件名、正文和查询词。底部的 TXT 包含全文，供核对后重新入库。文件与修订仅在本次页面会话内使用，原 PDF 保持不变。单文件上限 20 MB、100 页。

## 为什么做这一步

| 公开问题 | 用户看到什么 | 对应的产品决策 |
| --- | --- | --- |
| [#19095](https://github.com/CherryHQ/cherry-studio/issues/19095) | 导入显示就绪，正文和片段为空 | 按页显示可提取字符，主动定位第一处异常 |
| [#24551](https://github.com/CherryHQ/cherry-studio/issues/24551) | 扫描文档明确报无可索引文字 | 提供单页识别、人工核对和同词复查 |
| [#24605](https://github.com/CherryHQ/cherry-studio/issues/24605) | 短中文词检索失败 | 若原文能命中，转查索引、分词和检索范围 |

在 [6–8 月](https://github.com/CherryHQ/cherry-studio/issues?q=is%3Aissue%20label%3Arag%20created%3A2026-06-01..2026-08-31) 和 [9–11 月](https://github.com/CherryHQ/cherry-studio/issues?q=is%3Aissue%20label%3Arag%20created%3A2026-09-01..2026-11-30) 两批公开搜索结果中，保留了 61 + 57 个议题编号。快照于 2026-12-17 整理，原标签可能变化。根据标题和必要的上下文，用 AI 辅助归纳中文摘要并为每条选择主要环节。 [快照](docs/reports.json) 不收录作者、日志和原始附件。

来源与管理 26 条，会话与调用 25 条，解析与切块 18 条，嵌入与建库 18 条，检索与重排 12 条，引用与阅读 10 条，其他或待判 9 条。条数包括需求、重复议题和内部任务。选择解析问题的理由是它能在用户本地独立复现，能借助原件验证修复结果。数量最多的来源管理问题往往涉及具体应用的同步或存储权限。

## 识别出了文字，仍然可能搜不到

将 18 条解析类摘要用微软雅黑分别排成 14 px 和 28 px 的单行黑白图片。每条指定一个中文检索词，固定字号后分别运行两种 Tesseract 配置。判定标准和网页相同，忽略空白和大小写，规范全半角后检查目标词是否出现。

| 语言包 | 14 px | 28 px |
| --- | ---: | ---: |
| 英文优先的中英混合 | 14 / 18 | 16 / 18 |
| 简体中文单语 | 16 / 18 | 17 / 18 |

例如 #24551 的「扫描」在 14 px 下被两种模式都识别成了「扫摘」。#24031 放大后中文模式仍把「引擎」读成了「引丈」。因此用户可以切换语言，OCR 草稿需核对后才会进入检索。[逐例结果](docs/ocr-results.json) 包含所有成功和失败记录。

这 72 次识别来自 **18 条自制排版样本**，不是 72 份独立文件。样本未覆盖歪斜、低对比度和复杂表格，不能外推真实 OCR 准确率。字符门槛也只是排查提示。没有文字的插图可能完全正常，字数充足的页面也可能是乱码。字面检索恢复不代表向量检索或模型回答已改善。

## 复算和运行

主页面的依赖已经随站点发布，静态服务器即可使用。开发与测试使用 Node.js 24、Python 3.12、Pillow 12.1.1，排版测试默认读取 Windows 本地微软雅黑。其他系统可给脚本传入字体路径，结果可能随字体和环境变化。

```sh
python -m http.server 8080 --directory docs --bind 127.0.0.1
```

```sh
npm ci --ignore-scripts --omit=optional
node tools/vendor.mjs
python -m pip install Pillow==12.1.1
python tools/fixture.py
python tools/ocr_bench.py
node --test tests/inspect.test.mjs
```

[原版工单与审批 API](SANDBOX.md) 仍可独立运行，使用模拟工单。[来源、开源组件和许可说明](THIRD_PARTY.md)。
