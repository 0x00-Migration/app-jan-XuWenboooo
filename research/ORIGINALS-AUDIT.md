# 原创功能固定版本对照

对照版本为 Jan 0.8.8，提交 49a84bdeaebdfc0f36c00f252eb638f516a48432。对应本地完整归档由 upstream/verified-source.json 固定，最终实测以安装包和来宾记录为准。

| 功能 | 已阅读的上游业务路径 | 本候选的新增行为和独立预期 |
| --- | --- | --- |
| 模型完整性回执 | web-app/src/routes/hub/index.tsx、详情页 routes/hub/$modelId.tsx、extensions/llamacpp-extension/src/index.ts。记录了 Hub 模型发现、来源和下载或加载操作。 | 从已安装的实际 GGUF 流式计算 SHA‑256，回显与 Qwen 固定发布的摘要是否一致。独立检查已知正确模型及受损测试文件。 |
| 对话草稿预算 | web-app/src/containers/ChatInput.tsx、web-app/src/containers/ParametersSection.tsx 和 web-app/src/lib/predefinedParams.ts。上游在聊天时提交消息并设置上下文和输出参数。 | 发送前调用当前引擎的应用聊天模板与原生分词，显示包含聊天历史的输入计数和扣除输出额度的剩余窗口。用同一会话的不同草稿估算并核对两个输入计数。 |
| 双温度试验 | web-app/src/containers/ParametersSection.tsx 与 web-app/src/lib/predefinedParams.ts。上游控制当前模型或聊天的单组参数。 | 同一 prompt、种子、输出额度实跑两个温度，分别呈现正文和用量，核对现有会话和设置未被写入。 |
| 脱敏副本 | web-app/src/hooks/useThreadManagement.ts、web-app/src/routes/threads/$threadId.tsx 与 web-app/src/lib/coworkExport.ts。上游会话管理与复制、导出各有自己的路径。 | 预览一个显式遮蔽邮箱和用户指定文字的副本，供审阅后复制。核对副本遮蔽与原始 SQLite 会话内容共存。 |

原创判断基于上表主要交互路径。原始结果须保留实际界面动作、结果值、包摘要和独立复测，竞赛是否采纳由评测决定。
