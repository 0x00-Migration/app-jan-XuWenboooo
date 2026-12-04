# 独立复核

- [离线重编日志](rebuild-offline.log) 保留固定源码、工具链、链接库、最终 SHA-256 和逐字节比较记录。
- [WSL 引擎探针](wsl-direct/result.json) 与[确认复跑](wsl-direct-confirmation/result.json) 以普通用户在仅有回环接口的网络命名空间运行。结果记录首内容、增量、生成吞吐、槽位参数、提前取消、重发、内存高水位和退出码。
- [发布归档检查](release-verification.json) 对照外部 SHA-256 和包内清单读取全部归档成员，核验引擎、模型、对应源码和许可。
- `verify_evidence.py` 从来宾证据中的 DOM 样本、应用日志、原生引擎日志及操作日志交叉核对 J1–J4。
- `replay.py` 从同一冻结发布包创建新的官方来宾盘，再输入独立提示复跑 J1–J4，并在结束时关闭该次来宾。
- [主测回读](main-readback.json) 和[独立来宾回读](../evidence/review-a/independent-verification.json) 均通过四项。独立来宾长组在 128 token 上限下自然结束于 20 token，短组在第 4 个 token 触及上限。该轮的 [回读脚本](collect_staged.py) 从原始实测记录提取重启前后 DOM、会话、原生引擎结果和时间戳。

```sh
python3 -B review/verify_evidence.py evidence/<run>
python3 -B review/replay.py <new-run> evidence/<main-run>
```
