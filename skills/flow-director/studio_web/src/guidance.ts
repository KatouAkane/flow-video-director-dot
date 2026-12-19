import { all, must } from "./types/dom.js";

export function explainControls(root: Document): void {
  const hint = must(root,"#hint");
  const toggle = must<HTMLInputElement>(root,"#explain");
  const notes: Record<string,string> = {
    axis: "换到动作轴另一侧会对调左右。\n跨得越远，方向变化越明显。\n180° 规则 · 先试同侧机位。",
    depth: "远近图层随镜头错开。\n焦距越长，边缘越容易出框。\n2.5D 视差 · 从 35 mm 开始。",
    fps: "角色两帧一动，镜头每帧移动。\n增加角色帧数会让动作更连贯。\n12fps 芝居 / 24fps 运镜。",
    tracks: "三层画面加两条声音可分开剪。\n增加配乐闪避会突出对白。\n五轨工程 · 推荐 24fps。"
  };
  let pinned: HTMLElement | null = null;
  const label = "选择镜头检查画面，或切换到舞台预演机位。";
  function display(el: HTMLElement | null): void {
    for (const b of all(root,"[data-help]")) b.setAttribute("aria-pressed",String(b === pinned));
    const key = el?.dataset.help;
    hint.textContent = key ? notes[key] : el?.closest("[data-cloud]") ? "断开本机不会停费。关机前先核对云端任务。" :
      el?.closest("#flow-scene-draft") ? "调整当前关键帧，拖动逐帧预览。重置草稿可恢复初始参数。" :
      el?.closest("#overview") ? "点击色带或输入镜号定位。选全部可清除筛选。" :
      el?.closest("#stage") ? "机位只在本页预演，点对照原版恢复原标记。" :
      el?.closest("[data-panel=cost]") ? "展开核对镜头、倍率和金额，批准不会开拍。" :
      el?.closest(".monitor") ? "拖动标记预演调整，保存前可先检查安全框。" : label;
  }
  for (const b of all(root,"[data-help]")) {
    b.setAttribute("aria-label", notes[b.dataset.help!].split("\n")[0]);
    b.onclick = () => { pinned = pinned === b ? null : b; display(pinned); };
  }
  for (const event of ["focusin","pointerover","pointerdown"]) root.addEventListener(event,e => {
    if (!toggle.checked || pinned || !(e.target instanceof Element)) return;
    const el = e.target.closest<HTMLElement>("button,input,select,summary,[role=slider]");
    if (el) display(el);
  });
  root.addEventListener("keydown", e => {
    if (e.key === "Escape" && !root.querySelector("dialog[open]")) { pinned = null; display(null); }
  });
  toggle.onchange = () => {
    hint.hidden = !toggle.checked;
    for (const b of all(root,"[data-help]")) b.hidden = hint.hidden;
    pinned = null; display(null);
  };
}
