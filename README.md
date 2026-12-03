# Jan for Dopame OS

离线桌面移植版 `0.8.8-dopame.2`。固定上游是 Menlo Research 的 Jan 0.8.8，提交 `49a84bdeaebdfc0f36c00f252eb638f516a48432`。应用包内是 Qwen2.5‑0.5B‑Instruct Q4_K_M 和 Linux x86_64 CPU 版 llama.cpp。GGUF 内含分词器和聊天模板，模型推理使用 Bun 启动的同包服务。应用运行没有额外现场服务。

## 安装

在 Dopame OS x86_64 的普通桌面用户会话下执行，然后从桌面「应用」搜索 **Jan**。CPU 需要 AVX2、FMA、F16C。安装器验证所有文件并保存稳定的版本目录。界面升级或重启沿用原应用数据目录。

```sh
tar -xzf jan-offline-0.8.8-dopame.2-linux-x86_64.tar.gz
sh jan-offline/install.sh
```

## 构建

在 Linux x86_64 使用官方 acdev **1.2.3**、Bun 1.4.5、Python 3.11 及更高版本。若 acdev 安装在非默认目录，用 `JAN_ACDEV_BIN_DIR` 指定包含命令的目录。

```sh
bash scripts/build.sh
bun test backend/unit.test.ts
(cd dist && sha256sum -c jan-offline-0.8.8-dopame.2-linux-x86_64.tar.gz.sha256)
```

构建核对 Git 树中直接复用的 21 个上游文件，使用 Bun 锁文件构建前端，由 acdev 产出桌面清单和后端，再加入安装材料。模型在完整源码交付中已包含。只从 Git 获取的工作树在构建时获取固定模型版本并校验 SHA‑256。已有缓存可通过 `JAN_PAYLOAD_CACHE` 提供与 payload 相同结构的目录。引擎对应源码、固定版本和重编方式见 engine/。Jan 和 Qwen 模型使用 Apache‑2.0，llama.cpp 使用 MIT，并随包分发各自署名与第三方许可。

## 核心四项和总管语义操作

1. 用应用列表的 **Jan** 打开应用，点击 **Model Hub**。找到 **Qwen2.5-0.5B-Instruct Q4_K_M**，点击 **Load**，等状态显示 **loaded**。
2. 点击 **New Chat**，在 **Message Jan** 输入足够长的请求，通过 **Send message** 发送。在 **Response complete** 前阅读至少两次正文增长。
3. 新建两个会话。打开 **Actions for …**，用 **Rename** 提交一个新标题，用 **Delete** 和确认对话框删除另一个。退出并从应用列表打开，核对保留者的名称、消息以及另一条不在列表中。
4. 在 **Sampling parameters** 面板设置 **Temperature** 和 **Max output tokens**，点 **Save**。用相同提示和温度分别测试 96 和 4 的上限。引擎返回的槽参数和实际 token 用量保存在应用数据目录的 `jan/backend.jsonl`。在两遍验收之间保留来宾、账号、应用安装和数据，第二遍先读回第一遍保留的聊天及参数并继续对话。

界面的加载、生成、停止、保存和错误均有可访问状态。以上路径面向 Dopame 总管语义操作。可复现的桌面验收驱动是 `validation/formal.py`，官方动作与总管实测分别留下原始记录。

## 官方 actions

| SDK 动作 | 输入及返回 | 核心覆盖 |
| --- | --- | --- |
| `load_model` | 输入 `modelId: "qwen-offline"`。返回真实 ready 状态。 | J1 |
| `send_message` | 输入会话 ID 和消息。返回真实流式进度计数及已保存回复，支持取消。 | J2 |
| `create_conversation`、`rename_conversation` | 输入标题或会话 ID 与标题，返回原生存储的会话 ID、标题。 | J3 |
| `set_sampling` | 输入 `temperature` 和 `max_tokens`，保存供下一次生成使用。 | J4 |

在支持动作的 Dopame 会话中，用 `acdev action jan-offline load_model '{"modelId":"qwen-offline"}' --session vm` 验证官方入口。官方桌面模块暂时不可用时，Jan 的四项界面流程仍然可运行。

## 原创功能

从 **Local Model Tools** 进入。用 `upstream/official-tree-49a84bd.json` 固定比对版本，分别复核模型管理、聊天请求、参数控制与会话分享路径。

| 功能 | 使用和验法 |
| --- | --- |
| 随包模型 SHA‑256 回执 | 点击 **Verify SHA-256**，读取安装文件的字节数、哈希和是否匹配。对比 Qwen 公布的固定 LFS SHA‑256。 |
| 发送前上下文预算 | 在已加载模型后，输入两份长度不同的草稿，比较本机模型实际分词数、当前采样参数留出的输出额度及 4096 窗口余量。 |
| 同提示双温度试验 | 用机器人发现花园的提示，对比 0 与 1.8。固定种子 777 与 32 token 上限，原会话及参数保持原值。 |
| 脱敏副本 | 打开含合成邮箱和私密文本的会话，在工具页输入要替换的文字并预览。核对邮箱和指定字串被遮蔽、所有原始消息仍在原会话中。 |

## 迁移改动与 AI 使用

React 组件、AI SDK 聊天状态、Markdown 和 Jan 顶层流程继续使用固定上游。原 Tauri 模型管理、推理和会话宿主改为私有 Bun 后端、Unix socket 上的 llama.cpp 和 SQLite。适配文件逐项对应见 frontend/README.md 和 backend/MODULE_MAPPING.md。

使用 OpenAI Codex 辅助阅读上游、编写迁移与新增功能、编排构建和测试、整理证据。旧稳定线曾使用 Astra 和 Sol，正式候选使用 Sol。随包 Qwen 负责离线生成，所有验收生成来自实际模型进程。验收使用合成提示和合成会话。

