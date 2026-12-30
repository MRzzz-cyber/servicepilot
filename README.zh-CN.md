# ServicePilot 智能客服框架

**撤下退款政策后，客服还会承诺七天内可以退款吗？**

ServicePilot 让你用同一张工单测试知识库变更。每段政策回答都能点开原文，核对版本和生效日期。你可以临时关闭一条依据，观察哪些回答保留、哪些需要人工审核。

**[打开中文演练场](https://mrzzz-cyber.github.io/servicepilot/?lang=zh)** · [English](README.md) · [架构与接入](docs/architecture.md) · [Dify 迁移指南](docs/import.md) · [引用项目](CITATION.cff)

[![ServicePilot 中文演练场](docs/playground-zh.png)](https://mrzzz-cyber.github.io/servicepilot/?lang=zh)

## 用一条工单看清四个诉求

> 我昨天充值了会员，但是积分没有到账，现在想退款，结果发现账号也登录不上了。

1. 打开演练场，点击回复旁的数字，逐条核对扣款、积分、退款和登录的处理依据。
2. 在「引用依据」里关闭「申请退款」。七天审核条件会从回复中消失，另外三项仍能回答。过期的旧版三天规则也不会重新生效。
3. 点击「导出记录」。在本地执行 `node tools/replay.js servicepilot-run.json`，对比回答、引用及执行记录。导出文件包含输入原文，请只使用虚构数据。

## 本地运行

使用 Node.js 22 或更高版本，无需安装依赖或配置模型密钥。

```sh
git clone https://github.com/MRzzz-cyber/servicepilot.git
cd servicepilot
node server.js
```

访问 [本地演练场](http://127.0.0.1:4173/?lang=zh)。在另一个终端测试接口。

```sh
curl http://127.0.0.1:4173/api/answer \
  -H 'Content-Type: application/json' \
  -d '{"message":"帮我核对 SP-1042 的支付状态"}'
```

`answer` 表示提供了有依据的回答，`clarify` 表示需要追问，`handoff` 表示需要人工复核。转人工只生成待审核信息，不会真的提交工单。示例订单 `SP-1042` 和全部政策均为虚构。

## 从 Dify 迁移

原先的流程把问题重写、知识检索、条件分支和回答串在一起。这里将知识的有效性、检索策略和权限单独处理，支持逐步替换。

| 场景 | 实现方式 |
| --- | --- |
| 一句话涉及多个问题 | 保留原问题，匹配多个主题。可选模型能根据已取得的证据继续检索 |
| 政策过期、版本冲突 | 按生效日和失效日筛选，最高有效版本出现并列时隔离该主题 |
| 用户换了说法 | 中英文短语和词法检索没有命中时，可启用向量召回 |
| 客户要求直接退款 | 只允许只读工具，退款等变更由业务人员复核 |
| 更新知识库 | 使用 [导入工具](docs/import.md) 将 Markdown 或 Dify 分段转为待审草稿，人工校对后再启用 |

在服务端设置 `SP_ARTICLES` 指向审核完成的 JSON 数组，重启后通过 `/api/answer` 测试。自定义知识库会关闭虚构订单查询。可选模型和向量服务仅用于本地 API，详见[接入说明](docs/architecture.md)。网页始终使用内置示例，便于复现。

## 验证与引用

```sh
node --test
node tools/eval.js
node tools/build.js
```

[在线运行 30 条合成工单](https://mrzzz-cyber.github.io/servicepilot/?lang=zh#tests)，检查决策、引用主题、原文及部分订单核对结果。这些用例用于找回归问题，无法推算真实客户解决率。词法检索可能漏掉口语、否定和陌生意图，模型及向量接口也需要用自己的样本验证。

欢迎用虚构工单[贡献失败案例](CONTRIBUTING.md)。如在研究、文章或项目中使用，请参考 [CITATION.cff](CITATION.cff) 并注明版本、知识库快照与模型配置。项目使用 [MIT 许可](LICENSE)。
