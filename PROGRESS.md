# PROGRESS — `flow-video-director`

- **当前阶段**：**`v0.4.1-wave2-studio`（Wave 2 导演台三视图重铸 + Windows 11 NTFS 跨刻度身份锁修复 + 双轨终审封版）**（2026-12-20）
  - **Wave 2 Studio 重铸（`18ebf19`）**：严格 `44px` 单行顶栏、首屏居中 `MONITOR`、审片/舞台/合成三视图共用选镜与播放态、彻底移除压卡悬浮底栏、7 镜诚实安全框分镜卡、5 轨 `#lanes` 时间轴、`/api/colab` 断连保读数计时与独立于可选 DTD 的 `FCPXML 1.9` 离线强校验；`board.js` `94,673 B` + `board.css` `24,029 B` 零外链零 `@import`。
  - **P0/P1 清零与 Windows 11 双轨终审 PASS**：修复 `universe_board.py` Windows 11 NTFS `lstat`/`fstat` `st_ctime_ns` 跨刻度失配（`check_portable.py` 稳定退出码 `0`）；补齐浅色 `.panel` 次级按钮柔面细边、取消 `<1100px`/`<=640px` 嵌套滚动条、`340×680`/`460×840` 监看压至 `24.5%`/`27.5% <= 30cqh`、`合成` 默认 `[0.25,0.1,0.25,1]` 平滑贝塞尔与视差 `远景/中景/近景` 防溢出 Grid 布局、禁用态 `存好并关机` 虚线半透明红与暗色四阶面层阶差。`flow:check`、`.\check.ps1` 与 `python -B scripts/check_portable.py` **297 项（270 通过 / 27 既有环境跳过、`0` `__pycache__`）** 及浏览器抽验全部 PASS。
- **诚实实测边界**：真实 Colab `teardown` 销毁回执、真实付费 Seedance API 与官方 Apple FCPXML 1.9 DTD / 剪映真机导入留待实机联测。
- **单一硬门禁**：Windows `powershell -NoProfile -ExecutionPolicy Bypass -File .\check.ps1` ｜ Linux `python3 -B scripts/check_portable.py`

## 里程碑清单
- [x] **`v0.1.0–v0.1.6`**｜Gate 0–3 引擎、`pack_01/02`、Studio 鉴权与 `sync-plugin.ps1` Tier-3 叶子热同步
- [x] **`v0.2.0`**｜`narrative_cut` 时空双锁、洋葱皮 HUD、`pack_03`、`colab_3d_v2v` 与本地 `:8188` 透明代理桥
- [x] **`v0.3.0`（`G1→G13` Stage 2 正式封版）**｜`studio_web` TS 模块化、Windows 原生 NTFS `NtCreateFile` 安全边界、`Pack_04` 1080p 带声口型成片、`scene_motion` 持久化、防重扣费账本与审批门控 `seedance_provider`（250 测试 PASS）
- [x] **`v0.4.0-w2`（`Wave Plus W1+W2 · G17/G18/G22/G23`）**｜280 卡增量 DAG、软 3D 舞台与越轴告警、2.5D A-1 合成器、0 积分 `Animatic` 预演、五轨 `FCPXML 1.9` 与四仓 6 卡联调（293 测试 PASS）
- [x] **`v0.4.1-wave2-studio`（Wave 2 导演台三视图与 Win11 NTFS 身份锁）**｜首屏居中监看、审片/舞台/合成统一工作台、`universe_board` Win11 `st_ctime_ns` 修复与 P0/P1 清零（297 测试 + 浏览器抽验 PASS）
