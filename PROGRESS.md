# PROGRESS — `flow-video-director`

- **当前阶段**：**`v0.4.2`（`train/wave2.5-a` · Wave 2.5 `A+D` RTX 5070 `h264_nvenc` 真压片首测 + NTFS/CSS 门禁补盲）**（2026-12-20）
  - **`A1` RTX 5070 真机 NVENC 压片首测 PASS**：定位本机 FFmpeg（`D:\lenovo\Documents\oopz\ffmpeg.exe`），在 `NVIDIA GeForce RTX 5070 Laptop GPU`（Driver `610.62`）实跑 `pack_renderer.render_pack('pack_02_product_launch', 1280×720, 60fps, 30帧)`，返回 `result["codec"] == "h264_nvenc"`，耗时 `9.295s`，输出 MP4 `99,244 B`。
  - **`D1/D2` 门禁补盲与潜伏修复**：`scripts/check_portable.py` 补齐 AST 级 Windows NTFS `lstat`/`stat` vs `fstat` `st_ctime_ns` 扫描与静态 CSS 浅底白黄字/未同步过渡扫描；扫描即刻揪出并修补 `f1_studio_manual.py:_stamp` 与 `pv_project_fs.py:_version` 两处无 `os.name == "nt"` 护栏的潜在 `st_ctime_ns` 比对；新增 `tests/test_wave25_hygiene_gates.py`。`.\check.ps1` 与 `check_portable.py` **299 项（272 通过 / 27 跳过、`0` `__pycache__`）**全绿。
- **诚实实测边界**：真实 Colab `teardown` 销毁回执、真实付费 Seedance API 与官方 Apple FCPXML 1.9 DTD / 剪映真机导入留待实机联测。
- **单一硬门禁**：Windows `powershell -NoProfile -ExecutionPolicy Bypass -File .\check.ps1` ｜ Linux `python3 -B scripts/check_portable.py`

## 里程碑清单
- [x] **`v0.1.0–v0.1.6`**｜Gate 0–3 引擎、`pack_01/02`、Studio 鉴权与 `sync-plugin.ps1` Tier-3 叶子热同步
- [x] **`v0.2.0`**｜`narrative_cut` 时空双锁、洋葱皮 HUD、`pack_03`、`colab_3d_v2v` 与本地 `:8188` 透明代理桥
- [x] **`v0.3.0`（`G1→G13` Stage 2 正式封版）**｜`studio_web` TS 模块化、Windows 原生 NTFS `NtCreateFile` 安全边界、`Pack_04` 1080p 带声口型成片、`scene_motion` 持久化、防重扣费账本与审批门控 `seedance_provider`（250 测试 PASS）
- [x] **`v0.4.0-w2`（`Wave Plus W1+W2 · G17/G18/G22/G23`）**｜280 卡增量 DAG、软 3D 舞台与越轴告警、2.5D A-1 合成器、0 积分 `Animatic` 预演、五轨 `FCPXML 1.9` 与四仓 6 卡联调（293 测试 PASS）
- [x] **`v0.4.1-wave2-studio`（Wave 2 导演台三视图与 Win11 NTFS 身份锁）**｜首屏居中监看、审片/舞台/合成统一工作台、`universe_board` Win11 `st_ctime_ns` 修复与 P0/P1 清零（297 测试 + 浏览器抽验 PASS）
- [x] **`v0.4.2`（`train/wave2.5-a` · Wave 2.5 `A+D`）**｜RTX 5070 `h264_nvenc` 真压片首测、NTFS `st_ctime_ns` 与静态 CSS 门禁补盲及 `f1_studio_manual`/`pv_project_fs` 护栏修补（299 测试 PASS）
