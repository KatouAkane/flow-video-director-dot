# Wave 2.5 B 离线制片接口

在仓库根目录运行以下 PowerShell 命令。将 `$work` 设为仓库及宿主插件目录以外的工程目录。

```powershell
$cli = "skills/flow-director/scripts/director_cli.py"
python -B $cli video-backend --vram-gb 8 --out "$work/job.json"
python -B $cli video-backend --level L3 --overnight-auto-teardown --out "$work/night.json"
python -B $cli video-backend --level L4 --plan "$work/video_project.json"
python -B $cli satsuei --background "$work/bg.png" --characters "$work/01.png" "$work/02.png" --seed 7 --out "$work/frames"
python -B $cli satsuei --background "$work/bg.png" --characters "$work/01.png" "$work/02.png" --seed 7 --out "$work/shot.mp4"
```

## 预算与声音

工程的 `quote_budget.max_batch_credits` 默认 500，`max_batch_usd` 默认 50。二者均可设为 0。总价等于上限时仍须满足原有确认条件。任一超限都会使 `estimate_quote()` 返回 `can_proceed=false` 和 `budget_cap_exceeded`。单批超过 200 积分仍须二次确认。人民币报价单列，不按假设汇率折算。

`f1_provider_planner.plan_batch()` 接受非空数组，每行含 `spec`、`candidates`、`unit_credits`、`unit_usd`。单价由调用方提供，按候选数汇总。该草案不能代替 Gate 0 价格证据或审批。Omni 默认静音。保留声音须同时传 `allow_omni_audio=true` 及 `audio_policy` 为 `keep_asmr_foley` 或 `keep_veo_dialogue`，并重新报价审批。

## 任务包

`flow-video-backend/1` 按声明的显存选择 L0（低于 8 GB）、L1（8 GB 起）、L2（16 GB 起）或 L3（24 GB 起）。L4 须显式选择。输出 JSON 描述任务与执行约束，不下载权重、不联网提交。L1/L2 执行器须串行运行并执行清显存指令。L3 的 `colab_script` 暴露 `run(job, dispatch)`，由已配置的 Notebook 注入 `dispatch(engine, job)`。默认交互保活，只有夜间标志启用异常退出清理。旧版 Colab 命令沿用原策略。

私有适配器由本机宿主提供。将 `FLOW_PRIVATE_PROVIDERS_JSON` 设为仓库外普通 JSON 文件的绝对路径，再传 `--private-provider synthetic_01 --level L1`。清单限 64 KiB、1–32 项，只允许以下结构。ID 必须以小写字母开头，仅含小写 ASCII 字母、数字或下划线，最长 48 字符。层级仅 L1 至 L3。宿主按 ID 查找本地实现，请勿对外发布私有任务包。

```json
{"schema_version":"flow-video-backend/1","providers":[{"id":"synthetic_01","level":"L1"}]}
```

## 撮影

背景与角色的 PNG 尺寸须相同。每张透明角色图覆盖 2 帧，摄影按每秒 24 帧推进。`--out` 为新目录时输出从 000000 起的 PNG 序列，为 MP4 时要求偶数宽高。无声 H.264 成片的实际编码器见 `codec`。Python 可用 `satsuei_kitchen.iter_frames()` 流式取得 RGB8 数组。

`--settings` 指向可选 JSON。五层 `bloom`、`atmosphere`、`light_wrap`、`grain`、`filmic` 各取 0–1，0 关闭。色差 `aberration_px` 取 0–1.5。平移 `pan_x`、`pan_y` 为宽高比例，范围 ±0.25。`zoom` 和 `light_change` 取 0–1。

## 六轨剪辑

沿用 [G22 输入与命令](G22_FCPXML_19.md)，将清单版本设为 `flow-fcpxml-local/2`，把原对白轨替换为 `A2a_Dialogue` 和 `A2b_Dialogue` 两个独立的 `{path, sha256}` 条目。三条音轨与母带均为同钟、全长、双声道 PCM16，可用 24、44.1 或 48 kHz。可选顶层字段示例如下。

```json
{"cut_audio_offsets":{"clubroom":{"dialogue_track":"A2a_Dialogue","audio_tail_ms":42},"stairs":{"dialogue_track":"A2b_Dialogue","audio_lead_ms":83}}}
```

毫秒非负，按 `(ms * 24 + 500) // 1000` 换帧。默认偏移 0，默认主对白 A2a。选定轨延展后会缩短该轨相邻未指定段，避免同一样本重复播放。不同轨可以重叠。同轨指定区间冲突或超出整片时拒绝。V1 保持五轨，禁止新增偏移字段。

文件发布仍需 Linux 的 G18 所有者与原子发布保护、FFmpeg 和 ffprobe。在其他平台，可信宿主可向 `g22_fcpxml.compile_edit(plan, size, spec, contents, master)` 传入已验证的 G22 时间线、视频尺寸、清单、按轨名索引的媒体字节及母带字节。返回 XML 字节、音轨证据及母带 PCM 摘要。复验调用 `verify(xml, plan, size, spec, contents, master, xml_sha256=expected)`。宿主负责预先核验清单来源与视频解码、Alpha、时钟和像素独立性。内存接口不承担文件发布或原生剪辑软件导入。
