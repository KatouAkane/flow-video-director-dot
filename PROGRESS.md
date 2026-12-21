# PROGRESS — `flow-video-director`

- **当前阶段**：**`v0.4.4`（`train/wave3-a` · Wave 3 混合双引擎路由、离线配方体系、`img2threejs` 预演桥与 `google-colab-cli` L3 调度）**（2026-12-21）
  - **混合双引擎路由与纯可选第三外挂（`motion_engine_router.py` / `director_cli.py`）**：统一契约 `flow-motion-engine/1`，一等探测 `hyperframes`（Node `>= 22`）与 `auto_editor`（含单源 v3 直切转 24fps `flow-fcpxml-local/2` 区间），未安装时无缝回退本地 `pack_renderer`；显式 `remotion` 仅产出附商用许可提示的声明式计划单；`run_motion` 严格白名单重构 argv、`shell=False` 禁注入。
  - **配方体系与 3D 预演桥（`recipes/` / `stage_3d_core.py` / `SKILL.md`）**：落盘 `ShotCraft` 镜头卡 Schema 及 `OpenMotion`、`SeeCut`、`gbro`、`Video-to-Shader` 零外网离线配方；新增声明式 `export_img2threejs_manifest` 返回 `THREE.Group` 预演元数据。
  - **官方 `google-colab-cli` 调度与合规加固（`colab_burst.py` / `video_backend_provider.py` / `THIRD_PARTY_NOTICES.md`）**：`build_colab_cli_commands` 输出 Windows PowerShell 上传/执行指令，默认 `overnight_auto_teardown=False` 交互保活、仅显式过夜注入 `runtime.unassign()`，拒绝从上传 JSON 执行代码。
  - **Windows 11 双轨终审 PASS**：前端 `studio_web/` 与 `dist/board.{js,css}` 零改动；`.\check.ps1` 与 `check_portable.py` **332 项（`305` 通过 / `27` 跳过、`0` `__pycache__`）**全绿，Satsuei 实压返回 `h264_nvenc`（`130,360 B`）。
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
