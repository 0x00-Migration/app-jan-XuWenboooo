# Jan · 核心验收

| 用例 | 官方功能和通过条件 | 预期证据 | 当前作品实测 |
| --- | --- | --- | --- |
| C01 | 看到随包的模型并加载 | 固定输入、真实用户操作、可独立检查的产物或状态、运行时日志；持久项需关开复验 | NOT_TESTED |
| C02 | 发消息，回复流式出现 | 固定输入、真实用户操作、可独立检查的产物或状态、运行时日志；持久项需关开复验 | NOT_TESTED |
| C03 | 新建、重命名、删除会话 | 固定输入、真实用户操作、可独立检查的产物或状态、运行时日志；持久项需关开复验 | NOT_TESTED |
| C04 | 调整温度等参数后生效 | 固定输入、真实用户操作、可独立检查的产物或状态、运行时日志；持久项需关开复验 | NOT_TESTED |

本项目专项检查：模型加载峰值内存、首 token 延时及参数有效性。上游测试候选：vitest.config.ts；core/src/index.test.ts；core/src/browser/index.test.ts；core/src/types/index.test.ts。[core/src/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/index.ts) · [core/package.json](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/package.json) · [src-tauri/Cargo.toml](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/src-tauri/Cargo.toml)
