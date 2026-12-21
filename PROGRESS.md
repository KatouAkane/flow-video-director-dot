# PROGRESS — `flow-video-director`

- **当前阶段**：**`v0.4.5`（Phase 3 收官反哺：A-1 撮影双档 `daylight_classroom / golden_backlight` 校准预设与可配 `bloom_threshold`）**（2026-12-21）
  - **双档 A-1 撮影预设（`satsuei_kitchen.py` / `director_cli.py`）**：新增 `bloom_threshold` 参数（默认 `0.68` 保持旧调用逐字节兼容）及实证校准双档预设 `daylight_classroom`（`bloom_threshold=0.91`, `bloom=0.28`，消除亮色校服白衣雾圈）与 `golden_backlight`（`bloom_threshold=0.80`, `bloom=0.46`），支持 CLI `--preset` 与 `--settings` 覆盖及单测全验。
  - **Wave 3 底座继承（`v0.4.4`）**：混合双引擎路由（`HyperFrames` / `Auto-Editor` / `Pack` 兜底）、`ShotCraft` 等离线配方体系、`img2threejs` 预演桥、`google-colab-cli` L3 调度，前端 `studio_web/` 零改动。
- **诚实实测边界**：外部 `HyperFrames`/`Auto-Editor` 实跑、Linux 独占 G18 真实视频流文件发布、Apple 官方固定 DTD / 剪映真机导入、真实付费 API 与真机 Colab/A 卡推理留待实机联测。
- **单一硬门禁**：Windows `powershell -NoProfile -ExecutionPolicy Bypass -File .\check.ps1` ｜ Linux `python3 -B scripts/check_portable.py`

## 里程碑清单
- [x] **`v0.1.0–v0.1.6`**｜Gate 0–3 引擎、`pack_01/02`、Studio 鉴权与 `sync-plugin.ps1` Tier-3 叶子热同步
- [x] **`v0.2.0`**｜`narrative_cut` 时空双锁、洋葱皮 HUD、`pack_03`、`colab_3d_v2v` 与本地 `:8188` 透明代理桥
- [x] **`v0.3.0`（Stage 2 封版）**｜`studio_web` TS 模块化、Windows NTFS `NtCreateFile`、`Pack_04`、`scene_motion` 与审批门控 `seedance_provider`（250 测试 PASS）
- [x] **`v0.4.0-w2`（Wave Plus W1+W2）**｜280 卡增量 DAG、软 3D 舞台、2.5D A-1 合成器、`Animatic`、五轨 `FCPXML 1.9` 与四仓联调（293 测试 PASS）
- [x] **`v0.4.1-wave2-studio`**｜导演台三视图、Win11 `st_ctime_ns` 修复与 P0/P1 清零（297 测试 PASS）
- [x] **`v0.4.2`（`train/wave2.5-a`）**｜RTX 5070 `h264_nvenc` 真压片首测与 NTFS/CSS 门禁补盲（299 测试 PASS）
- [x] **`v0.4.3`（`train/wave2.5-b`）**｜Omni 默认静音/硬预算、`L0–L4` BYO-GPU、12/24fps 5 层 A-1 撮影直出 NVENC 与 `v2` 六轨 J/L-Cut（321 测试 + 跨仓 E2E PASS）
- [x] **`v0.4.4`（`train/wave3-a`）**｜混合双引擎路由（HyperFrames/Auto-Editor/Pack 兜底）、离线配方体系、`img2threejs` 预演桥与 `google-colab-cli` L3 调度（332 测试 PASS）
- [x] **`v0.4.5`**｜Phase 3 收官反哺：A-1 撮影双档预设（`daylight_classroom 0.91` / `golden_backlight 0.80`）与 `bloom_threshold` 防白衣雾圈校准（333 测试 PASS）
