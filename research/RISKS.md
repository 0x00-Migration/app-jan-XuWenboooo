# Jan · 风险

优先验证：模型加载峰值内存、首 token 延时及参数有效性。

把主进程的逻辑挪进后端（IPC 改成同源接口），渲染层改成应用的页面；Tauri 命令改成后端接口；随包带一个约 1 GB 以内的小模型。。

官方卡片和 V2 分析：Tauri IPC 替换、模型体积与许可、CPU 指令集、流式输出和会话存储。先在目标 OS 完成冷启动。预计 30–50 小时，为工程估计。版本差异、干净安装和所有核心功能都需正式作品复测。[core/src/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/index.ts) · [core/package.json](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/package.json) · [src-tauri/Cargo.toml](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/src-tauri/Cargo.toml)
