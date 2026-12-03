# 引擎离线自检

在已安装 `python3`、`ip`、`ldd` 和 `unshare` 的 Linux x86_64 上，从项目根目录运行。以有权新建网络命名空间的用户运行下列命令。每次选择一个新证据目录。

```sh
unshare --net -- sh -c '
  ip link set lo up
  exec python3 probe/probe_engine.py --require-offline --output /tmp/jan-engine-evidence
'
```

脚本以进程退出码和 `result.json` 报告结果。原始流事件和引擎日志置于同目录。探针验证随包文件、模型枚举、生成请求认证、多个流式增量和结束符、正在运行的槽位及其采样参数、断开连接后的槽位释放、重新生成、固定配置复现及四 token 上限。记录启动到健康、首内容延迟、引擎生成吞吐、断开到槽位空闲和内存高水位。

校验 SHA-256 会读取模型和 ELF。启动前针对两者分别报告内核是否接受 `POSIX_FADV_DONTNEED`。该建议针对来宾页缓存，实际回收由内核决定，宿主缓存未受控制。

这是直接访问引擎的独立自检。Jan 界面行为、持久数据和整包来宾验收见对应的正式安装验证。
