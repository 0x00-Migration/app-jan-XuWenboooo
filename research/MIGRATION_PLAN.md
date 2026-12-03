# Jan · 迁移计划

1. 正式认领后对照 官方卡片未列专用版本，认领时冻结 锁定上游；从 [core/src/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/index.ts) · [core/package.json](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/package.json) · [src-tauri/Cargo.toml](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/src-tauri/Cargo.toml) 对应的模块开展工作。
2. 保留模型发现、推理事件和会话存储，替换桌面宿主 IPC；模型加载必须离线。优先在应用包装层实现替换，只有固定提交中的调用点需变更时才修改上游。
3. 以 T01-bun-web，另适配渲染层和主进程 IPC + T04-native-server 为工程入口，前端用相对 URL 调用自有 API，数据写 ACDE_APP_DATA。按实际需要声明私有文件访问；外部文件走用户选择器，只有核心条目要求时再申请对应网络、窗口等能力。
4. 构建参照上游 package.json → build = yarn build:tauri；package.json → dev = yarn dev:tauri；package.json → test = yarn test:core && yarn test:web && yarn test:ext && yarn test:packages；打包 引擎、本地模型、分词器、匹配版本共享库及其许可证。逐项记录哈希、架构、许可和资源相对路径，并从安装产物重新读取。
5. 从新的官方来宾覆盖盘普通账号安装，通过下面的 CORE_TEST_MATRIX 验收并保留失败、错误输出、进程生命周期和重启证据。最难项：模型加载峰值内存、首 token 延时及参数有效性。
