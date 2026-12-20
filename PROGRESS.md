# PROGRESS — `flow-video-director`

- **当前阶段**：**`v0.4.3`（`train/wave2.5-b` · Wave 2.5 B 四级 BYO-GPU 策略接口、Omni 静音/硬预算、12fps 拍二 + 5 层 A-1 撮影直出 NVENC 与 `flow-fcpxml-local/2` 六轨双对白）**（2026-12-21）
  - **Omni 默认静音与单批预算硬顶**：`f1_provider_planner.py` / `quote_gate.py` 默认锁定 `ark_omni_images` 为 `mute_for_mv`（需显式 `allow_omni_audio=True` 解锁）并落盘 `max_batch_credits`（默认 `500`）与 `max_batch_usd`（默认 `50`）超顶硬拒。
  - **四级 BYO-GPU 策略与撮影后厨**：`video_backend_provider.py`（`L0–L4` 声明式任务包 + 仅限环境变量外挂的不透明私有适配器）与 `satsuei_kitchen.py`（`12fps` 拍二角色 + `24fps` 运镜 + 5 层 A-1 光学滤镜）；本机 RTX 5070 Laptop 实压 `1280×720` 12 帧返回 **`codec == "h264_nvenc"`**（`124,490 B`，FFmpeg 全帧解码校验 PASS）。
  - **`flow-fcpxml-local/2` 六轨 J/L-Cut**：`g22_fcpxml.py` 保持 `v1` 五轨零破坏，新增 `A2a_Dialogue`/`A2b_Dialogue` 双对白轨与 `cut_audio_offsets`，实测直吞 MuseWish 双轨桥接产出标准 **FCPXML 1.9**（`3,715 B`）通过 `verify()`。
  - **Windows 11 双轨终审 PASS**：前端 `studio_web/` 与 `dist/board.{js,css}` 零改动；`.\check.ps1` 与 `check_portable.py` **321 项（`294` 通过 / `27` 跳过、`0` `__pycache__`）**全绿。
- **诚实实测边界**：Linux 独占 G18 真实视频流文件发布、Apple 官方固定 DTD / 剪映真机导入、真实付费 API 与真机 Colab/A 卡推理留待实机联测。
- **单一硬门禁**：Windows `powershell -NoProfile -ExecutionPolicy Bypass -File .\check.ps1` ｜ Linux `python3 -B scripts/check_portable.py`

## 里程碑清单
- [x] **`v0.1.0–v0.1.6`**｜Gate 0–3 引擎、`pack_01/02`、Studio 鉴权与 `sync-plugin.ps1` Tier-3 叶子热同步
- [x] **`v0.2.0`**｜`narrative_cut` 时空双锁、洋葱皮 HUD、`pack_03`、`colab_3d_v2v` 与本地 `:8188` 透明代理桥
- [x] **`v0.3.0`（Stage 2 封版）**｜`studio_web` TS 模块化、Windows NTFS `NtCreateFile`、`Pack_04`、`scene_motion` 与审批门控 `seedance_provider`（250 测试 PASS）
- [x] **`v0.4.0-w2`（Wave Plus W1+W2）**｜280 卡增量 DAG、软 3D 舞台、2.5D A-1 合成器、`Animatic`、五轨 `FCPXML 1.9` 与四仓联调（293 测试 PASS）
- [x] **`v0.4.1-wave2-studio`**｜导演台三视图、Win11 `st_ctime_ns` 修复与 P0/P1 清零（297 测试 PASS）
- [x] **`v0.4.2`（`train/wave2.5-a`）**｜RTX 5070 `h264_nvenc` 真压片首测与 NTFS/CSS 门禁补盲（299 测试 PASS）
- [x] **`v0.4.3`（`train/wave2.5-b`）**｜Omni 默认静音/硬预算、`L0–L4` BYO-GPU、12/24fps 5 层 A-1 撮影直出 NVENC 与 `v2` 六轨 J/L-Cut（321 测试 + 跨仓 E2E PASS）
