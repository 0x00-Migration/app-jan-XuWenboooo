# Jan · 依赖与分发

引擎、本地模型、分词器、匹配版本共享库及其许可证。[core/src/index.ts](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/src/index.ts) · [core/package.json](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/package.json) · [src-tauri/Cargo.toml](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/src-tauri/Cargo.toml)

| 源码信号 | 出现位置 |
| --- | --- |
| Rust | [Makefile L306](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/Makefile#L306) |
| Go | [Makefile L306](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/Makefile#L306) |
| Node.js | [Makefile L153](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/Makefile#L153) |
| Tauri | [package.json L63](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/package.json#L63) |
| React | [core/package.json L34](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/core/package.json#L34) |
| Next.js | [docs/package.json L35](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/docs/package.json#L35) |
| libvips/sharp | [docs/package.json L52](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/docs/package.json#L52) |
| SQLite | [src-tauri/Cargo.toml L208](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/src-tauri/Cargo.toml#L208) |
| Python | [adk/python/pyproject.toml L5](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/adk/python/pyproject.toml#L5) |

构建配置：package.json → build = yarn build:tauri；package.json → dev = yarn dev:tauri；package.json → test = yarn test:core && yarn test:web && yarn test:ext && yarn test:packages。部署文件：抽样未定位部署脚本。卡片列出的原生要求：官方卡片未单独列出。源码信号包括可选驱动，发布前用选定配置的实际产物、链接及依赖清单判定哪些需要随包。

卡片许可证 Apache-2.0。保留原版许可证、依赖 notices、版本和相应源码/再链接材料；专项分发条件见上游对应版本。
