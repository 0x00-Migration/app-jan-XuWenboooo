# Jan for Dopame OS

离线桌面移植版 `0.8.8-dopame.7.1`。源码固定在 Menlo Research 的 Jan 主线提交 `49a84bdeaebdfc0f36c00f252eb638f516a48432`，上游 `v0.8.8` 发布标签指向 `a7752d5`。应用包包含 Jan 原生模型管理程序、Linux x86_64 CPU 版 llama.cpp 和 Qwen2.5‑0.5B‑Instruct Q4_K_M。原生程序 `jan-core` 使用 Jan 上游代码解析随包 GGUF，并读写上次选择的模型。模型推理由同包 llama.cpp 提供。原生程序和推理引擎共用随包 ELF 加载器及运行库。评测镜像 `20261205T020004Z` 与 `20261205T104051Z-reexported` 使用同一个安装包和安装步骤。

## 安装

在 Dopame OS x86_64 的普通桌面用户会话下，把安装包放入空目录并在该目录执行下面两条命令。安装完成后，从桌面「应用」搜索 **Jan**。CPU 需要 AVX2、FMA、F16C。安装器验证所有文件并保存稳定的版本目录。界面升级或重启沿用原应用数据目录。

```sh
tar -xzf jan-offline-0.8.8-dopame.7.1-linux-x86_64.tar.gz
sh jan-offline/install.sh
```

若 Dopame OS 26.11 当前桌面的「应用」搜索没有找到 Jan，从左上角选择 **Dopame → 注销…**，确认 **注销**，重新登录同一账号，再从「应用」搜索 **Jan**。这一版桌面可能保留安装前的应用列表。重新登录会刷新列表，已安装的包无需再安装。

从已安装版本升级时，先关闭 Jan 的全部窗口，再用上面的两条命令安装。安装完成后按上述步骤注销并重新登录同一账号，然后从「应用」搜索 Jan。桌面会话可能缓存升级前的运行时。重开后可进入原会话，核对原正文和 Parameters 中的采样设置。

原生模型管理启动成功时，应用数据目录的 `jan/backend.jsonl` 记录 `jan_core_model_discovered`。在公开的 CES.11 `20261209-1` 镜像中，当前普通用户可在 `~/.local/share/acde/apps/jan-offline/jan/backend.jsonl` 读取这条记录。

## 构建

在 Linux x86_64 使用官方 acdev **1.2.3-ces.11**、Bun 1.4.5、Rust 和 Cargo、C 编译器、Python 3.11 及更高版本。C 编译器用于构建 Rust 核心使用的 SQLite。若 acdev 安装在非默认目录，用 `JAN_ACDEV_BIN_DIR` 指定包含命令的目录。GitHub Actions 从赛方下载地址获取 CES.11，按 `.github/ces-11.sha256` 校验安装脚本和归档，使用相同的构建入口。

```sh
bash scripts/build.sh
bun test backend/unit.test.ts backend/workbench.test.ts
(cd dist && sha256sum -c jan-offline-0.8.8-dopame.7.1-linux-x86_64.tar.gz.sha256)
```

构建核对 Git 树中直接复用的 21 个上游文件，使用 Bun 锁文件构建前端，由 acdev 产出桌面清单和后端，再加入安装材料。安装包随附 GGUF。用 Git 工作树或 Git bundle 构建时，构建脚本获取固定模型版本并校验 SHA‑256。首次构建需要获取锁定的前端依赖和 GGUF。已有模型可通过 `JAN_PAYLOAD_CACHE` 复用，缓存目录中的 `models/` 沿用 payload 的结构。引擎对应源码、固定版本和重编方式见 engine/。Jan 和 Qwen 模型使用 Apache‑2.0，llama.cpp 使用 MIT，并随包分发各自署名与第三方许可。

构建还读取固定摘要的 Ubuntu 24.04 amd64 运行库包，可通过 `JAN_NATIVE_PACKAGE_CACHE` 复用这些 deb。打包前检查两个 ELF 程序的动态库实际解析到随包目录，并运行 Rust GGUF 解析和 llama.cpp 版本探针。发行来源和许可见 [NATIVE-RUNTIME.md](licenses/NATIVE-RUNTIME.md)。

## 核心四项的桌面复验

1. 用应用列表的 **Jan** 打开应用，点击 **Model Hub**。找到 **Qwen2.5-0.5B-Instruct Q4_K_M**，点击 **Load**，等按钮显示 **Loaded**，页首模型状态显示 **loaded**。
2. 在 **Model Hub** 加载模型后，按 **New Chat → Parameters** 进入聊天页并打开参数面板。窄窗口中，**Parameters** 位于输入区左下角，以滑块图标显示，辅助名称为 **Sampling parameters**。将 **Max Output Tokens** 设为 96，点击 **Save**，确认显示 **Saved**。在 **Ask Jan anything** 输入「List the integers from 1 to 100 slowly, separated by commas. Do not add any explanation.」，通过 **Send message** 发送。在 **Response complete** 前阅读至少两次正文增长。另将上限提高到 512，点击 **Save** 并确认显示 **Saved**，发送长请求，在文字出现后点击 **Stop generation**。页面显示 **Generation stopped** 后发送新消息，核对仍能回复。
3. 新建两个会话并输入不同的标记。打开会话的 **…** 菜单，用 **Rename** 提交一个新标题，用 **Delete** 和确认对话框删除另一个。保存一项采样设置，关闭最后一个 Jan 窗口，再从应用列表打开，核对名称、消息和设置，以及被删除的会话已消失。
4. 打开 **Parameters**，设置 **Temperature** 和 **Max Output Tokens**，点 **Save**。用相同提示和温度分别测试 7 和 17 的上限。引擎返回的槽参数和实际 token 用量保存在应用数据目录的 `jan/backend.jsonl`。在 CES.11 `20261209-1` 镜像上，日志位于 `~/.local/share/acde/apps/jan-offline/jan/backend.jsonl`。按同一个 `generationId` 比对 `engine_slot_parameters` 的实收参数和 `generation_finished` 的实际用量。两遍使用同一安装和账号。第一遍退出前保存参数。完全关闭后，第二遍先在 **Model Hub** 重新 **Load** 模型，等状态就绪，再从 **Recent conversations** 打开首轮的保留会话，核对正文与保存的参数后继续生成。

界面显示加载、生成、停止、保存和错误状态。两遍桌面验收使用同一安装和普通用户账号。

## 总管界面验收

在第三方语义工具可用的 Dopame 桌面打开 **Jan**，向真实系统总管逐条提供上面的四项核心目标及合成测试数据。请总管先列出窗口，在 `app=jan-offline` 的窗口上用完整窗口引用查看具名控件，再按实际返回的元素引用点击、填写和读回。保留 `look` 和 `act` 的原始轨迹。模型状态、会话 ID、流式增量及参数可用应用日志独立核对。删除出现系统确认时，由评审现场确认指定对象。

## 官方 actions 直调

先从桌面打开 **Jan**。系统总管会在工具目录 `apps/jan-offline` 下看到应用动作并读取参数说明。逐项直接调用以下动作，再核对业务结果。Jan 推理使用随包本地模型，总管会话使用其自身配置的模型服务。

| 核心任务 | 动作与测试输入 | 可独立核验的预期结果 |
| --- | --- | --- |
| J1 看到随包的模型并加载 | `list_models` 传 `{}`，从结果取 `modelId`；`load_model` 输入该值 `qwen-offline`，再查询模型清单。 | 清单显示 Qwen2.5‑0.5B‑Instruct Q4_K_M，加载返回 `ready`，再次查询的 `loaded` 为 `true`。 |
| J2 发消息，回复流式出现 | `send_message` 向保留会话 ID 发送「What is the capital of France? Answer in one short English sentence.」，完成后用 `read_conversation` 输入同一 ID。 | 生成时有更新，回执 `updates` 至少为 2。最终回复含 Paris，读回原文和同一回复。 |
| J3 新建、重命名、删除会话 | `create_conversation` 分别新建「Jan 验收保留 R9K2」「Jan 验收待删 R9K2」。`rename_conversation` 将保留 ID 改为「Jan 验收已改名 R9K2」，先用 `read_conversation` 核实待删 ID 的标题，再用 `delete_conversation` 删除该 ID，随后分别读回两个 ID。 | 两次创建返回不同 ID，改名动作和后续查询均显示新标题。删除只作用于第二个 ID，返回 `deleted: true`，随后查询该 ID 报不存在。保留会话的正文仍在。 |
| J4 调整温度等参数后生效 | `apps/jan-offline/set_sampling` 设置 `{"temperature":0.31,"max_tokens":17}`，再用 `apps/jan-offline/send_message` 在保留 ID 发送「List ten fruits in English and give one sentence about each.」。 | `apps/jan-offline/read_conversation` 读回 0.31 和 17。应用数据目录里的 `jan/backend.jsonl` 中，同一次生成的引擎槽实收温度约为 0.31、上限 17，长回复在上限达到时以 `length` 结束。 |

先把下面这段任务交给总管。重复验收时使用新的标题后缀。后续只传本次创建时返回的真实 ID。

若总管报告找不到工具目录，可在新对话中先让它用 `{"action":"list","path":"apps/jan-offline"}` 发现工具。调用示例为 `{"action":"call","name":"apps/jan-offline/list_models","arguments":{}}`，工具全名在外层，业务参数在 `arguments` 中。

> Jan 已从桌面打开。请用 Jan 的官方工具，找出并加载随包模型。新建「Jan 验收保留 R9K2」和「Jan 验收待删 R9K2」，把两个会话 ID 告诉我。向保留会话发送「What is the capital of France? Answer in one short English sentence.」，记录流式更新次数，并从同一会话读回问句和回答。把保留会话改名为「Jan 验收已改名 R9K2」。根据真实 ID 核实另一个会话标题，删除它，再按原 ID 核实已不存在。将温度设为 0.31、最大输出设为 17 个 token，在保留会话发「List ten fruits in English and give one sentence about each.」，读回保留会话和保存的参数。请汇报各步真实结果。

删除为永久操作，只对本轮创建的待删 ID 执行。若系统显示确认请求，由评测员按该 ID 核对后处理。做持久性验收时，评测员彻底关闭 Jan 的最后一个窗口，再从桌面打开，随后让总管查询同一对 ID，核对保留会话的标题、两轮消息、0.31 与 17，以及待删 ID 继续报不存在。最终应同时保留总管回执和引擎日志。

可在 acdev 1.2.3 的应用开发会话中自测动作。

```sh
acdev action jan-offline list_models '{}'
acdev action jan-offline load_model '{"modelId":"qwen-offline"}'
```

在已安装应用的 Dopame 来宾，通过 acdev 1.2.3 的会话管理器直调。同一条命令使用实际来宾会话，可独立复核总管回执。

```sh
acdev call manager apps.operate '{"app":"jan-offline","action":"list_models","args":{}}' --session vm
```

## 原创功能

从 **Local Model Tools** 进入。用提交源码中的 `upstream/official-tree-49a84bd.json` 固定比对版本，分别复核模型管理、聊天请求、参数控制与会话分享路径。

| 功能 | 使用和验法 |
| --- | --- |
| 随包模型 SHA‑256 回执 | 点击 **Verify SHA-256**，读取安装文件的字节数、哈希和是否匹配。对比 Qwen 公布的固定 LFS SHA‑256。 |
| 发送前上下文预算 | 在已加载模型后，输入两份长度不同的草稿，比较本机模型实际分词数、当前采样参数留出的输出额度及 4096 窗口余量。 |
| 同提示双温度试验 | 用机器人发现花园的提示，对比 0 与 1.8。固定种子 777 与 32 token 上限，原会话及参数保持原值。 |
| 脱敏副本 | 打开含合成邮箱和私密文本的会话，在工具页输入要替换的文字并预览。核对邮箱和指定字串被遮蔽、所有原始消息仍在原会话中。 |

## 迁移改动与 AI 使用

React 组件、AI SDK 聊天状态、Markdown 和 Jan 顶层流程继续使用固定上游。私有 Bun 后端承接 Tauri IPC，并启动包内 `jan-core` 和 Unix socket 上的 llama.cpp。`jan-core` 的固定上游源码、构建依赖锁定和许可证在 `rust-core/`。升级继续使用原 `jan.sqlite3`，其中保存会话、消息、采样设置和上次选择的模型。适配细节见 `frontend/README.md` 和 `backend/MODULE_MAPPING.md`。

当 12 月 3 日官方镜像的应用运行环境缺少默认 ELF 加载器时，Jan 使用镜像已挂载的系统加载器启动同包引擎。镜像单独挂载持久存储时，Jan 将数据写入其 `~/.local/share/acde/storage/app-jan-offline/jan` 子目录。

使用 OpenAI Codex 辅助阅读上游、编写迁移与新增功能、编排构建和测试、整理证据。旧稳定线曾使用 Astra 和 Sol，正式候选使用 Sol。随包 Qwen 负责离线生成，所有验收生成来自实际模型进程。验收使用合成提示和合成会话。

