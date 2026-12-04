# 离线 CPU 推理底座

交付为原字节 Qwen2.5-0.5B-Instruct Q4_K_M 和未修改 llama.cpp 源码编出的 Linux x86_64 `llama-server`。分词器和 ChatML 模板随 GGUF，由引擎本地读取。模型 SHA-256 取自 Qwen 官方仓库固定修订的 LFS 元数据。引擎源码是 PyPI 发布包内的固定提交，模型、ELF 及源码归档的路径、大小、SHA-256 和上游链接见 [provenance.json](provenance.json)。

运行需要 CPU 指令 SSE4.2、F16C、FMA、BMI2、AVX 和 AVX2。二进制内置 CPU GGML 与 llama.cpp，链接目标系统的 `libstdc++.so.6`、`libm.so.6`、`libgcc_s.so.1` 和 `libc.so.6`。官方 Dopame OS 2026.11.22 的早期独立探针已在隔离网命名空间中用同一组 SHA-256 观察到这些 CPU 指令、成功解析的动态库、模型加载和流式生成。当前安装包仍以正式来宾的整包逐项记录为准。

## 完整性与重编

在项目根目录运行下列命令。Linux 构建机需预装 GCC/G++、CMake、Ninja、Git、tar、file 和常规系统工具。原构建环境为 Ubuntu 24.04，GCC 13.3.0，CMake 3.28.3 和 Ninja 1.11.1。构建从本地归档读取源码，禁用 CURL、OpenMP 和 GPU 后端，生成到调用方指定的新路径。编译时将随机工作目录映射为原构建的断言路径。

```sh
(cd payload && sha256sum -c SHA256SUMS.txt)
bash engine/build.sh /tmp/jan-rebuilt/llama-server
sha256sum payload/bin/llama-server /tmp/jan-rebuilt/llama-server
```

在 Ubuntu 24.04 WSL 的独立无网络命名空间重编后，ELF SHA-256 与交付字节一致。更换工具链可能改变 ELF 字节。许可证及来源随包提供，见 [许可证索引](../licenses/ENGINE-NOTICES.md)。
