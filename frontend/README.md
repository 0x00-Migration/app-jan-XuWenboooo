# Jan 前端迁移

此入口面向 Dopame 的 WebView 和同源 Bun 后端。保留 `janhq/jan` 固定提交 `49a84bdeaebdfc0f36c00f252eb638f516a48432` 的 React、AI SDK 与 Jan 流式会话存储、Markdown 和界面组件。完整固定源、官方 Git 树、归档校验脚本和校验输出放在 `../upstream/`。构建脚本从固定源装载组件，迁移中的适配由本目录执行。

## 构建

从源码包还原时，如 `../upstream/` 中只有已验证归档，先在 Jan 项目根目录运行 `python scripts/upstream.py`，按官方 Git 树核对并展开固定源码。

在 `frontend/` 使用 Bun 1.4.5 执行以下命令。`bun.lock` 固定了构建和运行依赖。

```powershell
bun install --frozen-lockfile --ignore-scripts
bun build.mjs
bun notices.mjs
```

如果需要在不给构建机联网的情况下重建，提前用该锁文件和目标操作系统、架构填充 Bun 安装缓存。将该缓存带入构建机，运行 `bun install --offline --frozen-lockfile --ignore-scripts --cache-dir <缓存目录>`，然后运行同样的构建脚本。`esbuild`、Rollup 和 Tailwind 的原生构建依赖按构建机平台从可选依赖安装。也可在安装依赖后用 Node.js 执行 `node build.mjs`。

`dist/index.html` 是静态启动入口，`dist/assets/` 内包含交付用的 JavaScript、CSS 与字体资源。`vite.config.mjs` 配置了相对生产资源地址，页面可由 `/app/jan-offline/index.html` 启动。当前浏览器的同源 `/api` 由 `../backend/server.ts` 服务，页面内的哈希导航适用前进、后退和刷新。聊天与采样参数依赖本地 Bun 响应，生产页面不需要 npm、Node.js 或外部 CDN。首次必须通过 Model Hub 加载本轮运行的本地 GGUF。

## 上游到迁移代码

| 核心路径 | 上游模块 | Dopame 代码与边界 |
| --- | --- | --- |
| 聊天页、编辑器和消息 | `web-app/src/routes/index.tsx`、`web-app/src/routes/threads/$threadId.tsx`、`web-app/src/containers/ChatInput.tsx`、`MessageItem.tsx` | `src/app.tsx` 和 `src/chat.tsx` 移植欢迎页、对话流、输入区、气泡和停止控件。保留 `TextareaAutosize`、Jan 按钮、Markdown 和滚动到底部组件。桌面项目、附件和 Agent 工具入口没有进入这条本地推理路径。 |
| Jan 会话状态和流事件 | `web-app/src/stores/chat-session-store.ts`、`message-queue-store.ts`、`lib/chatClose.ts`、`lib/custom-chat-transport.ts` | 复用前 3 个原文件和相同的 `@ai-sdk/react` Chat / UIMessage 状态接口。`src/custom-chat-transport.ts` 通过同源长轮询读取实际引擎增量，也兼容同源 OpenAI SSE。两种传输均生成 `start`、`text-start`、`text-delta`、`text-end`、`finish`、`error` 事件。停止通过线程 stop API 交给 Bun。 |
| 流式 Markdown | `web-app/src/containers/RenderMarkdown.tsx`、`components/MarkdownTable.tsx`、`styles/markdown.css`、`lib/utils.ts` | 直接编译模型流式文字、LaTeX、代码块、链接和表格实现，关闭宿主未提供的 HTML 预览、参考资料检索、外部图片和 Mermaid 功能。模型输出经过 Jan 的 Markdown 链接限制。 |
| 线程列表和管理 | `web-app/src/containers/ThreadList.tsx`、`containers/dialogs/{RenameThreadDialog,DeleteThreadDialog}.tsx`、`hooks/useThreads.ts`、`services/threads/default.ts` | `src/app.tsx` 移植最近会话、菜单及对话框，显示相同操作并等待后端持久化成功后更新。`src/host.ts` 将目录和桌面事件边界替换为 Bun 线程 API。 |
| Model Hub 与模型加载 | `web-app/src/routes/hub/index.tsx`、`containers/Card.tsx`、`hooks/useModelLoad.ts`、`services/models/default.ts` | `src/model-controls.tsx` 以 Jan 原 `Card`、`CardItem` 和 `formatBytes` 呈现随包模型，从 Bun 读取模型并发起加载。模型加载进程和状态由服务端维护。 |
| 采样参数 | `web-app/src/containers/SamplerPopover.tsx`、`ParametersSection.tsx`、`lib/predefinedParams.ts` | 复用 Jan `paramsSettings` 中的 `temperature`、`max_output_tokens` 定义、`Slider` 和弹出层，使用 PATCH 同源服务保存 `temperature`、`max_tokens`。Bun 发起推理时读取保存值。 |
| 主题与 UI 基础 | `web-app/src/index.css`、`components/ui/`、`web-app/public/images/jan-logo.png` | 保留上游配色、表格与代码样式、对话框、按钮、输入、菜单、弹出层、滑块和标志。系统字体替代上游桌面字体，字体就地解析。 |

`build.mjs` 列出原样编译的源文件以及对四个上游文件的适配。已安装的前端构建和运行时依赖的许可文本编入 `THIRD_PARTY_NOTICES.txt`。Jan 的标志沿用固定源码的素材，完整上游项目声明和许可证随源码保留。

## WebView 验收定位

| 操作 | `data-testid` 与状态 |
| --- | --- |
| 页面 | `chat-nav`、`models-nav` |
| 模型 | `model-card` 和 `data-model-id`，卡片内是 `model-load`。`model-status` 的 `data-state` 为 `idle`、`loading`、`ready` 或 `error` |
| 会话 | `new-chat` 新建会话。`thread-row` 有 `data-thread-id`，行内是 `thread-open` 和 `thread-menu`。菜单内是 `thread-rename` 和 `thread-delete`。对话框内是 `thread-name`、`thread-rename-confirm`、`thread-delete-confirm` |
| 对话 | `chat-input`、`send-message`、`stop-generation`。`chat-message` 有 `data-role` 和 `data-status`，内嵌的 `message-content` 只包裹可见正文 |
| 生成状态 | `generation-status` 的 `data-state` 为 `idle`、`generating`、`completed`、`stopped` 或 `failed` |
| 采样参数 | `parameters-toggle`、`setting-temperature`、`setting-max-tokens`、`settings-save`。`settings-status` 的 `data-state` 为 `idle`、`saving`、`saved` 或 `error` |
