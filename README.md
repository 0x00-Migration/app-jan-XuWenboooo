# Jan for Dopame OS

离线桌面移植版 `0.8.8-dopame.4`。固定上游是 Menlo Research 的 Jan 0.8.8，提交 `49a84bdeaebdfc0f36c00f252eb638f516a48432`。应用包内是 Qwen2.5‑0.5B‑Instruct Q4_K_M 和 Linux x86_64 CPU 版 llama.cpp。GGUF 内含分词器和聊天模板，模型推理使用 Bun 启动的同包服务。应用运行没有额外现场服务。

## 安装

在 Dopame OS x86_64 的普通桌面用户会话下执行，然后从桌面「应用」搜索 **Jan**。CPU 需要 AVX2、FMA、F16C。安装器验证所有文件并保存稳定的版本目录。界面升级或重启沿用原应用数据目录。

```sh
tar -xzf jan-offline-0.8.8-dopame.4-linux-x86_64.tar.gz
sh jan-offline/install.sh
```

若 Dopame OS 26.11 当前桌面的「应用」搜索没有找到 Jan，从左上角选择 **Dopame → 注销…**，确认 **注销**，重新登录同一账号，再从「应用」搜索 **Jan**。这一版桌面可能保留安装前的应用列表。重新登录会刷新列表，已安装的包无需再安装。

## 构建

在 Linux x86_64 使用官方 acdev **1.2.3**、Bun 1.4.5、Python 3.11 及更高版本。若 acdev 安装在非默认目录，用 `JAN_ACDEV_BIN_DIR` 指定包含命令的目录。

```sh
bash scripts/build.sh
bun test backend/unit.test.ts
(cd dist && sha256sum -c jan-offline-0.8.8-dopame.4-linux-x86_64.tar.gz.sha256)
```

构建核对 Git 树中直接复用的 21 个上游文件，使用 Bun 锁文件构建前端，由 acdev 产出桌面清单和后端，再加入安装材料。安装包随附 GGUF。用 Git 工作树或 Git bundle 构建时，构建脚本获取固定模型版本并校验 SHA‑256。已有模型可通过 `JAN_PAYLOAD_CACHE` 复用，缓存目录沿用 payload 的结构。引擎对应源码、固定版本和重编方式见 engine/。Jan 和 Qwen 模型使用 Apache‑2.0，llama.cpp 使用 MIT，并随包分发各自署名与第三方许可。

## 核心四项和总管语义操作

1. 用应用列表的 **Jan** 打开应用，点击 **Model Hub**。找到 **Qwen2.5-0.5B-Instruct Q4_K_M**，点击 **Load**，等状态显示 **loaded**。
2. 在 **Model Hub** 加载模型后，按 **New Chat → Parameters** 进入聊天页并打开参数面板。将 **Max Output Tokens** 设为 96，点击 **Save**，确认显示 **Saved**。在 **Ask Jan anything** 输入足够长的请求，通过 **Send message** 发送。在 **Response complete** 前阅读至少两次正文增长。另将上限提高到 512，点击 **Save** 并确认显示 **Saved**，发送长请求，在文字出现后点击 **Stop generation**。页面显示 **Generation stopped** 后发送新消息，核对仍能回复。
3. 新建两个会话并输入不同的标记。打开会话的 **…** 菜单，用 **Rename** 提交一个新标题，用 **Delete** 和确认对话框删除另一个。保存一项采样设置，关闭最后一个 Jan 窗口，再从应用列表打开，核对名称、消息和设置，以及被删除的会话已消失。
4. 打开 **Parameters**，设置 **Temperature** 和 **Max Output Tokens**，点 **Save**。用相同提示和温度分别测试 7 和 17 的上限。引擎返回的槽参数和实际 token 用量保存在应用数据目录的 `jan/backend.jsonl`。两遍使用同一安装和账号，第二遍先在保留的会话继续生成，并核对第一遍保存的参数。

界面的加载、生成、停止、保存和错误均有可访问状态。以上路径面向 Dopame 总管语义操作。官方动作和总管运行的原始记录随验收证据交付。

## 官方 actions

| SDK 动作 | 输入及返回 | 核心覆盖 |
| --- | --- | --- |
| `load_model` | 输入 `modelId: "qwen-offline"`。返回真实 ready 状态。 | J1 |
| `send_message` | 输入会话 ID 和消息。返回真实流式进度计数及已保存回复，支持取消。 | J2 |
| `create_conversation`、`rename_conversation` | 输入标题或会话 ID 与标题，返回原生存储的会话 ID、标题。 | J3 |
| `set_sampling` | 输入 `temperature` 和 `max_tokens`，保存供下一次生成使用。 | J4 |

在支持动作的 Dopame 会话中，用 `acdev action jan-offline load_model '{"modelId":"qwen-offline"}' --session vm` 验证官方入口。

在 12 月 3 日镜像的实测会话中，确认来宾 HTTPS 连通后，总管在纯文本对照中仍报通用错误。这次未进入总管打开 Jan 的阶段。Jan 的离线界面验收直接从系统桌面打开应用。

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

当 12 月 3 日官方镜像的应用运行环境缺少默认 ELF 加载器时，Jan 使用镜像已挂载的系统加载器启动同包引擎。镜像单独挂载持久存储时，Jan 将数据写入其 `~/.local/share/acde/storage/app-jan-offline/jan` 子目录。

使用 OpenAI Codex 辅助阅读上游、编写迁移与新增功能、编排构建和测试、整理证据。旧稳定线曾使用 Astra 和 Sol，正式候选使用 Sol。随包 Qwen 负责离线生成，所有验收生成来自实际模型进程。验收使用合成提示和合成会话。

