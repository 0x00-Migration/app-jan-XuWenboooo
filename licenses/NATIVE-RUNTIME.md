# 随包 Linux x86-64 运行库

Linux 沙箱内的 Jan 通过 `backend/payload/lib/ld-linux-x86-64.so.2` 启动 `jan-core` 和 `llama-server`。构建从 Ubuntu 24.04 amd64 的固定二进制包提取解释器和四个动态库，原样复制，并检查两个程序的实际依赖解析路径。安装包的 `licenses/native-runtime/` 包含这批 deb 的固定 SHA-256、发行方版权说明和许可证。

| Ubuntu 源码包 | 对应发行版本 | 源码 |
| --- | --- | --- |
| glibc | `2.39-0ubuntu8.12` | [Ubuntu 版本化源码](https://launchpad.net/ubuntu/+source/glibc/2.39-0ubuntu8.12) |
| gcc-14 | `14.2.0-4ubuntu2~24.04.1` | [Ubuntu 版本化源码](https://launchpad.net/ubuntu/+source/gcc-14/14.2.0-4ubuntu2~24.04.1) |
