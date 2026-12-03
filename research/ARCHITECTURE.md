# Jan · 架构

固定研究提交 `49a84bdeaebdfc0f36c00f252eb638f516a48432`。发布或版本声明为 v0.8.8。迁移版本条件为 官方卡片未列专用版本，认领时冻结。项目有 4 项官方核心功能。

保留模型发现、推理事件和会话存储，替换桌面宿主 IPC；模型加载必须离线。[core/src/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/index.ts) · [core/package.json](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/package.json) · [src-tauri/Cargo.toml](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/src-tauri/Cargo.toml)

| 审读文件 | 在包中的角色 |
| --- | --- |
| [Makefile](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/Makefile) | 依赖或构建声明 |
| [package.json](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/package.json) | 依赖或构建声明 |
| [autoqa/main.py](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/autoqa/main.py) | 实现或入口 |
| [autoqa/requirements.txt](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/autoqa/requirements.txt) | 依赖或构建声明 |
| [core/package.json](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/package.json) | 依赖或构建声明 |
| [core/tsconfig.json](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/tsconfig.json) | 构建配置 |
| [docs/package.json](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/docs/package.json) | 依赖或构建声明 |
| [src-tauri/Cargo.toml](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/src-tauri/Cargo.toml) | 依赖或构建声明 |
| [src-tauri/tauri.conf.json](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/src-tauri/tauri.conf.json) | 构建配置 |
| [adk/python/pyproject.toml](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/adk/python/pyproject.toml) | 依赖或构建声明 |
| [core/src/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/index.ts) | 实现或入口 |
| [core/src/browser/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/browser/index.ts) | 实现或入口 |
| [core/src/types/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/types/index.ts) | 实现或入口 |
| [core/src/browser/models/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/browser/models/index.ts) | 服务或存储代码 |
| [core/src/types/api/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/types/api/index.ts) | 服务或存储代码 |
| [core/src/types/model/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/types/model/index.ts) | 服务或存储代码 |
| [docs/src/components/APIReference/index.tsx](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/docs/src/components/APIReference/index.tsx) | 服务或存储代码 |
| [docs/src/components/Blog/index.tsx](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/docs/src/components/Blog/index.tsx) | 界面或客户端代码 |
| [docs/src/components/FaqBox/index.tsx](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/docs/src/components/FaqBox/index.tsx) | 界面或客户端代码 |
| [docs/src/components/Home/index.tsx](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/docs/src/components/Home/index.tsx) | 界面或客户端代码 |
| [LICENSE](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/LICENSE) | 许可文本 |
| [vitest.config.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/vitest.config.ts) | 原测试及夹具 |
| [core/src/index.test.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/index.test.ts) | 原测试及夹具 |
| [core/src/browser/index.test.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/browser/index.test.ts) | 原测试及夹具 |
| [core/src/types/index.test.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/types/index.test.ts) | 原测试及夹具 |

目录按固定提交保存在 ../../upstream/jan/tree.txt。树覆盖为抽样目录树。
