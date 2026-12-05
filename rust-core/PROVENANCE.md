# Jan Rust 核心来源

`src/gguf/helpers.rs` 和 `src/gguf/types.rs` 保留上游 Jan `49a84bdeaebdfc0f36c00f252eb638f516a48432` 的原字节，路径为 `src-tauri/plugins/tauri-plugin-llamacpp/src/gguf/`。Git blob 分别是 `b4982479a86f0a93d23a7a924271058ecde26998` 和 `49a497cf136af06ca13cafc7486e42b250f5e869`。上游 Apache 2.0 许可证随包。

桌面 Model Hub 由包内 `jan-core` 调用上游 GGUF 解析器。成功加载或推理时，同一原生程序写入现有 `jan.sqlite3` 的 `preferences.lastModel`。应用重开时，Model Hub 通过同一程序读取该值。会话、消息和采样设置沿用已有数据库及兼容接口。原生程序由应用后端启动，无需云端服务。
