import { all, find, must } from "./types/dom.js";
import type { BoardBootstrap } from "./types/bootstrap.js";
import type { StudioClient } from "./job-drawer/client.js";
import { bindDelivery, bindSheet } from "./delivery.js";
import { explainControls } from "./guidance.js";

type Cut = { id: string; frame: number; warning: boolean; verified: boolean; deps: string[]; card?: HTMLElement };

export function bindDesk(root: Document, boot: BoardBootstrap, cards: HTMLElement[], client: StudioClient,
  flash: (text: string) => void): void {
  const get = (selector: string) => must(root, selector);
  const main = get("main"), hero = get("#hero"), shots = get("#shots"), band = get("#band");
  const scene = must<HTMLDetailsElement>(root, "#flow-scene-draft");
  const tabs = all<HTMLButtonElement>(root, "[data-view]");
  const filters = all<HTMLButtonElement>(root, "#filters button");
  const ordinal = must<HTMLInputElement>(root, "#ordinal");
  const fold = must<HTMLButtonElement>(root, "#fold");
  fold.onclick = () => {
    const folded = hero.classList.toggle("folded");
    fold.setAttribute("aria-expanded", String(!folded));
    fold.textContent = folded ? "展开监看" : "收起监看";
  };
  const primary = must<HTMLButtonElement>(root, "#primary");
  const q = boot.quote;
  get("#price").textContent = [q.totalFlowCredits + " 积分", q.totalCny && "¥" + q.totalCny,
    q.totalUsd && "$" + q.totalUsd].filter(Boolean).join(" · ");
  get("#reuse").textContent = "零报价 " + q.items.filter(i => !i.flow && !i.cny && !i.usd).length + " 镜";
  if (client.enabled) get("#env").textContent = "连接中";
  else get("#cloud-toggle").onclick = () => { get("#cloud").hidden = !get("#cloud").hidden; };
  for (const button of all<HTMLButtonElement>(root, "[data-panel],#more")) {
    const panel = get("#" + (button.dataset.panel || "options"));
    const peers = all(root, button.dataset.panel ? '[data-panel="' + panel.id + '"]' : "#more");
    button.setAttribute("aria-controls", panel.id);
    button.setAttribute("aria-expanded", "false");
    button.onclick = () => {
      panel.hidden = !panel.hidden;
      peers.forEach(b => b.setAttribute("aria-expanded", String(!panel.hidden)));
      if (panel.id === "cost") must<HTMLDetailsElement>(panel, "details").open = true;
      main.scrollTop = 0;
    };
  }
  get("#tasks").onclick = () => get("#job-bar").scrollIntoView({ block: "center" });
  const rows = all(root, "#flow-universe li");
  const episode: Cut[] = rows.map(row => {
    const id = must(row, "strong").textContent!;
    return { id, frame: Number(row.dataset.frame), deps: JSON.parse(row.dataset.deps || "[]"),
      warning: !!find(row, ".universe-warning"), verified: !!find(row, ".universe-hit"),
      card: cards.find(c => c.dataset.shotCard === id) };
  });
  let seconds = 0;
  const local: Cut[] = boot.shots.map((shot, i) => {
    const frame = Math.round(seconds * boot.project.fps);
    seconds += shot.durationSec;
    return { id: shot.id, frame, deps: [], warning: false, verified: false, card: cards[i] };
  });
  const demo: Cut[] = Array.from({ length: 7 }, (_, i) => ({ id: String(i + 39).padStart(3, "0"),
    frame: i * 72, deps: i ? [String(i + 38).padStart(3, "0")] : [], warning: i === 3, verified: false }));
  let cuts = episode.length ? episode : local, index = 0, filter = 0, mode = "review";
  const current = () => cuts[index];
  const choices = new Map<Cut, number>();
  const selected = (cut: Cut) => cut.card?.dataset.review === "通过";
  const verified = (cut: Cut) => cuts === local ? selected(cut) : cut.verified;
  const error = (cut: Cut) => cut.card?.dataset.review === "需修" ||
    !!cut.card?.querySelector(".qa:not([hidden]) .bad");
  const matches = (cut: Cut) => [true, cut.warning, !verified(cut), verified(cut), error(cut)][filter];
  bindSheet(root, client, boot.project.fps, flash);
  const thumbs = new Map<HTMLElement, HTMLImageElement>();
  const statuses = ["待更新", "已核验"];
  function thumbnail(cut: Cut, button: HTMLButtonElement): void {
    const card = cut.card;
    const image = card && find<HTMLImageElement>(card, ".screen img:not(.onion-skin)");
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
        }).catch(() => { thumbs.delete(card); target.replaceWith("接触表未载入"); });
      }
      button.append(thumb);
    } else if (card && must<HTMLVideoElement>(card, "video").readyState >= 2) {
      const video = must<HTMLVideoElement>(card, "video");
      const canvas = root.createElement("canvas");
      canvas.width = 160;
      canvas.height = Math.round(160 * video.videoHeight / video.videoWidth);
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      button.append(canvas);
    } else if (image) button.append(image.cloneNode());
    else {
      const frame = root.createElement("span");
      frame.className = "safe";
      frame.textContent = cuts === demo ? ["全景","中景","近景"][cuts.indexOf(cut) % 3] : "景别未标";
      button.append(frame);
    }
  }
  function stage(): void {
    const cut = current(), choice = choices.get(cut) ?? 3;
    const opposite = choice === 2 || (choice === 3 && cut.warning), neutral = choice === 1;
    get("#pair").textContent = (cuts[index-1]?.id || "起镜") + " → " + cut.id;
    get("#sight").setAttribute("d", neutral ? "M340 101H180" :
      (opposite ? "M245 26" : "M245 175") + "L166 101H194Z");
    get("#side").setAttribute("y", opposite ? "19" : neutral ? "125" : "193");
    get("#side").textContent = opposite ? "对侧 · 越轴" : neutral ? "轴上过渡" : "同侧";
    all(root, "#choices button").forEach((b,i) => b.setAttribute("aria-pressed", String(choice === i)));
    const dirty = new Set([cut.id]);
    // A cut may depend on a later entry in presentation order.
    for (const id of dirty) {
      for (const item of cuts) if (item.deps.includes(id)) dirty.add(item.id);
    }
    get("#impact").textContent = choice === 3 ? "原版标记 · " + (cut.warning ? "存在越轴" : "未标越轴")
      : "本页草稿 · 若采用，需复核 " + [...dirty].join("、");
  }
  all(root, "#choices button").forEach((b,i) => b.onclick = () => { choices.set(current(), i); stage(); });
  function draw(): void {
    const cut = current();
    const hits = cuts.filter(matches);
    const start = Math.max(0, Math.min(hits.length - 7, hits.indexOf(cut) - 3));
    const windowCuts = hits.slice(start, start + 7);
    const total = cuts.filter(verified).length;
    get("#count").textContent = (cuts === demo ? "离线示例 · " : "") + cuts.length + " 镜总览";
    get("#scope").hidden = !episode.length || cuts === demo;
    get("#scope").textContent = cuts === local ? "整集镜头" : "工程镜头";
    get("#stats").textContent = "待更新 " + (cuts.length-total) + " · 已核验 " + total +
      " · 越轴 " + cuts.filter(c => c.warning).length;
    get("#clock").textContent = cut.id + " · " + cut.frame + " 帧 / " + (cuts === local ? boot.project.fps : 24) + " fps";
    ordinal.value = String(index+1);
    ordinal.max = String(cuts.length);
    band.setAttribute("aria-valuemax", ordinal.max);
    band.setAttribute("aria-valuenow", ordinal.value);
    band.setAttribute("aria-valuetext", get("#clock").textContent!);
    band.replaceChildren(...cuts.map(c => {
      const mark = root.createElement("span");
      mark.title = c.id;
      mark.className = error(c) || c.warning ? "red" : verified(c) ? "ok" : "";
      mark.classList.toggle("within", windowCuts.includes(c));
      mark.classList.toggle("cursor", c === cut);
      return mark;
    }));
    filters.forEach((b,i) => b.setAttribute("aria-pressed", String(filter === i)));
    const strip = get("#strip");
    strip.replaceChildren();
    if (!hits.length) strip.textContent = "没有符合条件的镜头，请切回全部。";
    for (const c of windowCuts) {
      const b = root.createElement("button");
      b.setAttribute("aria-pressed", String(c === cut));
      b.append(c.id);
      thumbnail(c,b);
      b.append(c.warning ? "△ 越轴" : error(c) ? "需修" : statuses[Number(!!verified(c))]);
      b.onclick = () => { select(cuts.indexOf(c)); };
      strip.append(b);
    }
    get("#lanes").replaceChildren(...["背景","角色","特效","配乐","对白"].map(label => {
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
    primary.textContent = mode === "compose" ? get("[data-control=play]").textContent : mode === "stage" ? "审片" :
      cuts === demo ? "退出示例" : cut.card ? "复制指令" : "看机位";
  }
  function select(next: number, scroll = true): void {
    index = Math.min(cuts.length-1, Math.max(0,next));
    const cut = current();
    if (!matches(cut)) filter = 0;
    const old = find(hero, "article");
    if (old && old !== cut.card) {
      must<HTMLVideoElement>(old, "video").pause();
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
      slate.textContent = "MONITOR " + width + " × " + height + " · " + cut.id + " · " + cut.frame + " 帧 · " +
        (cut.warning ? "180° 越轴" : "轴线未标记") + " · 无关联画面";
      hero.replaceChildren(slate);
    }
    root.dispatchEvent(new Event("cut-change"));
    draw();
    if (scroll) main.scrollTop = 0;
  }
  function switchView(next: string): void {
    mode = next;
    root.body.dataset.view = mode;
    tabs.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.view === mode)));
    get("#stage").hidden = mode !== "stage";
    get("#composition").hidden = mode !== "compose";
    fold.hidden = hero.hidden = mode !== "review";
    if (hero.hidden) find<HTMLVideoElement>(hero, "video")?.pause();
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
  tabs.forEach((tab,i) => {
    tab.onclick = () => switchView(tab.dataset.view!);
    tab.onkeydown = e => {
      if (!["ArrowLeft","ArrowRight"].includes(e.key)) return;
      const next = tabs[(i + (e.key === "ArrowLeft" ? 2 : 1)) % 3];
      next.focus(); next.click();
    };
  });
  primary.onclick = () => {
    const card = current().card;
    if (mode === "compose") {
      const load = find<HTMLButtonElement>(scene, "[data-motion=load]");
      if (must<HTMLFieldSetElement>(scene, "fieldset:not(.motion-io)").disabled && load) {
        flash(load.disabled ? "请选择本机镜头或等待载入完成。" : "先在合成区载入当前镜头，再播放运镜。");
        load.focus();
      } else if (!scene.open) scene.open = true;
    }
    else if (mode === "stage") switchView("review");
    else if (cuts === demo) { cuts = episode.length ? episode : local; select(0); }
    else if (card) must(card, "[data-copy-btn]").click();
    else switchView("stage");
  };
  get("#scope").onclick = () => {
    const prior = current().id;
    cuts = cuts === local ? episode : local;
    filter = 0;
    select(Math.max(0, cuts.findIndex(c => c.id === prior)));
  };
  get("#sample").onclick = () => {
    if (!get("#options").hidden) get("#more").click();
    cuts = demo; filter = 0; select(3); switchView("stage");
  };
  get("#empty-sample").hidden = boot.studio || boot.shots.some(s => s.monitor.previewInDom);
  get("#empty-sample").onclick = () => get("#sample").click();
  get("#tail").onclick = () => {
    const card = current().card;
    if (card && !must(card,"[data-sheet]").hidden) must(card,"[data-sheet]").click();
    else if (card && card.dataset.mediaKey) must(card, "[data-audit]").click();
    else flash("待审 · 请先在本机入箱当前镜头，再生成接触表。");
  };
  filters.forEach((b,i) => b.onclick = () => {
    filter = i;
    const first = cuts.findIndex(matches);
    if (first < 0) draw(); else select(first,false);
  });
  ordinal.onchange = () => { if (ordinal.value && ordinal.checkValidity()) select(ordinal.valueAsNumber-1); else draw(); };
  band.onclick = e => select(Math.floor((e.clientX-band.getBoundingClientRect().left)*cuts.length/band.clientWidth));
  band.onkeydown = e => {
    const targets: Record<string,number> = { Home:0, End:cuts.length-1, ArrowLeft:index-1, ArrowRight:index+1 };
    if (e.key in targets) { e.preventDefault(); select(targets[e.key],false); }
  };
  function showShot(card: HTMLElement, review = true): void {
    cuts = episode.some(c => c.card === card) ? episode : local;
    filter = 0;
    select(cuts.findIndex(c => c.card === card), review);
    if (review) switchView("review");
  }
  root.addEventListener("motion-select", e => showShot((e as CustomEvent).detail, false));
  root.addEventListener("select-shot", e => showShot((e as CustomEvent).detail));
  root.addEventListener("media-update", draw);
  for (const card of cards) must(card, "video").addEventListener("loadeddata", draw);
  root.addEventListener("review-update", () => {
    if (cuts === local && !matches(current())) filter = 0;
    draw();
  });
  bindDelivery(root, cards, client.enabled, showShot);
  explainControls(root);
  const first = cuts.findIndex(c => c.card);
  select(Math.max(0, first));
  switchView("review");
}
