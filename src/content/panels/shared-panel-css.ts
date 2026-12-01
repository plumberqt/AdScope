export const PANEL_SHADOW_CSS = `
:host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif; }
* { box-sizing: border-box; }
.fab {
  position: fixed; right: 20px; bottom: 20px; z-index: 2147483646;
  display: inline-flex; align-items: center; gap: 8px;
  background: #0f172a; color: #f8fafc; border: 1px solid #1e293b;
  border-radius: 999px; padding: 11px 16px; font-size: 13px; font-weight: 700;
  box-shadow: 0 10px 28px rgba(2,6,23,.38); cursor: pointer;
}
.fab:hover { background: #1e293b; }
.panel {
  position: fixed; top: 0; right: 0; width: 450px; max-width: 100vw; height: 100vh;
  z-index: 2147483647; background: #ffffff; color: #0f172a;
  box-shadow: -8px 0 32px rgba(2,6,23,.22); display: flex; flex-direction: column;
  font-size: 13px; line-height: 1.45;
}
.hd {
  display: flex; justify-content: space-between; align-items: center;
  padding: 12px 14px; border-bottom: 1px solid #e2e8f0;
}
.ttl { font-weight: 800; font-size: 15px; display: flex; align-items: center; gap: 8px; }
.pill { font-size: 10.5px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: #e0f2fe; color: #0369a1; }
.sub { padding: 10px 14px; border-bottom: 1px solid #e2e8f0; display: grid; gap: 8px; }
.row { display: flex; align-items: center; gap: 6px; }
.sel { flex: 1; height: 32px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 0 8px; font-size: 12.5px; font-weight: 600; background: #fff; color: #0f172a; }
.btn { height: 32px; padding: 0 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #0f172a; font-size: 12px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
.btn:hover { background: #f8fafc; }
.btn.primary { background: #0f172a; color: #fff; border-color: #0f172a; }
.btn.busy { background: #fef3c7; border-color: #f59e0b; }
.tabs { display: flex; border-bottom: 1px solid #e2e8f0; padding: 0 14px; gap: 14px; }
.tabs button { border: 0; background: none; padding: 10px 2px; cursor: pointer; color: #64748b; font-weight: 600; font-size: 12.5px; border-bottom: 2px solid transparent; }
.tabs button.on { color: #0f172a; border-color: #0f172a; }
.body { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; }
.stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.stat { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 9px; padding: 8px; }
.stat.g { background: #ecfdf5; border-color: #a7f3d0; }
.stat.b { background: #eff6ff; border-color: #bfdbfe; }
.stat.r { background: #fff1f2; border-color: #fecdd3; }
.sv { font-size: 17px; font-weight: 800; }
.sl { font-size: 11px; font-weight: 600; }
.sh { font-size: 10px; color: #64748b; }
.bars { display: grid; gap: 5px; }
.bar-row { display: grid; grid-template-columns: 125px minmax(0, 1fr) 68px; gap: 8px; align-items: center; font-size: 12px; }
.bar-lbl { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bar-track { background: #e2e8f0; border-radius: 4px; height: 8px; overflow: hidden; }
.bar-fill { background: #0f172a; height: 100%; border-radius: 4px; }
.bar-val { text-align: right; font-weight: 600; font-size: 11.5px; }
.wbars { height: 76px; display: grid; grid-template-columns: repeat(12, 1fr); gap: 4px; align-items: end; border-bottom: 1px solid #cbd5e1; padding-top: 8px; }
.wbar { background: #38bdf8; border-radius: 3px 3px 0 0; min-height: 2px; }
.card { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 10px; padding: 10px; border: 1px solid #e2e8f0; border-radius: 10px; }
.thumb { width: 96px; height: 120px; border-radius: 8px; overflow: hidden; background: #f1f5f9; position: relative; }
.thumb img { width: 100%; height: 100%; object-fit: cover; }
.bdg { font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 999px; display: inline-block; }
.bdg.winner { background: #16a34a; color: #fff; }
.bdg.scaling { background: #0284c7; color: #fff; }
.bdg.new { background: #fef3c7; color: #92400e; }
.bdg.killed { background: #ffe4e6; color: #be123c; }
.toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); background: #0f172a; color: #fff; padding: 8px 14px; border-radius: 8px; font-size: 12px; z-index: 2147483647; }
`;

export const CARD_STRIP_CSS = `
:host { all: initial; display: block; width: 100%; margin: 8px 0 4px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif; }
* { box-sizing: border-box; }
.bar { width: 100%; background: #0f172a; color: #f8fafc; border-radius: 10px; padding: 8px; display: grid; gap: 6px; font-size: 12px; }
.info { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.lbl { font-weight: 700; font-size: 12px; }
.tag { font-size: 10.5px; font-weight: 700; padding: 1px 7px; border-radius: 999px; background: rgba(255,255,255,0.14); }
.tag.winner { background: #16a34a; }
.tag.scaling { background: #0284c7; }
.tag.new { background: #eab308; color: #0f172a; }
.tag.killed { background: #e11d48; }
.acts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
button { height: 28px; border: 0; border-radius: 7px; background: #fff; color: #0f172a; font-size: 11.5px; font-weight: 700; cursor: pointer; }
button:hover { background: #e2e8f0; }
button.saved { background: #16a34a; color: #fff; }
button.ai { background: #38bdf8; color: #0f172a; }
button:disabled { opacity: 0.45; cursor: default; }
`;
