export const STYLE = `
:host { display: block; height: 600px; outline: none; font: 12px/1.4 system-ui, sans-serif; color: var(--npc-text, #d6d6dc);
  --bg: var(--npc-bg, #16171b); --panel: var(--npc-panel, #202227); --line: var(--npc-line, #34363d); --card: var(--npc-card, #2a2c32);
  --accent: var(--npc-accent, #f0a030); --active: var(--npc-active, #4ade80); --bad: var(--npc-bad, #f05252); --deco: #3b6fd6; --svc: #2f9e6e; }
* { box-sizing: border-box; }
.app { position: relative; display: grid; grid-template-columns: 230px 1fr 270px; height: 100%; background: var(--bg); border: 1px solid var(--line); }
aside { background: var(--panel); overflow: auto; padding: 8px 10px; }
.side { border-right: 1px solid var(--line); } .details { border-left: 1px solid var(--line); }
h3 { margin: 12px 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: #9a9ca6; }
section + section { border-top: 1px solid var(--line); margin-top: 8px; }
label { display: block; margin: 6px 0; color: #b4b6bf; }
label.check { display: flex; gap: 6px; align-items: center; }
input, select, textarea, button { font: inherit; color: inherit; background: #15161a; border: 1px solid var(--line); border-radius: 4px; padding: 4px 6px; }
label > input:not([type=checkbox]), label > select, label > textarea, aside > select, section > select { display: block; width: 100%; margin-top: 2px; }
button { cursor: pointer; background: #2c2f36; } button:hover:not(:disabled) { border-color: var(--accent); } button:disabled { opacity: .45; cursor: default; }
button.danger { border-color: #6b2a2a; color: #ffb4b4; }
.row { display: flex; gap: 6px; margin: 6px 0; } .row > input { flex: 1; min-width: 0; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; }
.chip { background: #2c2f36; border-radius: 10px; padding: 1px 4px 1px 8px; } .chip button { border: 0; background: none; padding: 0 3px; }
.key-row { display: grid; grid-template-columns: 1fr 64px 60px 22px; gap: 3px; margin: 3px 0; align-items: center; }
.key-row input, .key-row select { min-width: 0; width: 100%; } .key-row button { padding: 2px; }
.live { grid-column: 1 / -1; color: var(--active); font-size: 11px; } .live:empty { display: none; }
.hint { color: #8b8d96; margin: 4px 0; } .hint.bad { color: var(--bad); } ul.hint { padding-left: 16px; }
.graph { position: relative; overflow: hidden; cursor: grab; touch-action: none;
  background-color: var(--bg); background-image: linear-gradient(#ffffff08 1px, transparent 1px), linear-gradient(90deg, #ffffff08 1px, transparent 1px); background-size: 24px 24px; }
.world { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.cables { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; pointer-events: none; }
.cables path { fill: none; stroke: #8a8d99; stroke-width: 2; } .cables path.pending { stroke: var(--accent); stroke-dasharray: 6 4; }
.card { position: absolute; background: var(--card); border: 2px solid #3d4048; border-radius: 6px; padding: 6px 8px; cursor: default; box-shadow: 0 2px 8px #0006; user-select: none; }
.card.composite { background: #2d3038; } .card.composite .head b { color: #e6e6ea; } .card.task .head b { color: #c9a7ff; }
.card.selected { border-color: var(--accent); } .card.bad { border-color: var(--bad); box-shadow: 0 0 0 2px #f0525255; }
.card.active { border-color: var(--active); box-shadow: 0 0 12px #4ade8088; }
.head { display: flex; align-items: center; gap: 6px; } .head b { flex: 1; }
.order { background: #15161a; border-radius: 8px; padding: 0 5px; font-size: 10px; color: #9a9ca6; }
.fold { border: 0; background: none; padding: 0 2px; color: #9a9ca6; } .folded { color: var(--accent); font-size: 11px; }
.node-actions button { flex: 1; margin-top: 14px; } .weight { color: var(--accent); } .result.success { color: var(--active); } .result.failure { color: var(--bad); } .result { font-weight: bold; }
.id { color: #8b8d96; font-size: 10px; } .sum { color: #b4b6bf; font-size: 11px; word-break: break-word; }
.deco, .svc { margin: 0 -4px 4px; padding: 2px 6px; border-radius: 4px; font-size: 11px; color: #fff; }
.deco { background: var(--deco); } .svc { background: var(--svc); margin: 4px -4px 0; }
.pin { position: absolute; left: 50%; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; background: #15161a; border: 2px solid #8a8d99; cursor: crosshair; }
.pin:hover { border-color: var(--accent); } .pin.top { top: -9px; } .pin.bottom { bottom: -9px; }
.toolbar { position: absolute; left: 8px; top: 8px; display: flex; gap: 4px; }
.status { position: absolute; left: 8px; right: 8px; bottom: 8px; padding: 5px 8px; border-radius: 4px; background: #15161ae6; pointer-events: none; }
.status.ok { color: var(--active); } .status.bad { color: #ffb4b4; border: 1px solid var(--bad); }
.sub { border-radius: 5px; padding: 4px 8px; margin: 6px 0; background: #191a1e; border-left: 3px solid var(--deco); } .sub.svc { border-left-color: var(--svc); }
.sub-head { display: flex; justify-content: space-between; align-items: center; } .sub-head button { padding: 0 6px; }
.palette { position: absolute; z-index: 10; width: 230px; max-height: 360px; display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--accent); border-radius: 6px; box-shadow: 0 6px 20px #000a; }
.palette[hidden] { display: none; }
.palette input { margin: 6px; } .palette .items { overflow: auto; padding: 0 6px 6px; }
.palette h4 { margin: 6px 0 2px; font-size: 10px; text-transform: uppercase; color: #9a9ca6; }
.palette button { display: block; width: 100%; text-align: left; border: 0; background: none; padding: 3px 6px; }
.palette button:hover, .palette button:first-of-type { background: #2c2f36; }
`
