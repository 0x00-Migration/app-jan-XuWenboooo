# 离线模型和引擎许可

- llama.cpp，提交 `4227c9be4268ac844921b90f31595f81236bd317`，适用 [MIT](llama.cpp-MIT.txt)。引擎以未改动的 [源码归档](../engine/sources/llama-python-0.3.16.tar.gz) 构建，编译选项见 [构建脚本](../engine/build.sh)。
- Qwen2.5-0.5B-Instruct Q4_K_M，Qwen 官方 GGUF 修订 `9217f5db79a29953eb74d5343926648285ec7e67`，适用 [Apache 2.0](Qwen2.5-Apache-2.0.txt)。此次分发沿用作者发布的量化文件及其原始字节，见 [上游模型卡](Qwen2.5-model-card.md)。
- llama.cpp 随包的第三方许可见 [许可目录](llama-vendored/)。目录包括源码归档附带的 cpp-httplib、nlohmann JSON、Linenoise 和 curl 许可，以及从相同源码摘出的 llamafile、miniaudio、stb_image、minja、base64 和 YaRN 标识。Unicode 表对应 [Unicode 数据许可](https://www.unicode.org/license.txt)。禁用 CURL 的 ELF 仍保留原归档内的相关许可材料。
- ELF 链接 Dopame OS 预装的系统库。
