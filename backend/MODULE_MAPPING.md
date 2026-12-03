# Jan 后端迁移对照

基线为 janhq/jan `49a84bdeaebdfc0f36c00f252eb638f516a48432`。网页宿主适配层将同源 API 的会话、模型和流式状态映射回 Jan 的 React 与 AI SDK 状态。

| 功能 | 固定上游入口 | Dopame 实现 |
| --- | --- | --- |
| 模型发现及加载 | `extensions/llamacpp-extension/src/index.ts`、`src-tauri/plugins/tauri-plugin-llamacpp/guest-js/index.ts`、`src-tauri/plugins/tauri-plugin-llamacpp/src/gguf/commands.rs`、`src-tauri/plugins/tauri-plugin-llamacpp/src/engine/{commands,worker,slots}.rs` | `engine.ts` 从包内 `payload/models` 读取 GGUF 文件头，经本地进程加载后用原生健康接口、模型列表和诊断槽确认可用。对渲染层提供 `/api/models`、`/api/models/load`。 |
| 文本对话、增量和中止 | `web-app/src/lib/custom-chat-transport.ts`、`web-app/src/stores/chat-session-store.ts`、`core/src/types/inference/{inferenceEntity,inferenceEvent}.ts` | `app.ts` 将 `role` 与 `content` 历史提交给原生 `/v1/chat/completions`，`sse.ts` 拆包。`generation-stream.ts` 接到真实帧即唤醒等待中的客户端。自然结束保留引擎终态帧，停止取消本地请求并保存已收到的内容。渲染层将 OpenAI 增量帧转换为 Jan 使用的 AI SDK 事件。 |
| 会话和消息持久化 | `web-app/src/services/threads/default.ts`、`core/src/types/thread/threadEntity.ts`、`core/src/types/message/messageEntity.ts`、`src-tauri/src/core/threads/{commands,db}.rs` | `store.ts` 使用 Bun SQLite 持久化线程、消息状态及模型关联。API 的毫秒 `createdAt`、`updatedAt` 对应 Jan 的 `created`、`updated`，`modelId` 对应 Jan 的本地 `assistants[].model.id`。创建、更新、删除对应原服务操作，删除线程级联清理所属消息。 |
| 推理参数 | `web-app/src/lib/predefinedParams.ts`、`web-app/src/lib/custom-chat-transport.ts`、`src-tauri/src/core/app/settings_store.rs` | `domain.ts` 校验参数。`app.ts` 合并持久设置与单次覆盖值。`engine.ts` 提交原生参数并从 `/slots` 回读。 |
| 应用后端入口 | Jan 桌面宿主提供 JavaScript 到 Rust 插件的进程间调用 | `server.ts` 导出 Fetch 应用，Dopame 运行时接管应用 Unix socket。推理进程另使用权限为 `0700` 的临时目录和原生 Unix socket。 |

## V2、V3 运行组件

- `DOPAME_MIGRATION_LAB_V3_WORK/adapters/process-session.mjs` 随后端保留，`engine.ts` 调用 `openProcess()` 启动并结束引擎，`app.ts` 调用 `withAbort()` 处理等待模型加载时的停止。Jan 给 `openProcess()` 增加文件描述符参数，使两路原生日志能直接写到应用数据目录。
- `DOPAME_MIGRATION_LAB_V2_RELEASE/templates/T04-native-server/server.ts` 的短私有 Unix socket 路径、原生健康探测、启动失败清理和退出回收沿用于 `engine.ts`，具体健康协议改为 llama-server 原生接口。
- `DOPAME_MIGRATION_LAB_V3_WORK/probes/runtime-probe/server.ts` 的 `Response`、`ReadableStream`、`data:` 帧和取消回调沿用于 `sse.ts` 的 `outgoingSse()`。Jan 让 `start()` 同步返回，在后台泵送原生增量并保留终态。
- `DOPAME_MIGRATION_LAB_V2_RELEASE/templates/T05-sqlite/server.ts` 的应用数据路径、Bun SQLite、WAL、忙等待和初始化失败时关闭连接沿用于 `store.ts`。Jan 增加会话事务、外键级联和中断消息恢复。

## 渲染进程实时读取

`POST /api/threads/<thread>/chat?transport=poll` 返回 `202` 和 `{generationId,cursor:0}`，生成继续在后端执行。`GET /api/threads/<thread>/chat/<generationId>?cursor=<cursor>` 在收到真实的新帧时立即返回，最长等待 8 秒。读取端以响应的 `cursor` 继续，连接重试可使用同一游标。一次响应送出最多 48 帧。此前使用的 SSE 入口依旧接受无 `transport` 的 POST 请求。

每次生成在内存中最多保留 4096 帧和 3 MiB。已结束的记录按数量及五分钟期限回收，删除会话会同时移除该会话的实时记录。已完成的回答始终可从会话接口读回。长轮询客户端断开只结束该读请求。用户点击停止后，同一个 `/stop` 路由中止原生推理并持久化部分答复。

## 运行证据

`$ACDE_APP_DATA/jan/` 中的 `jan.sqlite3` 保存会话、消息和设置。`backend.jsonl` 以 `launchId` 区分后端启动，以 `generationId` 串联同次生成。`model_ready` 记录加载用时和 `/proc` 提供的进程峰值常驻内存。`generation_dispatch.settings` 是发送给引擎的值，`engine_slot_parameters.params` 是原生诊断槽的回读值。`engine_chunk` 保存每帧的读取序号、时间、字符数和原生 completion id。`generation_finished` 保存首个文本增量的延时、结束状态、使用量和原生推理时间。`llama-server.log` 保存推理进程自己的日志。

在 Linux x86-64 的应用源码根执行以下命令。设置 `JAN_ACDE_PRELOAD` 后，用官方运行时预加载脚本和真实 Unix socket 启动后端子进程，测试会关闭它并以同一数据目录新启进程。

```sh
JAN_ACDE_PRELOAD=/absolute/path/acde-listen.js bun backend/check.ts
```

也可在仅启用回环的网络命名空间执行同一命令。测试数据使用临时目录，结尾打印位置和结果。可用 `JAN_TEST_BACKEND` 指向已构建的绝对 `backend/server.js`。工作区测试同时支持省略 `JAN_ACDE_PRELOAD` 用 Bun loopback 作为外层传输。设置 `JAN_TEST_TRANSPORT=sse` 可验证兼容接口。
