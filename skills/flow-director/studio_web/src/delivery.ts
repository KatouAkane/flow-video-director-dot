import { must } from "./types/dom.js";
import type { StudioClient } from "./job-drawer/client.js";

const roles = ["V1_BG","V2_Char","V3_FX","A1_BGM_Ducked","A2_Dialogue"];
const files = ["V1_BG.mp4","V2_Char.mov","V3_FX.mov","A1_BGM_Ducked.wav","A2_Dialogue.wav"];
const labels = ["背景","角色 · 透明","特效 · 透明","配乐 · 闪避需试听","对白"];

async function digest(file: File): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,"0")).join("");
}

export function bindDelivery(root: Document, cards: HTMLElement[], live: boolean, show: (card: HTMLElement) => void) {
  const missing = must(root, "#missing"), output = must(root, "#report");
  const input = must<HTMLInputElement>(root, "#package");
  function refresh() {
    const absent = cards.filter(c => !c.dataset.mediaKey && !c.classList.contains("code_motion_card")
      && !c.classList.contains("static_4k_brand"));
    missing.textContent = !live ? "离线 · 入箱情况未采集，可在下方查看命令。" :
      absent.length ? "待补入箱视频 · 点镜号定位 " : "没有待补的入箱视频，导出时再核对素材。";
    if (live) for (const card of absent) {
      const button = root.createElement("button");
      button.textContent = card.dataset.shotCard!;
      button.onclick = () => { must(root,'[data-panel="delivery"]').click(); show(card); };
      missing.append(button);
    }
  }
  root.addEventListener("media-update", refresh);
  refresh();
  output.textContent = files.map((name,i) => labels[i] + " · " + name + " · 未检查").join("\n");
  let ticket = 0;
  input.onchange = async () => {
    const generation = ++ticket;
    const selected = Array.from(input.files || []);
    const lookup = (name: string) => selected.find(f => f.name === name);
    const report = lookup("fcpxml_report.json"), xml = lookup("edit.fcpxml");
    const missingFiles = ["fcpxml_report.json","edit.fcpxml",...files].filter(n => !lookup(n));
    if (!report || !xml || missingFiles.length) {
      output.textContent = "缺少 " + missingFiles.join("、");
      return;
    }
    output.textContent = "正在核对本地文件…";
    try {
      if (selected.length !== 7 || report.size > 1048576 || xml.size > 4194304) throw Error();
      const r = JSON.parse(await report.text());
      if (r.schema_version !== "flow-fcpxml-evidence/1" || r.fcpxml_version !== "1.9" || r.fps !== 24 ||
          !Number.isInteger(r.duration_frames) || r.duration_frames <= 0 || r.xml_sha256 !== await digest(xml)) throw Error();
      const lines = [];
      for (const [i,role] of roles.entries()) {
        const t = r.tracks[role], file = lookup(files[i])!;
        if (!file.size || file.size > 18 * 1024 ** 2 || t.file !== file.name || t.frames !== r.duration_frames ||
            t.lane !== [0,1,2,-1,-2][i] || t.file_sha256 !== await digest(file) ||
            (i === 1 || i === 2) && !(t.transparent_pixels_present && t.visible_alpha_pixels_present) ||
            i >= 3 && (![24000,48000].includes(t.sample_rate) || t.sample_frames * 24 !== t.frames * t.sample_rate)) throw Error();
        lines.push(labels[i] + " · " + file.name + " · " + (i < 3 ? "24 fps" : t.sample_rate + " Hz"));
      }
      if (ticket === generation) output.textContent = ["五轨与所选回执一致 · " + r.duration_frames +
        " 帧 · 未验证第三方导入", ...lines].join("\n");
    } catch {
      if (ticket === generation) output.textContent = "文件或回执不匹配，请重新导出并选择同一包的七份文件。";
    }
  };
}

export function bindSheet(root: Document, client: StudioClient, fps: number, flash: (text:string) => void) {
  const modal = must<HTMLDialogElement>(root, "#modal"), image = must<HTMLImageElement>(modal,"img");
  const jumps = root.createElement("div");
  jumps.className = "rail";
  image.after(jumps);
  let request = 0;
  modal.addEventListener("close", () => { request++; jumps.replaceChildren(); });
  modal.addEventListener("sheet-open", e => {
    const card = (e as CustomEvent<HTMLElement>).detail;
    const count = Number(card.dataset.frames), n = Math.min(count,12);
    const key = card.dataset.mediaKey;
    jumps.replaceChildren();
    for (let i = 0; i < n; i++) {
      const frame = Math.floor(i * (count-1) / Math.max(1,n-1));
      const b = root.createElement("button");
      b.textContent = (i+1) + " · " + (frame/fps).toFixed(2) + "s";
      b.onclick = async () => {
        const video = must<HTMLVideoElement>(modal,"video");
        try {
          const ticket = ++request;
          const pending = root.createElement("video");
          pending.preload = "none";
          await client.loadMedia(pending,"media",card.dataset.shotCard,"raw");
          if (ticket !== request || !modal.open || card.dataset.mediaKey !== key || !b.isConnected) {
            URL.revokeObjectURL(pending.src);
            return;
          }
          if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
          video.src = pending.src;
          video.currentTime = frame/fps;
          image.hidden = true; video.hidden = false;
        } catch { modal.close(); flash("未能打开原片，请检查入箱视频。"); }
      };
      jumps.append(b);
    }
    image.onclick = e => {
      // The server arranges the actual samples in four columns and three rows.
      const bounds = image.getBoundingClientRect();
      const scale = Math.min(bounds.width/image.naturalWidth, bounds.height/image.naturalHeight);
      const x = (e.clientX - bounds.left - bounds.width/2)/(scale*image.naturalWidth) + .5;
      const y = (e.clientY - bounds.top - bounds.height/2)/(scale*image.naturalHeight) + .5;
      const i = Math.floor(x*4) + 4*Math.floor(y*3);
      if (x >= 0 && y >= 0 && x < 1 && y < 1 && i < n) (jumps.children[i] as HTMLButtonElement).click();
    };
    for (const label of ["待审","需修","通过"]) {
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
