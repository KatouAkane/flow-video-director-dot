/* flow-board-v1 source=9aec35e01e63eb8fcfdb3b8bb3c8aee2f2dc94e0893e46f5ffa332272a7bdcd1 payload=25d21cbc9343226cd68b59d510f519a601667d63bfaf4b077344d5ea6f1127a7 */
"use strict";
"use strict";
(() => {
  // skills/flow-director/studio_web/src/types/dom.ts
  function find(scope, selector) {
    return scope.querySelector(selector);
  }
  function must(scope, selector) {
    const element = find(scope, selector);
    if (!element) throw new Error("Missing board element: " + selector);
    return element;
  }
  function all(scope, selector) {
    return Array.from(scope.querySelectorAll(selector));
  }
  function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
  }

  // skills/flow-director/studio_web/src/delivery.ts
  var roles = ["V1_BG", "V2_Char", "V3_FX", "A1_BGM_Ducked", "A2_Dialogue"];
  var files = ["V1_BG.mp4", "V2_Char.mov", "V3_FX.mov", "A1_BGM_Ducked.wav", "A2_Dialogue.wav"];
  var labels = ["背景", "角色 · 透明", "特效 · 透明", "配乐 · 闪避需试听", "对白"];
  async function digest(file) {
    const bytes = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
  }
  function bindDelivery(root, cards, live, show) {
    const missing = must(root, "#missing"), output = must(root, "#report");
    const input = must(root, "#package");
    function refresh() {
      const absent = cards.filter((c) => !c.dataset.mediaKey && !c.classList.contains("code_motion_card") && !c.classList.contains("static_4k_brand"));
      missing.textContent = !live ? "离线 · 入箱情况未采集，可在下方查看命令。" : absent.length ? "待补入箱视频 · 点镜号定位 " : "没有待补的入箱视频，导出时再核对素材。";
      if (live) for (const card of absent) {
        const button = root.createElement("button");
        button.textContent = card.dataset.shotCard;
        button.onclick = () => {
          must(root, '[data-panel="delivery"]').click();
          show(card);
        };
        missing.append(button);
      }
    }
    root.addEventListener("media-update", refresh);
    refresh();
    output.textContent = files.map((name, i) => labels[i] + " · " + name + " · 未检查").join("\n");
    let ticket = 0;
    input.onchange = async () => {
      const generation = ++ticket;
      const selected = Array.from(input.files || []);
      const lookup = (name) => selected.find((f) => f.name === name);
      const report = lookup("fcpxml_report.json"), xml = lookup("edit.fcpxml");
      const missingFiles = ["fcpxml_report.json", "edit.fcpxml", ...files].filter((n) => !lookup(n));
      if (!report || !xml || missingFiles.length) {
        output.textContent = "缺少 " + missingFiles.join("、");
        return;
      }
      output.textContent = "正在核对本地文件…";
      try {
        if (selected.length !== 7 || report.size > 1048576 || xml.size > 4194304) throw Error();
        const r = JSON.parse(await report.text());
        if (r.schema_version !== "flow-fcpxml-evidence/1" || r.fcpxml_version !== "1.9" || r.fps !== 24 || !Number.isInteger(r.duration_frames) || r.duration_frames <= 0 || r.xml_sha256 !== await digest(xml)) throw Error();
        const lines = [];
        for (const [i, role] of roles.entries()) {
          const t = r.tracks[role], file = lookup(files[i]);
          if (!file.size || file.size > 18 * 1024 ** 2 || t.file !== file.name || t.frames !== r.duration_frames || t.lane !== [0, 1, 2, -1, -2][i] || t.file_sha256 !== await digest(file) || (i === 1 || i === 2) && !(t.transparent_pixels_present && t.visible_alpha_pixels_present) || i >= 3 && (![24e3, 48e3].includes(t.sample_rate) || t.sample_frames * 24 !== t.frames * t.sample_rate)) throw Error();
          lines.push(labels[i] + " · " + file.name + " · " + (i < 3 ? "24 fps" : t.sample_rate + " Hz"));
        }
        if (ticket === generation) output.textContent = ["五轨与所选回执一致 · " + r.duration_frames + " 帧 · 未验证第三方导入", ...lines].join("\n");
      } catch {
        if (ticket === generation) output.textContent = "文件或回执不匹配，请重新导出并选择同一包的七份文件。";
      }
    };
  }
  function bindSheet(root, client, fps, flash) {
    const modal = must(root, "#modal"), image = must(modal, "img");
    const jumps = root.createElement("div");
    jumps.className = "rail";
    image.after(jumps);
    let request = 0;
    modal.addEventListener("close", () => {
      request++;
      jumps.replaceChildren();
    });
    modal.addEventListener("sheet-open", (e) => {
      const card = e.detail;
      const count2 = Number(card.dataset.frames), n = Math.min(count2, 12);
      const key = card.dataset.mediaKey;
      jumps.replaceChildren();
      for (let i = 0; i < n; i++) {
        const frame = Math.floor(i * (count2 - 1) / Math.max(1, n - 1));
        const b = root.createElement("button");
        b.textContent = i + 1 + " · " + (frame / fps).toFixed(2) + "s";
        b.onclick = async () => {
          const video = must(modal, "video");
          try {
            const ticket = ++request;
            const pending = root.createElement("video");
            pending.preload = "none";
            await client.loadMedia(pending, "media", card.dataset.shotCard, "raw");
            if (ticket !== request || !modal.open || card.dataset.mediaKey !== key || !b.isConnected) {
              URL.revokeObjectURL(pending.src);
              return;
            }
            if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
            video.src = pending.src;
            video.currentTime = frame / fps;
            image.hidden = true;
            video.hidden = false;
          } catch {
            modal.close();
            flash("未能打开原片，请检查入箱视频。");
          }
        };
        jumps.append(b);
      }
      image.onclick = (e2) => {
        const bounds = image.getBoundingClientRect();
        const scale = Math.min(bounds.width / image.naturalWidth, bounds.height / image.naturalHeight);
        const x = (e2.clientX - bounds.left - bounds.width / 2) / (scale * image.naturalWidth) + 0.5;
        const y = (e2.clientY - bounds.top - bounds.height / 2) / (scale * image.naturalHeight) + 0.5;
        const i = Math.floor(x * 4) + 4 * Math.floor(y * 3);
        if (x >= 0 && y >= 0 && x < 1 && y < 1 && i < n) jumps.children[i].click();
      };
      for (const label of ["待审", "需修", "通过"]) {
        const b = root.createElement("button");
        b.textContent = label;
        b.onclick = () => {
          if (card.dataset.mediaKey !== key) return;
          card.dataset.review = label;
          root.dispatchEvent(new Event("review-update"));
          must(card, "[data-sheet]").textContent = "接触表 · " + label;
          modal.close();
        };
        jumps.append(b);
      }
    });
  }

  // skills/flow-director/studio_web/src/guidance.ts
  function explainControls(root) {
    const hint = must(root, "#hint");
    const toggle = must(root, "#explain");
    const notes = {
      axis: "换到动作轴另一侧会对调左右。\n跨得越远，方向变化越明显。\n180° 规则 · 先试同侧机位。",
      depth: "远近图层随镜头错开。\n焦距越长，边缘越容易出框。\n2.5D 视差 · 从 35 mm 开始。",
      fps: "角色两帧一动，镜头每帧移动。\n增加角色帧数会让动作更连贯。\n12fps 芝居 / 24fps 运镜。",
      tracks: "三层画面加两条声音可分开剪。\n增加配乐闪避会突出对白。\n五轨工程 · 推荐 24fps。"
    };
    let pinned = null;
    const label = "选择镜头检查画面，或切换到舞台预演机位。";
    function display(el) {
      for (const b of all(root, "[data-help]")) b.setAttribute("aria-pressed", String(b === pinned));
      const key = el?.dataset.help;
      hint.textContent = key ? notes[key] : el?.closest("[data-cloud]") ? "断开本机不会停费。关机前先核对云端任务。" : el?.closest("#flow-scene-draft") ? "调整当前关键帧，拖动逐帧预览。重置草稿可恢复初始参数。" : el?.closest("#overview") ? "点击色带或输入镜号定位。选全部可清除筛选。" : el?.closest("#stage") ? "机位只在本页预演，点对照原版恢复原标记。" : el?.closest("[data-panel=cost]") ? "展开核对镜头、倍率和金额，批准不会开拍。" : el?.closest(".monitor") ? "拖动标记预演调整，保存前可先检查安全框。" : label;
    }
    for (const b of all(root, "[data-help]")) {
      b.setAttribute("aria-label", notes[b.dataset.help].split("\n")[0]);
      b.onclick = () => {
        pinned = pinned === b ? null : b;
        display(pinned);
      };
    }
    for (const event of ["focusin", "pointerover", "pointerdown"]) root.addEventListener(event, (e) => {
      if (!toggle.checked || pinned || !(e.target instanceof Element)) return;
      const el = e.target.closest("button,input,select,summary,[role=slider]");
      if (el) display(el);
    });
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !root.querySelector("dialog[open]")) {
        pinned = null;
        display(null);
      }
    });
    toggle.onchange = () => {
      hint.hidden = !toggle.checked;
      for (const b of all(root, "[data-help]")) b.hidden = hint.hidden;
      pinned = null;
      display(null);
    };
  }

  // skills/flow-director/studio_web/src/desk.ts
  function bindDesk(root, boot, cards, client, flash) {
    const get = (selector) => must(root, selector);
    const main = get("main"), hero = get("#hero"), shots = get("#shots"), band = get("#band");
    const scene = must(root, "#flow-scene-draft");
    const tabs = all(root, "[data-view]");
    const filters = all(root, "#filters button");
    const ordinal = must(root, "#ordinal");
    const fold = must(root, "#fold");
    fold.onclick = () => {
      const folded = hero.classList.toggle("folded");
      fold.setAttribute("aria-expanded", String(!folded));
      fold.textContent = folded ? "展开监看" : "收起监看";
    };
    const primary = must(root, "#primary");
    const q = boot.quote;
    get("#price").textContent = [
      q.totalFlowCredits + " 积分",
      q.totalCny && "¥" + q.totalCny,
      q.totalUsd && "$" + q.totalUsd
    ].filter(Boolean).join(" · ");
    get("#reuse").textContent = "零报价 " + q.items.filter((i) => !i.flow && !i.cny && !i.usd).length + " 镜";
    if (client.enabled) get("#env").textContent = "连接中";
    else get("#cloud-toggle").onclick = () => {
      get("#cloud").hidden = !get("#cloud").hidden;
    };
    for (const button of all(root, "[data-panel],#more")) {
      const panel = get("#" + (button.dataset.panel || "options"));
      const peers = all(root, button.dataset.panel ? '[data-panel="' + panel.id + '"]' : "#more");
      button.setAttribute("aria-controls", panel.id);
      button.setAttribute("aria-expanded", "false");
      button.onclick = () => {
        panel.hidden = !panel.hidden;
        peers.forEach((b) => b.setAttribute("aria-expanded", String(!panel.hidden)));
        if (panel.id === "cost") must(panel, "details").open = true;
        main.scrollTop = 0;
      };
    }
    get("#tasks").onclick = () => get("#job-bar").scrollIntoView({ block: "center" });
    const rows = all(root, "#flow-universe li");
    const episode = rows.map((row) => {
      const id2 = must(row, "strong").textContent;
      return {
        id: id2,
        frame: Number(row.dataset.frame),
        deps: JSON.parse(row.dataset.deps || "[]"),
        warning: !!find(row, ".universe-warning"),
        verified: !!find(row, ".universe-hit"),
        card: cards.find((c) => c.dataset.shotCard === id2)
      };
    });
    let seconds = 0;
    const local = boot.shots.map((shot, i) => {
      const frame = Math.round(seconds * boot.project.fps);
      seconds += shot.durationSec;
      return { id: shot.id, frame, deps: [], warning: false, verified: false, card: cards[i] };
    });
    const demo = Array.from({ length: 7 }, (_, i) => ({
      id: String(i + 39).padStart(3, "0"),
      frame: i * 72,
      deps: i ? [String(i + 38).padStart(3, "0")] : [],
      warning: i === 3,
      verified: false
    }));
    let cuts = episode.length ? episode : local, index = 0, filter = 0, mode = "review";
    const current = () => cuts[index];
    const choices = /* @__PURE__ */ new Map();
    const selected = (cut) => cut.card?.dataset.review === "通过";
    const verified = (cut) => cuts === local ? selected(cut) : cut.verified;
    const error = (cut) => cut.card?.dataset.review === "需修" || !!cut.card?.querySelector(".qa:not([hidden]) .bad");
    const matches = (cut) => [true, cut.warning, !verified(cut), verified(cut), error(cut)][filter];
    bindSheet(root, client, boot.project.fps, flash);
    const thumbs = /* @__PURE__ */ new Map();
    const statuses = ["待更新", "已核验"];
    function thumbnail(cut, button) {
      const card = cut.card;
      const image = card && find(card, ".screen img:not(.onion-skin)");
      if (card && !must(card, "[data-sheet]").hidden) {
        let thumb = thumbs.get(card);
        if (!thumb || thumb.dataset.key !== card.dataset.mediaKey) {
          if (thumb?.src) URL.revokeObjectURL(thumb.src);
          thumb = root.createElement("img");
          thumb.alt = "接触表";
          thumb.dataset.key = card.dataset.mediaKey;
          thumbs.set(card, thumb);
          const target = thumb;
          void client.loadMedia(target, "sheet", cut.id).then(() => {
            if (thumbs.get(card) !== target) URL.revokeObjectURL(target.src);
          }).catch(() => {
            thumbs.delete(card);
            target.replaceWith("接触表未载入");
          });
        }
        button.append(thumb);
      } else if (card && must(card, "video").readyState >= 2) {
        const video = must(card, "video");
        const canvas = root.createElement("canvas");
        canvas.width = 160;
        canvas.height = Math.round(160 * video.videoHeight / video.videoWidth);
        canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
        button.append(canvas);
      } else if (image) button.append(image.cloneNode());
      else {
        const frame = root.createElement("span");
        frame.className = "safe";
        frame.textContent = cuts === demo ? ["全景", "中景", "近景"][cuts.indexOf(cut) % 3] : "景别未标";
        button.append(frame);
      }
    }
    function stage() {
      const cut = current(), choice = choices.get(cut) ?? 3;
      const opposite = choice === 2 || choice === 3 && cut.warning, neutral = choice === 1;
      get("#pair").textContent = (cuts[index - 1]?.id || "起镜") + " → " + cut.id;
      get("#sight").setAttribute("d", neutral ? "M340 101H180" : (opposite ? "M245 26" : "M245 175") + "L166 101H194Z");
      get("#side").setAttribute("y", opposite ? "19" : neutral ? "125" : "193");
      get("#side").textContent = opposite ? "对侧 · 越轴" : neutral ? "轴上过渡" : "同侧";
      all(root, "#choices button").forEach((b, i) => b.setAttribute("aria-pressed", String(choice === i)));
      const dirty = /* @__PURE__ */ new Set([cut.id]);
      for (const id2 of dirty) {
        for (const item of cuts) if (item.deps.includes(id2)) dirty.add(item.id);
      }
      get("#impact").textContent = choice === 3 ? "原版标记 · " + (cut.warning ? "存在越轴" : "未标越轴") : "本页草稿 · 若采用，需复核 " + [...dirty].join("、");
    }
    all(root, "#choices button").forEach((b, i) => b.onclick = () => {
      choices.set(current(), i);
      stage();
    });
    function draw() {
      const cut = current();
      const hits = cuts.filter(matches);
      const start = Math.max(0, Math.min(hits.length - 7, hits.indexOf(cut) - 3));
      const windowCuts = hits.slice(start, start + 7);
      const total = cuts.filter(verified).length;
      get("#count").textContent = (cuts === demo ? "离线示例 · " : "") + cuts.length + " 镜总览";
      get("#scope").hidden = !episode.length || cuts === demo;
      get("#scope").textContent = cuts === local ? "整集镜头" : "工程镜头";
      get("#stats").textContent = "待更新 " + (cuts.length - total) + " · 已核验 " + total + " · 越轴 " + cuts.filter((c) => c.warning).length;
      get("#clock").textContent = cut.id + " · " + cut.frame + " 帧 / " + (cuts === local ? boot.project.fps : 24) + " fps";
      ordinal.value = String(index + 1);
      ordinal.max = String(cuts.length);
      band.setAttribute("aria-valuemax", ordinal.max);
      band.setAttribute("aria-valuenow", ordinal.value);
      band.setAttribute("aria-valuetext", get("#clock").textContent);
      band.replaceChildren(...cuts.map((c) => {
        const mark = root.createElement("span");
        mark.title = c.id;
        mark.className = error(c) || c.warning ? "red" : verified(c) ? "ok" : "";
        mark.classList.toggle("within", windowCuts.includes(c));
        mark.classList.toggle("cursor", c === cut);
        return mark;
      }));
      filters.forEach((b, i) => b.setAttribute("aria-pressed", String(filter === i)));
      const strip = get("#strip");
      strip.replaceChildren();
      if (!hits.length) strip.textContent = "没有符合条件的镜头，请切回全部。";
      for (const c of windowCuts) {
        const b = root.createElement("button");
        b.setAttribute("aria-pressed", String(c === cut));
        b.append(c.id);
        thumbnail(c, b);
        b.append(c.warning ? "△ 越轴" : error(c) ? "需修" : statuses[Number(!!verified(c))]);
        b.onclick = () => {
          select(cuts.indexOf(c));
        };
        strip.append(b);
      }
      get("#lanes").replaceChildren(...["背景", "角色", "特效", "配乐", "对白"].map((label) => {
        const lane = root.createElement("div");
        lane.append(label);
        lane.title = "五轨示意 · " + cut.id + " · " + cut.frame + " 帧";
        for (const c of windowCuts) {
          const cell = root.createElement("span");
          if (c === cut) cell.className = "active";
          lane.append(cell);
        }
        return lane;
      }));
      stage();
      primary.textContent = mode === "compose" ? get("[data-control=play]").textContent : mode === "stage" ? "审片" : cuts === demo ? "退出示例" : cut.card ? "复制指令" : "看机位";
    }
    function select(next, scroll = true) {
      index = Math.min(cuts.length - 1, Math.max(0, next));
      const cut = current();
      if (!matches(cut)) filter = 0;
      const old = find(hero, "article");
      if (old && old !== cut.card) {
        must(old, "video").pause();
        shots.prepend(old);
      }
      for (const card of cards) card.classList.toggle("selected", card === cut.card);
      if (cut.card) {
        if (old !== cut.card) hero.replaceChildren(cut.card);
      } else {
        const slate = root.createElement("div");
        slate.className = "storyboard";
        const { width, height } = boot.shots[0].monitor;
        slate.style.setProperty("--ratio", String(width / height));
        slate.textContent = "MONITOR " + width + " × " + height + " · " + cut.id + " · " + cut.frame + " 帧 · " + (cut.warning ? "180° 越轴" : "轴线未标记") + " · 无关联画面";
        hero.replaceChildren(slate);
      }
      root.dispatchEvent(new Event("cut-change"));
      draw();
      if (scroll) main.scrollTop = 0;
    }
    function switchView(next) {
      mode = next;
      root.body.dataset.view = mode;
      tabs.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === mode)));
      get("#stage").hidden = mode !== "stage";
      get("#composition").hidden = mode !== "compose";
      fold.hidden = hero.hidden = mode !== "review";
      if (hero.hidden) find(hero, "video")?.pause();
      if (mode === "compose") {
        get("#composition").append(scene);
        scene.open = true;
      } else if (scene.parentElement === get("#composition")) {
        scene.open = false;
        get(".reel").after(scene);
      }
      draw();
      main.scrollTop = 0;
    }
    tabs.forEach((tab, i) => {
      tab.onclick = () => switchView(tab.dataset.view);
      tab.onkeydown = (e) => {
        if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
        const next = tabs[(i + (e.key === "ArrowLeft" ? 2 : 1)) % 3];
        next.focus();
        next.click();
      };
    });
    primary.onclick = () => {
      const card = current().card;
      if (mode === "compose") {
        const load = find(scene, "[data-motion=load]");
        if (must(scene, "fieldset:not(.motion-io)").disabled && load) {
          flash(load.disabled ? "请选择本机镜头或等待载入完成。" : "先在合成区载入当前镜头，再播放运镜。");
          load.focus();
        } else if (!scene.open) scene.open = true;
      } else if (mode === "stage") switchView("review");
      else if (cuts === demo) {
        cuts = episode.length ? episode : local;
        select(0);
      } else if (card) must(card, "[data-copy-btn]").click();
      else switchView("stage");
    };
    get("#scope").onclick = () => {
      const prior = current().id;
      cuts = cuts === local ? episode : local;
      filter = 0;
      select(Math.max(0, cuts.findIndex((c) => c.id === prior)));
    };
    get("#sample").onclick = () => {
      if (!get("#options").hidden) get("#more").click();
      cuts = demo;
      filter = 0;
      select(3);
      switchView("stage");
    };
    get("#empty-sample").hidden = boot.studio || boot.shots.some((s) => s.monitor.previewInDom);
    get("#empty-sample").onclick = () => get("#sample").click();
    get("#tail").onclick = () => {
      const card = current().card;
      if (card && !must(card, "[data-sheet]").hidden) must(card, "[data-sheet]").click();
      else if (card && card.dataset.mediaKey) must(card, "[data-audit]").click();
      else flash("待审 · 请先在本机入箱当前镜头，再生成接触表。");
    };
    filters.forEach((b, i) => b.onclick = () => {
      filter = i;
      const first2 = cuts.findIndex(matches);
      if (first2 < 0) draw();
      else select(first2, false);
    });
    ordinal.onchange = () => {
      if (ordinal.value && ordinal.checkValidity()) select(ordinal.valueAsNumber - 1);
      else draw();
    };
    band.onclick = (e) => select(Math.floor((e.clientX - band.getBoundingClientRect().left) * cuts.length / band.clientWidth));
    band.onkeydown = (e) => {
      const targets = { Home: 0, End: cuts.length - 1, ArrowLeft: index - 1, ArrowRight: index + 1 };
      if (e.key in targets) {
        e.preventDefault();
        select(targets[e.key], false);
      }
    };
    function showShot(card, review = true) {
      cuts = episode.some((c) => c.card === card) ? episode : local;
      filter = 0;
      select(cuts.findIndex((c) => c.card === card), review);
      if (review) switchView("review");
    }
    root.addEventListener("motion-select", (e) => showShot(e.detail, false));
    root.addEventListener("select-shot", (e) => showShot(e.detail));
    root.addEventListener("media-update", draw);
    for (const card of cards) must(card, "video").addEventListener("loadeddata", draw);
    root.addEventListener("review-update", () => {
      if (cuts === local && !matches(current())) filter = 0;
      draw();
    });
    bindDelivery(root, cards, client.enabled, showShot);
    explainControls(root);
    const first = cuts.findIndex((c) => c.card);
    select(Math.max(0, first));
    switchView("review");
  }

  // skills/flow-director/studio_web/src/types/protocol.ts
  var POST_JOB_ACTIONS = [
    "rig-preview",
    "clean-patch",
    "close-loop",
    "extract-tail",
    "arc-lock",
    "render-pack",
    "making-of"
  ];
  var JOB_ACTIONS = [...POST_JOB_ACTIONS, "qa", "preview", "assemble", "export-draft"];
  var PACK04_NAMES = ["preview.mp4", "lyrics.srt", "preview.json"];
  function isShotJobAction(value) {
    return value === "rig-preview" || value === "clean-patch" || value === "close-loop" || value === "extract-tail" || value === "render-pack";
  }
  function isDockAction(value) {
    return value === "approve" || value === "preview" || value === "assemble" || value === "making-of" || value === "export-draft";
  }
  function isCloudAction(value) {
    return value === "connect" || value === "disconnect" || value === "teardown" || value === "export-bundle";
  }

  // skills/flow-director/studio_web/src/monitor-hud/render.ts
  function isHudMode(value) {
    return value === "patch" || value === "arc" || value === "play";
  }
  function setMonitorMode(card, svg, mode) {
    must(card, ".monitor").dataset.mode = mode;
    for (const button of all(card, "[data-hud]")) {
      button.setAttribute("aria-pressed", String(button.dataset.hud === mode));
    }
    const video = must(card, "video");
    if (mode !== "play") video.pause();
    video.controls = mode === "play";
    must(card, ".screen").classList.toggle("editing", mode !== "play");
    svg.setAttribute("aria-label", mode === "arc" ? "拖拽定位主体弧顶" : "拖拽框选水印区域");
  }
  var rectanglePath = ([l, t, r, b]) => "M" + l + " " + t + " H" + r + " V" + b + " H" + l + " Z";
  var area = ([l, t, r, b]) => (r - l) * (b - t);
  function drawWatermark(card, svg, box, busy) {
    const { width: w, height: h } = svg.viewBox.baseVal;
    const [l, t, r, b] = box;
    const expand = (d) => [
      Math.max(0, Math.floor(l * w) - d),
      Math.max(0, Math.floor(t * h) - d),
      Math.min(w, Math.ceil(r * w) + d),
      Math.min(h, Math.ceil(b * h) + d)
    ];
    const rect = (selector, [x, y, right, bottom]) => {
      const node = must(svg, selector);
      node.setAttribute("x", String(x));
      node.setAttribute("y", String(y));
      node.setAttribute("width", String(right - x));
      node.setAttribute("height", String(bottom - y));
    };
    const core = expand(0), fade = expand(12), ring = expand(22);
    rect(".box", core);
    rect(".fade", fade);
    must(svg, ".ring").setAttribute("d", rectanglePath(ring) + rectanglePath(fade));
    const pixels = area(ring) - area(fade);
    must(card, ".ring-count").textContent = pixels ? "环带 10 px · " + pixels + " px²" : "无干净环带 · 0 px²";
    card.classList.toggle("invalid", !pixels);
    must(card, "[data-save]").disabled = busy || !pixels;
    must(card, ".coordinates").textContent = JSON.stringify(box);
  }
  function roundEven(value) {
    const lower = Math.floor(value);
    if (value - lower !== 0.5) return Math.round(value);
    return lower % 2 === 0 ? lower : lower + 1;
  }
  function setArcTarget(svg, target) {
    const { width, height } = svg.viewBox.baseVal;
    must(svg, ".target").setAttribute(
      "transform",
      "translate(" + target[0] * width + " " + target[1] * height + ")"
    );
  }
  function drawArc(card, svg, target, anchor, maxZoom) {
    const { width, height } = svg.viewBox.baseVal;
    const factors = [0, 1].map((i) => {
      const t = target[i], s = anchor[i];
      return s === t ? 1 : s < t ? t / s : (1 - t) / (1 - s);
    });
    const zoom = Math.min(maxZoom, Math.max(1, ...factors));
    const crop = must(svg, ".crop");
    const pin = must(svg, ".pin");
    let limited = false;
    for (const [i, size] of [width, height].entries()) {
      const axis2 = i === 0 ? 0 : 1;
      const full = roundEven(size * zoom);
      const delta = roundEven(anchor[axis2] * full) - roundEven(target[axis2] * size);
      const origin = Math.max(0, Math.min(full - size, delta));
      limited ||= origin !== delta;
      crop.setAttribute(axis2 ? "y" : "x", String(origin * size / full));
      crop.setAttribute(axis2 ? "height" : "width", String(size * size / full));
      pin.setAttribute(axis2 ? "cy" : "cx", String(anchor[axis2] * size));
    }
    const pair = ([x, y]) => x.toFixed(3) + ", " + y.toFixed(3);
    must(card, ".anchor-readout").textContent = "源 " + pair(anchor) + " · 目标 " + pair(target) + " · zoom " + zoom.toFixed(3) + "×" + (limited ? " · 已达过扫上限" : "");
  }
  function displayVideo(card, visible) {
    const video = must(card, "video");
    if (!visible) video.pause();
    video.hidden = !visible;
    must(card, ".screen").classList.toggle("video", visible);
    must(card, "[data-switch]").textContent = visible ? "参考原画" : "查看视频";
    must(card, ".variants").hidden = !visible || must(card, ".ready").hidden;
    const play = find(card, "[data-hud=play]");
    if (play) {
      play.hidden = !visible;
      if (visible) play.click();
      else if (must(card, ".monitor").dataset.mode === "play") {
        must(card, "[data-hud=arc]").click();
      }
    }
  }

  // skills/flow-director/studio_web/src/monitor-hud/interaction.ts
  var clamp = (value) => +Math.min(1, Math.max(0, value)).toFixed(6);
  function decodeTuple(raw, count2) {
    const value = JSON.parse(raw ?? "null");
    if (!Array.isArray(value) || value.length !== count2) throw new Error("无效的监视器坐标");
    return value;
  }
  function coordinate(value) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new Error("无效的监视器坐标");
    }
    return value;
  }
  function decodePoint(raw) {
    const [x, y] = decodeTuple(raw, 2);
    return [coordinate(x), coordinate(y)];
  }
  function decodeAnchor(raw) {
    const value = JSON.parse(raw ?? "null");
    if (!Array.isArray(value) || value.length !== 2 && value.length !== 3) {
      throw new Error("无效的监视器坐标");
    }
    const point = [coordinate(value[0]), coordinate(value[1])];
    if (value.length === 2) return point;
    const radius = value[2];
    if (typeof radius !== "number" || !Number.isFinite(radius) || radius < 0.05 || radius > 0.5) {
      throw new Error("无效的监视器坐标");
    }
    return [point[0], point[1], radius];
  }
  function decodeRect(raw) {
    const [l, t, r, b] = decodeTuple(raw, 4);
    return [coordinate(l), coordinate(t), coordinate(r), coordinate(b)];
  }
  function bindWatermark(card, ports) {
    const svg = find(card, ".overlay[data-box]");
    if (!svg) return;
    const monitor = must(card, ".monitor");
    const sid = card.dataset.shotCard;
    if (!sid) throw new Error("缺少分镜标识");
    const initial2 = decodeRect(svg.dataset.box);
    const key = "box:" + sid;
    const draw = (box) => drawWatermark(card, svg, box, ports.isBusy());
    let committed = ports.read(key, initial2);
    let start = null;
    let draft = null;
    draw(committed);
    const point = (event) => {
      const bounds = svg.getBoundingClientRect();
      return [
        clamp((event.clientX - bounds.left) / bounds.width),
        clamp((event.clientY - bounds.top) / bounds.height)
      ];
    };
    const move = (event) => {
      if (!start || !event.isPrimary) return;
      const [x, y] = point(event), [a, b] = start;
      if (x === a || y === b) return;
      draft = [Math.min(x, a), Math.min(y, b), Math.max(x, a), Math.max(y, b)];
      draw(draft);
    };
    svg.onpointerdown = (event) => {
      if (!event.isPrimary || event.button !== 0 || monitor.dataset.mode !== "patch") return;
      svg.setPointerCapture(event.pointerId);
      start = point(event);
    };
    svg.onpointermove = move;
    svg.onpointerup = (event) => {
      if (!start || !event.isPrimary) return;
      move(event);
      if (draft) {
        committed = draft;
        ports.store(key, committed);
      }
      start = draft = null;
    };
    svg.onpointercancel = () => {
      if (start) {
        start = draft = null;
        draw(committed);
      }
    };
    must(card, "[data-reset]").onclick = () => {
      committed = initial2;
      draw(initial2);
      ports.store(key, initial2);
    };
    must(card, "[data-save]").onclick = () => ports.run("watermark", { shot_id: sid, watermark_box_norm: committed }, () => ports.flash(sid + " 水印框已保存"));
  }
  function bindOnion(card, index, ports) {
    const image = find(card, ".onion-skin");
    if (!image) return;
    const previous = ports.cards[index - 1];
    if (!previous) throw new Error("缺少前镜叠影来源");
    const toggle = must(card, "[data-onion]");
    const slider = must(card, "[data-opacity]");
    const source = must(card, ".onion-source");
    const output = must(card, ".onion-tools output");
    const opacity = () => {
      image.style.opacity = String(Number(slider.value) / 100);
      output.textContent = slider.value + "%";
    };
    slider.oninput = opacity;
    opacity();
    toggle.onclick = async () => {
      if (!image.hidden) {
        image.hidden = true;
        toggle.setAttribute("aria-pressed", "false");
        source.textContent = "";
        return;
      }
      toggle.disabled = true;
      try {
        if (ports.isStudio && previous.dataset.relay === "true") {
          await ports.loadMedia(image, "relay", previous.dataset.shotCard);
          await image.decode();
          source.textContent = "前镜净尾帧";
        } else {
          throw new Error("暂无前镜尾帧");
        }
      } catch (error) {
        const ref = find(previous, ".screen img:not(.onion-skin)");
        if (!ref) return ports.flash((error instanceof Error ? error.message : "暂无前镜尾帧") + " · 无可用参考原画");
        if (image.src.startsWith("blob:")) URL.revokeObjectURL(image.src);
        image.src = ref.src;
        source.textContent = "前镜参考原画";
      } finally {
        toggle.disabled = false;
      }
      image.hidden = false;
      toggle.setAttribute("aria-pressed", "true");
    };
  }
  function bindArc(card, index, ports) {
    const svg = find(card, ".overlay[data-anchor]");
    if (!svg) return;
    const target = decodePoint(svg.dataset.target);
    const anchor = decodeAnchor(svg.dataset.anchor);
    const maxZoom = Number(svg.dataset.maxZoom);
    const sid = card.dataset.shotCard;
    if (!sid) throw new Error("缺少分镜标识");
    const monitor = must(card, ".monitor");
    const { width: w, height: h } = svg.viewBox.baseVal;
    for (const button of all(card, "[data-hud]")) {
      button.onclick = () => {
        const mode = button.dataset.hud;
        if (isHudMode(mode)) setMonitorMode(card, svg, mode);
      };
    }
    setMonitorMode(card, svg, "arc");
    setArcTarget(svg, target);
    const draw = () => drawArc(card, svg, target, [anchor[0], anchor[1]], maxZoom);
    draw();
    const move = (event) => {
      if (!event.isPrimary || monitor.dataset.mode !== "arc" || !svg.hasPointerCapture(event.pointerId)) return;
      const transform = svg.getScreenCTM();
      if (!transform) return;
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
      anchor[0] = clamp(p.x / w);
      anchor[1] = clamp(p.y / h);
      draw();
    };
    svg.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0 || monitor.dataset.mode !== "arc") return;
      svg.setPointerCapture(event.pointerId);
      move(event);
    });
    svg.addEventListener("pointermove", move);
    svg.addEventListener("pointerup", move);
    must(card, "[data-arc-save]").onclick = () => {
      const saved = anchor.length === 3 ? [anchor[0], anchor[1], anchor[2]] : [anchor[0], anchor[1]];
      return ports.run("arc-lock", { shot_id: sid, arc_anchor_norm: saved }, () => ports.flash(sid + " 弧顶已保存"));
    };
    bindOnion(card, index, ports);
  }
  function bindMonitorHud(card, index, ports) {
    bindWatermark(card, ports);
    bindArc(card, index, ports);
  }

  // skills/flow-director/studio_web/src/monitor-hud/qa-view.ts
  function showMediaModal(modal, target, title) {
    must(modal, "#modal-title").textContent = title;
    for (const element of all(modal, "img,video,pre")) {
      element.hidden = !element.matches(target);
    }
    modal.showModal();
  }
  function renderGate2Readings(card, report) {
    const panel = must(card, ".qa");
    const f = report.frames, a = report.audio, d = f.frame_displacements || [];
    const jitter = f.jitter_frame_indices?.length || 0;
    const collapse = f.collapse_frame_indices?.length || 0;
    const seamValue = f.seam_mse;
    const seam = typeof seamValue === "number" && Number.isFinite(seamValue) ? seamValue.toFixed(2) + " · " + (f.loop_seamless ? "可循环" : "接缝超限") : "未测";
    const count2 = d.length + 1;
    card.dataset.frames = String(count2);
    const max = d.reduce((higher, next) => Math.max(higher, next), 0);
    must(panel, "polyline").setAttribute("points", "0,50 " + d.map((v, i) => 500 * (i + 1) / Math.max(1, d.length) + "," + (50 - 48 * v / Math.max(1, max))).join(" "));
    const range = must(panel, "rect");
    range.setAttribute("x", String(500 * f.best_start_frame / count2));
    range.setAttribute("width", String(500 * (f.best_end_frame + 1 - f.best_start_frame) / count2));
    const contamination = a.tonal_contamination_score;
    const score = typeof contamination === "number" && Number.isFinite(contamination) ? Math.round(100 * (1 - contamination)) : null;
    const readings = must(panel, ".readings");
    readings.textContent = "位移峰值 " + max.toFixed(2) + " · 跳帧 " + jitter + " · 崩坏 " + collapse + " · 截尾窗 " + f.trim_start_sec.toFixed(2) + "–" + f.trim_end_sec.toFixed(2) + " s · seam_mse " + seam + " · ASMR 纯净度 " + (a.has_audio === false ? "无音轨" : (score === null ? "未测 " : score + "% ") + (a.mute_original ? "静音" : "保留"));
    readings.classList.toggle("bad", Boolean(a.mute_original) || Boolean(collapse));
    must(panel, ".purity").style.setProperty("--score", (score ?? 0) + "%");
    panel.hidden = false;
    must(card, "[data-sheet]").hidden = false;
  }

  // skills/flow-director/studio_web/src/inspector/index.ts
  function bindCopy(root, flash) {
    const copy = async (source) => {
      const text = source.textContent ?? "";
      let ok = false;
      try {
        const clipboard = root.defaultView?.navigator.clipboard;
        if (!clipboard) throw new Error("Clipboard unavailable");
        await clipboard.writeText(text);
        ok = true;
      } catch {
        const box = root.createElement("textarea");
        box.value = text;
        box.style.cssText = "position:fixed;inset:auto 5% 100px;width:90%;height:100px;z-index:10;background:var(--slot);color:var(--text);border:1px solid var(--amber)";
        root.body.append(box);
        box.select();
        box.onblur = () => box.remove();
        try {
          ok = root.execCommand("copy");
        } catch {
          ok = false;
        }
        if (ok) box.remove();
      }
      flash(ok ? "已复制到剪贴板" : "已选中，请按 Ctrl+C");
      return ok;
    };
    for (const button of all(root, "[data-copy]")) {
      button.onclick = () => {
        const selector = button.dataset.copy;
        const source = selector ? find(button.closest("article") || root, selector) : null;
        if (source) void copy(source);
      };
    }
    return copy;
  }
  function bindInspector(options) {
    const { root, cards, modal, prefs, isStudio, isBusy, run, loadMedia, copy, flash, show, refresh } = options;
    let inboxCount = 0, sheetRequest = 0;
    root.addEventListener("cut-change", () => {
      sheetRequest++;
    });
    function progress() {
      const archived = all(root, "[data-done-check]:checked").length;
      must(root, "#progress").textContent = "已复制 " + all(root, ".is-copied").length + "/" + cards.length + (isStudio ? "　入箱 " + inboxCount : "　归档 " + archived) + "/" + cards.length;
      if (isStudio) must(root, "#inbox").textContent = "已下载归档 " + archived + " / " + cards.length;
    }
    const hudPorts = {
      cards,
      isStudio,
      isBusy,
      read: prefs.read,
      store: prefs.store,
      run,
      flash,
      loadMedia
    };
    cards.forEach((card, index) => {
      const sid = card.dataset.shotCard ?? "";
      if (!sid) return;
      const check = must(card, "[data-done-check]");
      const button = must(card, "[data-copy-btn]");
      const expand = must(card, "[data-expand]");
      expand.onclick = () => {
        const open = expand.getAttribute("aria-expanded") !== "true";
        expand.setAttribute("aria-expanded", String(open));
        expand.textContent = open ? "收起指令" : "展开 5 段指令";
      };
      check.checked = prefs.read("done:" + sid, false);
      card.classList.toggle("is-done", check.checked);
      check.onchange = () => {
        card.classList.toggle("is-done", check.checked);
        prefs.store("done:" + sid, check.checked);
        progress();
      };
      function copied() {
        button.classList.add("is-copied");
        button.classList.remove("primary");
        button.textContent = "已复制 Prompt";
        progress();
      }
      if (prefs.read("copied:" + sid, false)) copied();
      button.onclick = async () => {
        const ok = await copy(must(card, ".prompt-code"));
        if (ok) {
          copied();
          prefs.store("copied:" + sid, true);
        }
      };
      bindMonitorHud(card, index, hudPorts);
      for (const job of all(card, "[data-job]")) {
        job.onclick = () => {
          const action = job.dataset.job;
          if (!isShotJobAction(action)) return;
          const data = { shot_id: sid };
          if (action === "extract-tail" && cards[index + 1]) data.bind_next_shot = true;
          void run(action, data, () => flash(sid + " · " + job.textContent + "完成"));
        };
      }
      const wire = find(card, "[data-wireframe]");
      if (wire) wire.onclick = async () => {
        try {
          await loadMedia(must(modal, "video"), "media", sid, "wireframe");
          show("video", sid + " · 线框预演");
        } catch (error) {
          flash(errorMessage(error));
        }
      };
      const video = must(card, "video");
      const toggle = must(card, "[data-switch]");
      const variants = all(card, "[data-variant]");
      async function view(variant) {
        const key = card.dataset.mediaKey;
        const position = video.currentTime;
        for (const control of [toggle, ...variants]) control.disabled = true;
        try {
          await loadMedia(video, "media", sid, variant);
          if (card.dataset.mediaKey !== key) {
            URL.revokeObjectURL(video.src);
            video.removeAttribute("src");
            return;
          }
          video.currentTime = position;
          variants.forEach((choice) => choice.setAttribute("aria-pressed", String(choice.dataset.variant === variant)));
          if (video.hidden) displayVideo(card, true);
        } catch (error) {
          flash(errorMessage(error));
          void refresh();
        } finally {
          for (const control of [toggle, ...variants]) control.disabled = false;
        }
      }
      variants.forEach((choice) => {
        choice.onclick = () => {
          const variant = choice.dataset.variant;
          if (variant === "raw" || variant === "processed") void view(variant);
        };
      });
      toggle.onclick = () => {
        if (video.hidden && !video.src) void view(must(card, ".ready").hidden ? "raw" : "processed");
        else displayVideo(card, video.hidden);
      };
      must(card, "[data-sheet]").onclick = async () => {
        const key = card.dataset.mediaKey;
        const ticket = ++sheetRequest;
        try {
          const pending = root.createElement("img");
          await loadMedia(pending, "sheet", sid);
          if (ticket !== sheetRequest || key !== card.dataset.mediaKey || modal.open) {
            URL.revokeObjectURL(pending.src);
            return;
          }
          const image = must(modal, "img");
          if (image.src.startsWith("blob:")) URL.revokeObjectURL(image.src);
          image.src = pending.src;
          show("img", sid + " · 12 帧质检接触表");
          modal.dispatchEvent(new CustomEvent("sheet-open", { detail: card }));
        } catch (error) {
          flash(errorMessage(error));
        }
      };
      must(card, "[data-audit]").onclick = () => {
        void run("qa", { shot_id: sid }, (report) => {
          renderGate2Readings(card, report);
          flash(sid + " 质检完成");
        });
      };
    });
    progress();
    function updateStatus(statuses) {
      let count2 = 0;
      for (const card of cards) {
        const status = statuses.find((shot) => shot.shot_id === card.dataset.shotCard);
        if (!status) continue;
        if (status.inbox) count2++;
        const wire = find(card, "[data-wireframe]");
        if (wire) wire.disabled = !status.wireframe;
        card.dataset.relay = String(status.relay_tail);
        must(card, ".ready").hidden = !status.processed;
        const patch = find(card, '[data-job="clean-patch"]');
        if (patch) patch.hidden = !status.can_patch;
        const palette = find(card, ".palette");
        if (palette) palette.replaceChildren(...Object.entries(status.palette_hex).map(([key, hex]) => {
          const dot = root.createElement("i");
          dot.style.backgroundColor = hex;
          dot.title = key + " " + hex;
          return dot;
        }));
        const mediaKey = status.media_key || "";
        if (card.dataset.mediaKey !== mediaKey) {
          const video = must(card, "video");
          if (video.src) {
            video.pause();
            URL.revokeObjectURL(video.src);
            video.removeAttribute("src");
            video.load();
          }
          displayVideo(card, false);
          delete card.dataset.review;
          card.dataset.mediaKey = mediaKey;
          must(card, "[data-sheet]").textContent = "接触表 · 待审";
        }
        must(card, "[data-switch]").hidden = !status.inbox;
        if (status.qa) renderGate2Readings(card, status.qa);
        else {
          must(card, ".qa").hidden = true;
          must(card, "[data-sheet]").hidden = true;
        }
      }
      inboxCount = count2;
      progress();
    }
    return { updateStatus };
  }

  // skills/flow-director/studio_web/src/job-drawer/client.ts
  function createStudioClient(root, allowStudio) {
    const view = root.defaultView;
    const token = root.querySelector('meta[name="flow-token"]')?.content ?? "";
    const enabled = Boolean(allowStudio && token && /^https?:$/.test(view?.location.protocol ?? ""));
    async function request(route, data, strictLocal = false, writeMotion = false) {
      if (!enabled || !view) throw new Error("离线导演板不连接 Studio");
      const headers = { "X-Flow-Token": token };
      const options = { headers };
      if (strictLocal) Object.assign(options, { mode: "same-origin", redirect: "error", cache: "no-store" });
      if (data) {
        options.method = writeMotion ? "PATCH" : "POST";
        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(data);
      }
      const res = await view.fetch("/api/" + route, options);
      if (!res.ok) {
        const value = await res.json();
        const message = value && typeof value === "object" && "error" in value ? value.error : null;
        const reason = typeof message === "string" && message ? message : "请求失败";
        throw new Error(strictLocal && !/^[a-z][a-z0-9_]{1,64}$/.test(reason) ? "local_request_failed" : reason);
      }
      return res;
    }
    async function json(route, data) {
      return await (await request(route, data)).json();
    }
    async function localJson(route, data) {
      return await (await request(route, data, true)).json();
    }
    async function localZip(intent, revision) {
      const res = await request("f1/manual", { op: "export", intent, revision }, true);
      const length = res.headers.get("Content-Length") ?? "";
      const n = Number(length);
      if (res.headers.get("Content-Type") !== "application/zip" || !/^\d{1,8}$/.test(length) || n < 22 || n > 16 * 1024 * 1024) throw new Error("invalid_local_zip");
      const blob = await res.blob();
      const prefix = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      if (blob.size !== n || [80, 75, 3, 4].some((v, i) => prefix[i] !== v)) throw new Error("invalid_local_zip");
      return blob;
    }
    const loadMedia = async (target, kind, sid, variant) => {
      let route = kind + (sid ? "?shot_id=" + encodeURIComponent(sid) : "");
      if (variant) route += (sid ? "&" : "?") + "variant=" + variant;
      const blob = await (await request(route)).blob();
      if (target.src.startsWith("blob:")) URL.revokeObjectURL(target.src);
      target.src = URL.createObjectURL(blob);
    };
    return {
      enabled,
      state: () => json("state"),
      job: (jobId) => json("job?job_id=" + encodeURIComponent(jobId)),
      submit(action, data) {
        return json("job", { action, ...data });
      },
      write(action, data) {
        return json(action, data);
      },
      cloudStatus: () => json("colab"),
      cloudAction: (data) => json("colab", data),
      exportCloudBundle: () => json("colab", { action: "export-bundle" }),
      motion: async (data, write) => (await request("scene-motion", data, true, write)).json(),
      localExports: {
        f1Preview: (shotIds) => localJson("f1/manual", { op: "preview", purpose: "manual_ingredients", shot_ids: shotIds }),
        f1Confirm: (intent, revision, challenge) => localJson(
          "f1/manual",
          { op: "confirm", intent, revision, ...challenge === void 0 ? {} : { challenge } }
        ),
        f1Download: localZip,
        pvReview: (planId) => localJson("pv", { op: "review", plan_id: planId }),
        pvMaterialize: (planId, reviewId, snapshot) => localJson("pv", {
          op: "materialize",
          plan_id: planId,
          review_id: reviewId,
          snapshot_sha256: snapshot,
          confirmation: "materialize-local-pv"
        }),
        pvJob: (jobId) => {
          if (!/^[a-f0-9]{24}$/.test(jobId)) throw new Error("invalid_pv_job");
          return localJson("job?job_id=" + encodeURIComponent(jobId));
        }
      },
      loadMedia
    };
  }

  // skills/flow-director/studio_web/src/job-drawer/index.ts
  function createJobDrawer(options) {
    const { root, cards, modal, client, refresh, flash, show } = options;
    const view = root.defaultView;
    const jobBar = must(root, "#job-bar");
    const approved = must(root, '[data-action="approve"]').disabled;
    let busy = false;
    function lockWrites(locked2) {
      busy = locked2;
      const selectors = "[data-job],[data-action],[data-audit],[data-save],[data-arc-save]";
      for (const button of all(root, selectors)) {
        const card = button.closest("article");
        const job = button.dataset.job;
        const needsMedia = button.hasAttribute("data-audit") || !!job && job !== "render-pack" && job !== "rig-preview";
        button.disabled = locked2 || button.dataset.action === "approve" && approved || needsMedia && !card?.dataset.mediaKey || button.hasAttribute("data-save") && !!card?.classList.contains("invalid");
      }
    }
    async function track(initial2) {
      const started = performance.now();
      let job = initial2;
      jobBar.hidden = false;
      do {
        const pct = job.progress_pct;
        const progress = must(jobBar, "progress");
        must(root, "#tasks").hidden = false;
        must(jobBar, "span").textContent = job.action + " · " + (job.stage || "queued");
        if (pct == null) progress.removeAttribute("value");
        else progress.value = pct;
        must(jobBar, "output").textContent = (pct == null ? "" : pct + "% · ") + ((performance.now() - started) / 1e3).toFixed(1) + " s";
        jobBar.classList.toggle("bad", job.status === "failed");
        if (job.status === "failed") throw new Error(job.error);
        if (job.status === "succeeded") return job.result;
        await new Promise((resolve) => setTimeout(resolve, 180));
        job = await client.job(job.job_id);
      } while (true);
    }
    async function locked(task) {
      if (busy) return flash("当前任务仍在运行");
      lockWrites(true);
      try {
        await task();
      } catch (error) {
        flash(errorMessage(error), 8500);
      } finally {
        lockWrites(false);
        await refresh();
      }
    }
    const run = async (action, data, onSuccess) => {
      await locked(async () => {
        const result = action === "approve" ? await client.write("approve", data) : action === "watermark" ? await client.write("watermark", data) : await track(await client.submit(action, data));
        await onSuccess(result);
      });
    };
    async function delivered(action, result) {
      if (action === "approve") {
        view?.location.reload();
        return;
      }
      if (action === "preview" || action === "making-of") {
        const video = must(modal, "video");
        await client.loadMedia(video, action);
        show("video", action === "preview" ? "2s 极速预览成片" : "一鱼两吃 · 分屏幕后花絮");
        if (action === "making-of") {
          try {
            await video.play();
          } catch (error) {
            if (!error || typeof error !== "object" || !("name" in error) || error.name !== "NotAllowedError") throw error;
          }
        }
      } else {
        const path = "path" in result ? result.path : void 0;
        if (action === "export-draft") must(root, "#receipt").textContent = "已生成剪映草稿 · jianying_draft · 导入待确认";
        flash(path ? "已交付 · " + path : action + " 已完成", 8500);
      }
    }
    function resume(job) {
      return locked(async () => delivered(job.action, await track(job)));
    }
    function bindDock() {
      for (const button of all(root, "[data-action]")) {
        button.onclick = () => {
          const action = button.dataset.action;
          if (!isDockAction(action)) return;
          if (action === "approve") {
            if (!view?.confirm("确认批准本页 Gate 0 报价并回写工程单？")) return;
            const data = {};
            if (root.body.dataset.high === "1") {
              if (!view.confirm("本次超过单次积分阈值。请再次确认高额报价。")) return;
              data.double_confirmed = true;
            }
            void run(action, data, (result) => delivered(action, result));
            return;
          }
          if (action === "making-of") {
            const ref = find(root, 'article.selected[data-media-key]:not([data-media-key=""])') || cards.find((card) => card.dataset.mediaKey);
            const data = {};
            if (ref?.dataset.shotCard) data.reference_shot_id = ref.dataset.shotCard;
            void run(action, data, (result) => delivered(action, result));
            return;
          }
          void run(action, {}, (result) => delivered(action, result));
        };
      }
    }
    function bindCloud() {
      const toggle = must(root, "#cloud-toggle"), cloud = must(root, "#cloud");
      const secret = must(root, "#secret");
      let cloudBusy = false;
      const timer = must(root, "#timer"), environment = must(root, "#env");
      let since = NaN, connected = false;
      function tick() {
        if (!Number.isFinite(since)) return;
        timer.hidden = false;
        timer.textContent = (connected ? "" : "已断开 · 未确认销毁 · ") + "本次连接已计时 " + Math.max(0, Math.floor((Date.now() - since) / 6e4)) + " 分钟 · 断开后云端仍计费";
      }
      view?.setInterval(tick, 15e3);
      function cloudState(state) {
        connected = state.connected;
        environment.classList.toggle("connected", connected);
        environment.textContent = connected ? "已连接" : "未连接";
        if (state.connected_since_iso) since = Date.parse(state.connected_since_iso);
        if (state.destroyed) since = NaN;
        timer.hidden = false;
        timer.textContent = state.destroyed ? "已收到实例销毁回执" : "计时未采集 · 断开后云端仍计费";
        tick();
        toggle.classList.toggle("connected", state.connected);
        must(root, "#cloud-status").textContent = state.connected ? state.gpu_tier + " · " + state.remote_host + " → " + state.listen_url + (state.drive_synced ? " · Drive 已连接" : "") : state.drive_synced ? "Drive 已同步 · 已请求释放实例" : "本机未连接";
        must(root, "[data-cloud=connect]").disabled = state.connected;
        for (const button of all(root, "[data-cloud=disconnect],[data-cloud=teardown]")) {
          button.disabled = !state.connected;
        }
      }
      async function manageCloud(action) {
        if (cloudBusy) return;
        if (action === "teardown" && !view?.confirm("确认停止 ComfyUI、同步 Drive 并销毁 GPU 实例？")) return;
        cloudBusy = true;
        try {
          if (action === "connect") {
            const token = secret.value.trim();
            secret.value = "";
            const remoteUrl = must(root, "#tunnel").value.trim();
            cloudState(await client.cloudAction({ action, remote_url: remoteUrl, token }));
          } else if (action === "export-bundle") {
            const result = await client.exportCloudBundle();
            flash("已导出 · " + result.notebook, 9500);
          } else {
            cloudState(await (action ? client.cloudAction({ action }) : client.cloudStatus()));
          }
        } catch (error) {
          flash(errorMessage(error), 8e3);
          if (action !== "export-bundle") {
            cloudState({ connected: false });
            environment.textContent = "失联";
            must(root, "#cloud-status").textContent = "连接状态未知，请核对云端实例或断开本机后重试。";
            must(root, "[data-cloud=disconnect]").disabled = false;
          }
        } finally {
          cloudBusy = false;
        }
      }
      view?.setInterval(() => {
        if (connected && !root.hidden) void manageCloud();
      }, 3e4);
      toggle.onclick = () => {
        cloud.hidden = !cloud.hidden;
        toggle.setAttribute("aria-expanded", String(!cloud.hidden));
        if (cloud.hidden) secret.value = "";
        else {
          must(root, "main").scrollTop = 0;
          void manageCloud();
        }
      };
      for (const button of all(root, "[data-cloud]")) {
        button.onclick = () => {
          if (isCloudAction(button.dataset.cloud)) void manageCloud(button.dataset.cloud);
        };
      }
      void manageCloud();
    }
    return { run, isBusy: () => busy, lockWrites, resume, bindDock, bindCloud };
  }

  // skills/flow-director/studio_web/src/local-exports/index.ts
  var id = (v) => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(v);
  var sha = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
  var lowerHex = (v, n) => typeof v === "string" && v.length === n && /^[a-f0-9]+$/.test(v);
  var record = (v) => v !== null && typeof v === "object" && !Array.isArray(v) ? v : null;
  var count = (v, max) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max;
  var bad = () => {
    throw new Error("invalid_local_response");
  };
  function reviewQuote(value, selected) {
    const o = record(value);
    if (!o || !id(o.intent) || !sha(o.revision) || typeof o.requires_second_confirmation !== "boolean" || typeof o.available_for_local_confirmation !== "boolean" || !Array.isArray(o.rows) || o.rows.length !== selected.length || !Array.isArray(o.blockers) || o.flow_credits !== null && !count(o.flow_credits, 64e9) || o.cny_fen !== 0 || o.usd_cents !== null) return bad();
    const remaining = new Set(selected);
    for (const row of o.rows) {
      const r = record(row);
      if (!r || !id(r.shot_id) || !remaining.delete(r.shot_id) || r.mode !== "veo_ingredients" || r.provider_tier !== "tier3_commercial_hero" || r.currency !== "flow_credits") return bad();
    }
    return {
      intent: o.intent,
      revision: o.revision,
      credits: o.flow_credits,
      high: o.requires_second_confirmation,
      ready: o.available_for_local_confirmation && o.flow_credits !== null && o.blockers.length === 0
    };
  }
  function readReview(value) {
    const o = record(value);
    if (!o || o.status !== "review_only" || o.pack_id !== "pack_04_anime_book_pv" || o.asset_bytes_verified !== false || !lowerHex(o.review_id, 32) || !sha(o.snapshot_sha256) || !count(o.input_count, 32) || o.expires_in_seconds !== 180 || !Array.isArray(o.artifacts) || o.artifacts.length !== PACK04_NAMES.length || PACK04_NAMES.some((name) => !o.artifacts.includes(name))) return bad();
    const label = o.profile === "landscape_60" ? "横屏 60 fps" : o.profile === "portrait_50" ? "竖屏 50 fps" : bad();
    return {
      correlation: o.review_id,
      snapshot: o.snapshot_sha256,
      deadline: performance.now() + 18e4,
      label,
      inputs: o.input_count
    };
  }
  function bindLocalExports(root, client, shotIds, legacyBusy, lockLegacy) {
    const panel = root.querySelector("#flow-local-exports");
    const view = root.defaultView;
    if (!panel || !view || !client.enabled) return;
    const pvPlan = panel.dataset.pvPlan;
    const f1Enabled = panel.dataset.f1 === "1";
    const pvEnabled = typeof pvPlan === "string" && /^[a-z][a-z0-9_-]{0,31}$/.test(pvPlan);
    if (!f1Enabled && !pvEnabled) return;
    const api = client.localExports;
    let busy = false;
    let active = true;
    let refreshF1 = () => {
    };
    let refreshPv = () => {
    };
    view.addEventListener("pagehide", () => {
      active = false;
    }, { once: true });
    const refresh = () => {
      refreshF1();
      refreshPv();
    };
    function element(parent, tag, label = "") {
      const e = root.createElement(tag);
      e.textContent = label;
      parent.append(e);
      return e;
    }
    function status(parent, lane) {
      const out = element(parent, "output");
      out.dataset.localView = lane;
      out.setAttribute("role", "status");
      return out;
    }
    const set = (out, state, text) => {
      out.dataset.localState = state;
      out.textContent = text;
    };
    function button(parent, action, label, run2) {
      const b = element(parent, "button", label);
      b.type = "button";
      b.dataset.localAction = action;
      b.addEventListener("click", (event) => {
        if (event.isTrusted && !b.disabled) run2();
      });
      return b;
    }
    async function run(out, fail, task) {
      if (!active || busy || legacyBusy()) return;
      busy = true;
      refresh();
      try {
        await task();
      } catch {
        fail();
        set(out, "error", "本地操作未完成。请重新查看当前状态，不会自动重试。");
      } finally {
        busy = false;
        refresh();
      }
    }
    if (f1Enabled) {
      const group = element(panel, "fieldset");
      element(group, "legend", "Flow Ingredients · 本地草案");
      const label = element(group, "label", "选择镜头");
      const select = element(label, "select");
      select.dataset.f1Selection = "1";
      select.multiple = true;
      select.size = 3;
      const choices = new Set(shotIds.filter(id));
      for (const shot of choices) {
        const option = element(select, "option", shot);
        option.value = shot;
      }
      const out = status(group, "f1");
      set(out, "idle", "Veo 3.1 Lite Ingredients · 720p · 8 秒。仅生成离线 ZIP，不上传或扣费。");
      let q = null;
      let challenge;
      let phase = "idle";
      const clear = () => {
        q = null;
        challenge = void 0;
        phase = "idle";
      };
      select.addEventListener("change", () => {
        clear();
        set(out, "idle", "镜头已更改，请先预览报价。");
        refresh();
      });
      const preview = button(group, "f1-preview", "预览报价", () => void run(out, clear, async () => {
        const selected = Array.from(select.selectedOptions, (o) => o.value);
        clear();
        if (selected.length < 1 || selected.length > 16 || selected.some((v) => !choices.has(v))) return bad();
        const next = reviewQuote(await api.f1Preview(selected), selected);
        q = next;
        if (!next.ready) {
          set(out, "blocked", "当前报价或预算未核准，不能确认或导出。");
          return;
        }
        phase = "quoted";
        set(out, "quoted", "预计上限 " + next.credits + " Flow 积分（尚未扣费）。请确认此本地打包报价。");
      }));
      const confirm = (second) => void run(out, clear, async () => {
        const current = q;
        if (!current || !current.ready || (second ? phase !== "high" || !challenge : phase !== "quoted")) return bad();
        const result = record(await api.f1Confirm(current.intent, current.revision, second ? challenge : void 0));
        if (!result || result.intent !== current.intent || result.revision !== current.revision) return bad();
        if (!second && current.high) {
          if (result.status !== "high_confirmation_required" || !id(result.challenge)) return bad();
          challenge = result.challenge;
          phase = "high";
          set(out, "high", "已超过当前单次阈值，请单独再次确认。");
          return;
        }
        if (result.status !== "approved_for_local_pack") return bad();
        challenge = void 0;
        phase = "approved";
        set(out, "approved", "只批准了本地打包。可点击下方按钮导出一次。");
      });
      const primary = button(group, "f1-confirm", "确认报价", () => confirm(false));
      const high = button(group, "f1-high", "再次确认高额报价", () => confirm(true));
      const download = button(group, "f1-zip", "下载本地 Ingredients ZIP", () => void run(out, clear, async () => {
        const current = q;
        if (!current || phase !== "approved") return bad();
        clear();
        const blob = await api.f1Download(current.intent, current.revision);
        if (!active) return;
        const src = URL.createObjectURL(blob);
        const a = root.createElement("a");
        a.download = "flow_ingredients.zip";
        a.href = src;
        a.hidden = true;
        try {
          root.body.append(a);
          a.click();
        } finally {
          a.remove();
          view.setTimeout(() => URL.revokeObjectURL(src), 1500);
        }
        set(out, "downloaded", "已交付本地 ZIP。此确认已用完。");
      }));
      refreshF1 = () => {
        select.disabled = busy;
        preview.disabled = busy || select.selectedOptions.length < 1 || select.selectedOptions.length > 16;
        primary.disabled = busy || phase !== "quoted";
        high.disabled = busy || phase !== "high";
        high.hidden = phase !== "high";
        download.disabled = busy || phase !== "approved";
      };
    }
    if (pvEnabled && pvPlan !== void 0) {
      const group = element(panel, "fieldset");
      element(group, "legend", "Pack_04 · 本地预演");
      const out = status(group, "pv");
      set(out, "idle", "请先查看已配置的本地方案。不会上传素材。");
      const list = element(group, "ul");
      let current = null;
      const clear = () => {
        current = null;
        list.replaceChildren();
      };
      const review = button(group, "pv-review", "查看本地方案", () => void run(out, clear, async () => {
        clear();
        const ready = readReview(await api.pvReview(pvPlan));
        current = ready;
        set(out, "reviewed", ready.label + "，" + ready.inputs + " 个输入。该预审尚未验证素材字节，确认后才本地生成。");
        for (const name of PACK04_NAMES) element(list, "li", name);
      }));
      const publish = button(group, "pv-confirm", "确认生成本地预演", () => void run(out, clear, async () => {
        const reviewed = current;
        clear();
        if (!reviewed || performance.now() >= reviewed.deadline) {
          set(out, "expired", "预审已过期，请重新查看本地方案。");
          return;
        }
        const issued = record(await api.pvMaterialize(pvPlan, reviewed.correlation, reviewed.snapshot));
        if (!issued || issued.action !== "pack04" || issued.status !== "running" || !lowerHex(issued.job_id, 24)) return bad();
        const jobId = issued.job_id;
        const deadline = performance.now() + 12e4;
        lockLegacy(true);
        try {
          set(out, "running", "正在核对本地素材并生成预演。");
          while (active && performance.now() < deadline) {
            const job = record(await api.pvJob(jobId));
            if (!job || job.job_id !== jobId || job.action !== "pack04") return bad();
            if (job.status === "failed") return bad();
            if (job.status === "succeeded") {
              const receipt = record(job.result), files2 = record(receipt?.artifacts);
              if (!receipt || receipt.status !== "published" || receipt.pack_id !== "pack_04_anime_book_pv" || typeof receipt.durability_confirmed !== "boolean" || !files2 || Object.keys(files2).length !== PACK04_NAMES.length || !PACK04_NAMES.every((name) => sha(files2[name]))) return bad();
              for (const name of PACK04_NAMES) element(list, "li", name + " · " + files2[name]);
              set(out, receipt.durability_confirmed ? "published" : "durability-unconfirmed", receipt.durability_confirmed ? "本地预演已生成。下方仅显示文件名和 SHA-256。" : "本地预演已发布，但未确认持久化，请先检查。");
              return;
            }
            if (job.status !== "running") return bad();
            await new Promise((resolve) => view.setTimeout(resolve, 250));
          }
          if (active) set(out, "timeout", "本地作业仍可能运行，请检查状态。不会自动重试。");
        } finally {
          lockLegacy(false);
        }
      }));
      refreshPv = () => {
        review.disabled = busy;
        publish.disabled = busy || current === null;
      };
    }
    panel.hidden = false;
    refresh();
  }

  // skills/flow-director/studio_web/src/scene-draft/index.ts
  var endMs = 3e3;
  var graphW = 320;
  var graphH = 112;
  var pad = 10;
  var initial = (duration = endMs) => [
    { ms: 0, pose: [0, 0, 36], ease: [0.25, 0.1, 0.25, 1] },
    { ms: Math.floor(duration * 4 / 5), pose: [8, 0, 36], ease: [0.25, 0.1, 0.25, 1] },
    { ms: duration, pose: [12, 2, 24], ease: [0, 0, 1, 1] }
  ];
  var clamp2 = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  var axis = (a, b, u) => {
    const w = 1 - u;
    return 3 * w * w * u * a + 3 * w * u * u * b + u * u * u;
  };
  function eased(x, [x1, y1, x2, y2]) {
    if (x === 0 || x === 1) return x;
    let lo = 0, hi = 1;
    for (let k = 0; k < 48; k++) {
      const mid = (lo + hi) / 2;
      if (axis(x1, x2, mid) < x) lo = mid;
      else hi = mid;
    }
    return axis(y1, y2, (lo + hi) / 2);
  }
  function sample(keys, frame, fps) {
    const tick = frame * 1e3;
    const right = keys.findIndex((key) => key.ms * fps > tick);
    if (right < 1) return { pose: keys[right === 0 ? 0 : keys.length - 1].pose, ratio: 0 };
    const a = keys[right - 1], b = keys[right];
    const ratio = eased((tick - a.ms * fps) / ((b.ms - a.ms) * fps), a.ease);
    const mix = (k) => a.pose[k] + (b.pose[k] - a.pose[k]) * ratio;
    return { pose: [mix(0), mix(1), clamp2(mix(2), 2, 100)], ratio };
  }
  function bindSceneDraft(root, client, isBusy) {
    const anchor = root.querySelector(".panel.reel"), activeView = root.defaultView;
    const boardIconNamespace = root.querySelector(".brand > svg.icon")?.namespaceURI;
    if (!anchor || !activeView || !boardIconNamespace || root.getElementById("flow-scene-draft")) return;
    const view = activeView, ns = boardIconNamespace;
    function el(into, tag, text = "") {
      const made = root.createElement(tag);
      if (text) made.textContent = text;
      into.append(made);
      return made;
    }
    function svg(into, tag, attrs) {
      const made = root.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs)) made.setAttribute(key, value);
      into.append(made);
      return made;
    }
    const panel = root.createElement("details");
    panel.id = "flow-scene-draft";
    panel.className = "panel";
    anchor.after(panel);
    const heading = el(panel, "summary", "运镜草稿 · 仅预览/不保存");
    const scope = el(panel, "p", "仅用内置几何示例。调整不会保存、导出或改变分镜。");
    const control = el(panel, "fieldset");
    el(control, "legend", "镜头与关键帧");
    const menu = (text, name, options) => {
      const select = el(el(control, "label", text), "select");
      select.dataset.control = name;
      for (const [value, label] of options) el(select, "option", label).value = value;
      return select;
    };
    const rate = menu("帧率", "rate", [["60", "60 fps"], ["50", "50 fps"]]);
    const lens = menu("镜头", "lens", [["35", "35 mm"], ["50", "50 mm"]]);
    const which = menu("编辑关键帧", "key", [["0", "起点"], ["1", "中间"], ["2", "终点"]]);
    const numberControl = (text, name, min, max, step = 1) => {
      const input = el(el(el(control, "p"), "label", text), "input");
      input.dataset.control = name;
      Object.assign(input, { type: "number", min: String(min), max: String(max), step: String(step) });
      return input;
    };
    const time = numberControl("关键帧毫秒", "time", 0, endMs);
    const poseInputs = [
      numberControl("X 位置", "x", -32, 32),
      numberControl("Y 位置", "y", -32, 32),
      numberControl("Z 位置", "z", 2, 100)
    ];
    const handles = [
      numberControl("x1", "x1", 0, 1, 0.01),
      numberControl("y1", "y1", -2, 2, 0.01),
      numberControl("x2", "x2", 0, 1, 0.01),
      numberControl("y2", "y2", -2, 2, 0.01)
    ];
    const frameNumber = numberControl("预览帧序号", "frame", 0, 179);
    const seek = el(el(control, "label", "逐帧拖动"), "input");
    Object.assign(seek, { type: "range", min: "0", step: "1" });
    seek.dataset.control = "seek";
    const play = el(control, "button", "播放"), reset = el(control, "button", "重置草稿");
    play.type = reset.type = "button";
    play.dataset.control = "play";
    reset.dataset.control = "reset";
    const readout = el(el(panel, "p"), "output");
    readout.dataset.role = "frame-readout";
    const graph = svg(panel, "svg", {
      viewBox: "0 0 320 112",
      width: "320",
      height: "112",
      role: "img",
      "aria-label": "Cubic Bézier 曲线和两个可拖动手柄"
    });
    graph.dataset.role = "curve";
    graph.setAttribute("preserveAspectRatio", "xMidYMid meet");
    graph.style.touchAction = "none";
    const xPixel = (v) => pad + v * (graphW - 2 * pad);
    const yPixel = (v) => pad + (2 - v) * (graphH - 2 * pad) / 4;
    for (let i = 0; i <= 4; i++) {
      svg(graph, "path", {
        d: `M${xPixel(i / 4)} ${pad}V${graphH - pad} M${pad} ${yPixel(i - 2)}H${graphW - pad}`,
        stroke: "var(--muted)",
        opacity: ".35"
      });
    }
    const arms = [0, 1].map((k) => svg(graph, "line", {
      x1: String(xPixel(k)),
      y1: String(yPixel(k)),
      stroke: "var(--muted)",
      "stroke-dasharray": "4 2"
    }));
    const trace = svg(graph, "path", { fill: "none", stroke: "var(--text)", "stroke-width": "2" });
    const grab = ["var(--cyan)", "var(--amber)"].map((fill) => svg(graph, "circle", { r: "8", fill, stroke: "var(--slot)" }));
    grab[0].dataset.handle = "0";
    grab[1].dataset.handle = "1";
    graph.append(grab[0]);
    const projection = svg(panel, "svg", {
      viewBox: "0 0 320 180",
      width: "100%",
      height: "180",
      role: "img",
      "aria-label": "2.5D 视差示意，不是渲染成片"
    });
    projection.dataset.role = "planes";
    const preview = el(panel, "div");
    preview.className = "motion-preview";
    preview.append(projection, graph);
    scope.after(preview);
    const proxy = [
      { xyz: [-12, 2, -24], order: 0, w: 12, h: 8 },
      { xyz: [2, 0, 25], order: 1, w: 3, h: 2 },
      { xyz: [5, -2, 25], order: 2, w: 3, h: 2 }
    ];
    let keys = initial(), selected = 0, ordinal = 0, fps = 60, focal = 35;
    let animation = null;
    let drag = null;
    const allowed = () => Math.ceil(keys[2].ms * fps / 1e3) - 1;
    function draw() {
      const at = keys[selected];
      const out = sample(keys, ordinal, fps), [x, y, z] = out.pose;
      const [x1, y1, x2, y2] = at.ease;
      time.max = String(keys[2].ms);
      time.value = String(at.ms);
      time.disabled = selected !== 1;
      poseInputs.forEach((input, k) => input.value = String(at.pose[k]));
      handles.forEach((input, k) => {
        input.value = String(at.ease[k]);
        input.disabled = selected === keys.length - 1;
      });
      frameNumber.max = seek.max = String(allowed());
      frameNumber.value = seek.value = String(ordinal);
      readout.value = "第 " + ordinal + " 帧 · " + (ordinal * 1e3 / fps).toFixed(2) + " ms · X " + x.toFixed(3);
      readout.dataset.frame = String(ordinal);
      readout.dataset.x = x.toFixed(7);
      readout.dataset.eased = out.ratio.toFixed(9);
      trace.setAttribute("d", "M" + xPixel(0) + " " + yPixel(0) + " C" + xPixel(x1) + " " + yPixel(y1) + " " + xPixel(x2) + " " + yPixel(y2) + " " + xPixel(1) + " " + yPixel(1));
      grab.forEach((point, k) => {
        const cx = String(xPixel(at.ease[k * 2])), cy = String(yPixel(at.ease[k * 2 + 1]));
        point.setAttribute("cx", cx);
        point.setAttribute("cy", cy);
        arms[k].setAttribute("x2", cx);
        arms[k].setAttribute("y2", cy);
        arms[k].style.display = point.style.display = selected === keys.length - 1 ? "none" : "";
      });
      projection.replaceChildren();
      svg(projection, "rect", {
        x: "16",
        y: "9",
        width: "288",
        height: "162",
        fill: "none",
        stroke: "var(--muted)",
        "stroke-dasharray": "4 4"
      });
      const visible = proxy.map((p) => ({ ...p, depth: z - p.xyz[2] })).filter((p) => p.depth > 1).sort((a, b) => b.depth - a.depth || a.order - b.order);
      projection.dataset.clipped = String(proxy.length - visible.length);
      for (const plane of visible) {
        const scale = 320 * focal / 36 / plane.depth;
        const w = plane.w * scale, h = plane.h * scale;
        const left = 160 + (plane.xyz[0] - x) * scale - w / 2;
        const top = 90 - (plane.xyz[1] - y) * scale - h / 2;
        const color = ["var(--sub)", "var(--red)", "var(--cyan)"][plane.order];
        svg(projection, "rect", {
          x: String(left),
          y: String(top),
          width: String(w),
          height: String(h),
          fill: "var(--panel)",
          stroke: color,
          "stroke-width": "2",
          "data-plane": String(plane.order)
        });
        if (left < 320 && left + w > 0 && top < 180 && top + h > 0) {
          svg(projection, "text", {
            x: String(clamp2(left + w / 2, 16, 304)),
            y: String(clamp2(top + h / 2, 10, 170)),
            "text-anchor": "middle",
            "dominant-baseline": "central",
            fill: color,
            "font-size": "12",
            stroke: "var(--panel)",
            "stroke-width": "3",
            "paint-order": "stroke"
          }).textContent = ["远景", "中景", "近景"][plane.order];
        }
      }
      if (visible.length < proxy.length) readout.value += " · 近裁切 " + projection.dataset.clipped + " 层";
    }
    function pause() {
      if (animation !== null) view.cancelAnimationFrame(animation);
      animation = null;
      play.textContent = "播放";
      if (primary && root.body.dataset.view === "compose") primary.textContent = "播放";
    }
    const edit = (input, integer, apply, event = "change") => {
      input.addEventListener(event, (e) => {
        if (!e.isTrusted || input.disabled) return;
        pause();
        const value = input.valueAsNumber;
        if (Number.isFinite(value) && (!integer || Number.isInteger(value)) && value >= Number(input.min) && value <= Number(input.max)) apply(value);
        draw();
      });
    };
    edit(time, true, (ms) => {
      if (selected === 1 && ms > keys[0].ms && ms < keys[2].ms) keys[1].ms = ms;
    });
    poseInputs.forEach((input, k) => edit(input, true, (n) => keys[selected].pose[k] = n));
    handles.forEach((input, k) => edit(input, false, (n) => keys[selected].ease[k] = n));
    edit(frameNumber, true, (n) => ordinal = n);
    edit(seek, true, (n) => ordinal = n, "input");
    which.addEventListener("change", (e) => {
      if (e.isTrusted && /^[012]$/.test(which.value)) {
        pause();
        selected = Number(which.value);
        draw();
      }
    });
    lens.addEventListener("change", (e) => {
      if (e.isTrusted && (lens.value === "35" || lens.value === "50")) {
        focal = lens.value === "35" ? 35 : 50;
        draw();
      }
    });
    rate.addEventListener("change", (e) => {
      if (!e.isTrusted || rate.value !== "50" && rate.value !== "60") return;
      pause();
      const next = rate.value === "50" ? 50 : 60;
      ordinal = Math.round(ordinal * next / fps);
      fps = next;
      ordinal = Math.min(ordinal, allowed());
      draw();
    });
    reset.addEventListener("click", (e) => {
      if (!e.isTrusted) return;
      pause();
      drag = null;
      keys = initial(keys[2].ms);
      selected = ordinal = 0;
      fps = 60;
      focal = 35;
      rate.value = "60";
      lens.value = "35";
      which.value = "0";
      draw();
    });
    const primary = root.querySelector("#primary");
    function playback(e) {
      if (!e.isTrusted || !panel.open || control.disabled) return;
      if (animation !== null) {
        pause();
        return;
      }
      if (ordinal === allowed()) ordinal = 0;
      const from = ordinal, start = view.performance.now();
      play.textContent = "暂停";
      if (primary && root.body.dataset.view === "compose") primary.textContent = "暂停";
      const step = (now) => {
        if (!panel.open || !panel.isConnected) {
          pause();
          return;
        }
        ordinal = Math.min(allowed(), from + Math.max(0, Math.floor((now - start) * fps / 1e3)));
        draw();
        if (ordinal >= allowed()) pause();
        else animation = view.requestAnimationFrame(step);
      };
      animation = view.requestAnimationFrame(step);
    }
    play.addEventListener("click", playback);
    primary?.addEventListener("click", (e) => {
      if (root.body.dataset.view === "compose") playback(e);
    });
    panel.addEventListener("toggle", () => {
      if (!panel.open) {
        drag = null;
        pause();
      }
    });
    grab.forEach((handle, k) => handle.addEventListener("pointerdown", (e) => {
      if (!e.isTrusted || control.disabled || e.button !== 0 || selected === keys.length - 1) return;
      pause();
      graph.setPointerCapture(e.pointerId);
      drag = { pointer: e.pointerId, handle: k };
    }));
    graph.addEventListener("pointermove", (e) => {
      if (!e.isTrusted || drag?.pointer !== e.pointerId || selected === keys.length - 1) return;
      const matrix = graph.getScreenCTM(), k = drag.handle * 2;
      if (!matrix) return;
      const local = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
      const px = (local.x - pad) / (graphW - 2 * pad);
      const py = 2 - (local.y - pad) * 4 / (graphH - 2 * pad);
      if (!Number.isFinite(px) || !Number.isFinite(py)) return;
      keys[selected].ease[k] = Math.round(clamp2(px, 0, 1) * 100) / 100;
      keys[selected].ease[k + 1] = Math.round(clamp2(py, -2, 2) * 100) / 100;
      draw();
    });
    graph.addEventListener("lostpointercapture", () => {
      drag = null;
    });
    if (client.enabled && root.body.classList.contains("studio") && view.location.protocol === "http:" && view.location.hostname === "127.0.0.1") {
      heading.textContent = "镜头运镜 · 本地工程";
      scope.textContent = "载入当前镜头后编辑；仅保存运镜会写入工程。帧率仅用于预览。";
      const row = el(panel, "fieldset");
      row.className = "motion-io";
      control.before(row);
      el(row, "legend", "本地工程");
      const target = el(el(row, "label", "当前镜头"), "select");
      target.dataset.motion = "shot";
      const cards = Array.from(root.querySelectorAll("[data-shot-card]"));
      for (const card of cards) {
        const sid = card.dataset.shotCard ?? "";
        el(target, "option", sid).value = sid;
      }
      const reload = el(row, "button", "载入镜头");
      const save = el(row, "button", "保存运镜");
      reload.type = save.type = "button";
      reload.dataset.motion = "load";
      save.dataset.motion = "save";
      const notice = el(row, "output");
      notice.setAttribute("role", "status");
      notice.dataset.motion = "status";
      let generation = 0;
      let revision = "";
      const current = () => cards.find((card) => card.classList.contains("selected"));
      const detach = () => {
        pause();
        drag = null;
        generation++;
        revision = "";
        target.value = current()?.dataset.shotCard ?? "";
        save.disabled = control.disabled = true;
        reload.disabled = !target.value;
        notice.value = target.value ? "请先载入镜头" : "未关联工程镜头 · 请选择本机镜头";
        keys = initial();
        selected = ordinal = 0;
        which.value = "0";
        focal = 35;
        lens.value = "35";
        fps = 60;
        rate.value = "60";
        draw();
      };
      target.addEventListener("change", (e) => {
        if (!e.isTrusted) return;
        const card = cards.find((item) => item.dataset.shotCard === target.value);
        if (!card) return;
        root.dispatchEvent(new CustomEvent("motion-select", { detail: card }));
        detach();
      });
      root.addEventListener("cut-change", () => {
        if (current()?.dataset.shotCard !== target.value) detach();
      });
      for (const jump of root.querySelectorAll("[data-jump]")) {
        jump.addEventListener("click", () => {
          if (current()?.dataset.shotCard !== target.value) detach();
        });
      }
      const transfer = async (e, write) => {
        const sid = target.value;
        if (!e.isTrusted || !panel.open || !panel.isConnected || reload.disabled || !root.body.classList.contains("studio") || sid !== current()?.dataset.shotCard) return;
        if (write && (!revision || save.disabled)) return;
        if (isBusy()) {
          notice.value = "请等待当前任务结束";
          return;
        }
        const ticket = generation;
        const data = write ? { shot_id: sid, revision, keys, focal_mm: focal, preview_fps: fps } : { shot_id: sid };
        pause();
        drag = null;
        reload.disabled = save.disabled = control.disabled = true;
        notice.value = write ? "正在保存" : "正在载入";
        try {
          const reply = await client.motion(data, write);
          if (ticket !== generation) return;
          if (reply.saved !== write || reply.shot_id !== sid || !/^[0-9a-f]{64}$/.test(reply.revision) || !Array.isArray(reply.keys) || reply.keys.length !== 3) throw new Error("motion_receipt");
          keys = reply.keys;
          focal = reply.focal_mm;
          fps = reply.preview_fps;
          selected = ordinal = 0;
          rate.value = String(fps);
          lens.value = String(focal);
          which.value = "0";
          draw();
          revision = reply.revision;
          reload.disabled = save.disabled = control.disabled = false;
          notice.value = sid + (write ? " · 上次写入成功" : " · 已载入");
        } catch {
          if (ticket !== generation) return;
          revision = "";
          reload.disabled = false;
          notice.value = "工程已变化或连接失败，请重新载入";
        }
      };
      reload.addEventListener("click", (e) => void transfer(e, false));
      save.addEventListener("click", (e) => void transfer(e, true));
      detach();
    }
    draw();
  }

  // skills/flow-director/studio_web/src/timeline/index.ts
  function boardPreferences(root, projectId) {
    const prefix = "flow-director:" + projectId + ":";
    return {
      store(key, value) {
        try {
          root.defaultView?.localStorage.setItem(prefix + key, JSON.stringify(value));
        } catch {
        }
      },
      read(key, fallback) {
        try {
          const raw = root.defaultView?.localStorage.getItem(prefix + key);
          if (raw == null) return fallback;
          return JSON.parse(raw) ?? fallback;
        } catch {
          return fallback;
        }
      }
    };
  }
  function bindTimeline(root, cards, prefs) {
    const page = root.documentElement, body = root.body;
    const setTheme = (theme) => {
      page.dataset.theme = theme === "light" ? "light" : "dark";
      prefs.store("theme", page.dataset.theme);
    };
    window.__setTheme = setTheme;
    setTheme(new URLSearchParams(root.defaultView?.location.search).get("theme") || prefs.read("theme", "dark"));
    must(root, "#theme-toggle").onclick = () => setTheme(page.dataset.theme === "light" ? "dark" : "light");
    const grid = must(root, "#grid");
    const view = must(root, "#view");
    const layout = (isGrid) => {
      body.classList.toggle("grid", isGrid);
      grid.setAttribute("aria-pressed", String(isGrid));
      view.setAttribute("aria-pressed", String(!isGrid));
      prefs.store("grid", isGrid);
    };
    layout(prefs.read("grid", false));
    grid.onclick = () => layout(true);
    view.onclick = () => layout(false);
    for (const button of all(root, "[data-jump]")) {
      button.onclick = () => {
        const element = root.getElementById("shot-" + button.dataset.jump);
        if (!element || !cards.includes(element)) return;
        cards.forEach((card) => card.classList.toggle("selected", card === element));
        root.dispatchEvent(new CustomEvent("select-shot", { detail: element }));
      };
    }
  }
  function toastFor(root) {
    const toast = must(root, "#toast");
    let timer;
    return (text, delay = 4500) => {
      clearTimeout(timer);
      toast.textContent = text;
      toast.hidden = false;
      if (delay) timer = setTimeout(() => {
        toast.hidden = true;
      }, delay);
    };
  }
  function bindModalControls(root, modal, show) {
    must(root, "[data-close]").onclick = () => modal.close();
    must(root, "[data-open]").onclick = () => show("pre", "PowerShell 离线制片流水线");
    modal.onclose = () => find(modal, "video")?.pause();
  }

  // skills/flow-director/studio_web/src/types/bootstrap.ts
  var BOOTSTRAP_ID = "flow-board-state";
  var isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  function readBoardBootstrap(root) {
    const script = root.querySelector('script[type="application/json"]#' + BOOTSTRAP_ID);
    const value = JSON.parse(script?.textContent ?? "null");
    if (!isRecord(value) || value.schemaVersion !== 1 || typeof value.studio !== "boolean" || !isRecord(value.project) || typeof value.project.id !== "string" || !isRecord(value.quote) || typeof value.quote.canProceed !== "boolean" || typeof value.quote.requiresDoubleConfirm !== "boolean" || !Array.isArray(value.shots) || value.shots.some((shot, index) => !isRecord(shot) || shot.index !== index || typeof shot.id !== "string")) {
      throw new Error("Unsupported Flow board bootstrap");
    }
    return value;
  }

  // skills/flow-director/studio_web/src/state/mount.ts
  var mounted = /* @__PURE__ */ new WeakSet();
  function mountBoard(root = document) {
    if (mounted.has(root)) return;
    const view = root.defaultView;
    if (!view) return;
    const boot = readBoardBootstrap(root);
    const cards = all(root, "[data-shot-card]");
    if (root.body.dataset.project !== boot.project.id || cards.length !== boot.shots.length || cards.some((card, index) => card.dataset.shotCard !== boot.shots[index].id)) {
      throw new Error("Flow board markup does not match the bootstrap");
    }
    const modal = must(root, "#modal");
    const prefs = boardPreferences(root, boot.project.id);
    const flash = toastFor(root);
    const client = createStudioClient(root, boot.studio);
    const show = (target, title) => showMediaModal(modal, target, title);
    bindTimeline(root, cards, prefs);
    const copy = bindCopy(root, flash);
    bindModalControls(root, modal, show);
    let refreshId = 0;
    const jobs = createJobDrawer({ root, cards, modal, client, refresh, flash, show });
    const inspector = bindInspector({
      root,
      cards,
      modal,
      prefs,
      isStudio: client.enabled,
      isBusy: jobs.isBusy,
      run: jobs.run,
      loadMedia: client.loadMedia,
      copy,
      flash,
      show,
      refresh
    });
    mounted.add(root);
    if (client.enabled) root.body.classList.add("studio");
    bindSceneDraft(root, client, jobs.isBusy);
    bindDesk(root, boot, cards, client, flash);
    if (!client.enabled) return;
    jobs.bindCloud();
    void refresh();
    view.addEventListener("focus", () => {
      void refresh();
    });
    jobs.bindDock();
    bindLocalExports(root, client, boot.shots.map((shot) => shot.id), jobs.isBusy, jobs.lockWrites);
    async function refresh() {
      if (!client.enabled) return;
      const id2 = ++refreshId;
      try {
        const state = await client.state();
        if (id2 !== refreshId) return;
        inspector.updateStatus(state.shots);
        root.dispatchEvent(new Event("media-update"));
        jobs.lockWrites(jobs.isBusy());
        if (!jobs.isBusy() && state.active_job.status === "running" && state.active_job.action !== "pack04") {
          void jobs.resume(state.active_job);
        }
      } catch (error) {
        flash(errorMessage(error));
      }
    }
  }

  // skills/flow-director/studio_web/src/entry.ts
  mountBoard(document);
})();
