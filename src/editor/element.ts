import { builtins } from '../core/builtins.ts'
import type { NpcDebug } from '../core/brain.ts'
import { decoratorFields, defaultsOf, defaultValue, serviceFields, type Field, type Fields, type Registry, type TreeScope } from '../core/registry.ts'
import type { BehaviorFile, BehaviorTree, BtNode, KeyType } from '../core/types.ts'
import { BehaviorFileError, parseBehaviorFile } from '../core/validate.ts'
import { CARD_WIDTH, allNodes, attach, createNode, detach, findNode, layout, move, newTree, parentOf, renameAll, sortByX, withPositions } from './edit.ts'
import { STYLE } from './style.ts'

export interface ChangeDetail {
  value: BehaviorFile
  valid: boolean
  error: BehaviorFileError | null
}

type Palette = { parent: string | null; at: [number, number] | null; screen: [number, number]; query: string }
type Drag =
  | { kind: 'card'; id: string; start: [number, number]; origin: Map<string, [number, number]>; snapshot: string; moved: boolean }
  | { kind: 'pan'; start: [number, number]; view: [number, number] }
  | { kind: 'pin'; id: string; from: 'top' | 'bottom'; start: [number, number] }

const RESULT_MS = 2500

const esc = (value: unknown): string => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const hasChildren = (node: BtNode | null | undefined): boolean => Array.isArray(node?.children)
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable)

function starterFile(registry: Registry): BehaviorFile {
  return { version: 1, trees: { main: newTree(registry, 'Main') } }
}

export class NpcTreeEditor extends HTMLElement {
  private registryValue: Registry = builtins
  private file: BehaviorFile = starterFile(builtins)
  private treeKey = 'main'
  private selected: string | null = null
  private undoStack: string[] = []
  private redoStack: string[] = []
  private error: BehaviorFileError | null = null
  private notice = ''
  private view = { x: 0, y: 0, zoom: 1 }
  private drag: Drag | null = null
  private palette: Palette | null = null
  private debugValue: NpcDebug | null = null
  private pointer: [number, number] = [0, 0]
  private readonly collapsed = new Set<string>()
  private clipboard: BtNode | null = null
  private readonly root: ShadowRoot

  constructor() {
    super()
    this.root = this.attachShadow({ mode: 'open' })
    this.root.innerHTML = `<style>${STYLE}</style><div class="app"><aside class="side"></aside><div class="graph"><div class="world"><svg class="cables"></svg><div class="cards"></div></div><div class="toolbar"><button data-action="undo" title="Undo (Ctrl+Z)">↶</button><button data-action="redo" title="Redo (Ctrl+Shift+Z)">↷</button><button data-action="fit" title="Fit the tree">⌂</button><button data-action="layout" title="Tidy layout">Auto layout</button></div><div class="status"></div></div><aside class="details"></aside><div class="palette" hidden></div></div>`
    this.tabIndex = 0
    this.root.addEventListener('click', (e) => this.onClick(e as MouseEvent))
    this.root.addEventListener('change', (e) => this.onChange(e))
    this.root.addEventListener('input', (e) => this.onInput(e))
    this.root.addEventListener('pointerdown', (e) => this.onPointerDown(e as PointerEvent))
    this.root.addEventListener('contextmenu', (e) => this.onContextMenu(e as MouseEvent))
    this.root.addEventListener('dblclick', (e) => this.onDoubleClick(e as MouseEvent))
    this.root.querySelector('.graph')!.addEventListener('wheel', (e) => this.onWheel(e as WheelEvent), { passive: false })
    this.addEventListener('keydown', (e) => this.onKey(e))
  }

  private readonly onMove = (e: PointerEvent) => this.onPointerMove(e)
  private readonly onUp = (e: PointerEvent) => this.onPointerUp(e)
  private readonly onCancel = () => this.cancelDrag()

  disconnectedCallback(): void {
    window.removeEventListener('pointermove', this.onMove)
    window.removeEventListener('pointerup', this.onUp)
    window.removeEventListener('pointercancel', this.onCancel)
  }

  connectedCallback(): void {
    window.addEventListener('pointermove', this.onMove)
    window.addEventListener('pointerup', this.onUp)
    window.addEventListener('pointercancel', this.onCancel)
    this.validate()
    this.render()
    requestAnimationFrame(() => this.fit())
  }

  get registry(): Registry {
    return this.registryValue
  }

  set registry(registry: Registry) {
    this.registryValue = registry
    this.validate()
    this.render()
  }

  get value(): BehaviorFile {
    return clone(this.file)
  }

  set value(file: BehaviorFile) {
    this.file = clone(file)
    if (!this.file.trees[this.treeKey]) this.treeKey = Object.keys(this.file.trees)[0] ?? ''
    this.selected = null
    this.undoStack = []
    this.redoStack = []
    this.validate()
    this.render()
    requestAnimationFrame(() => this.fit())
  }

  get tree(): string {
    return this.treeKey
  }

  set tree(key: string) {
    if (!this.file.trees[key] || key === this.treeKey) return
    this.treeKey = key
    this.selected = null
    this.render()
    this.fit()
    this.dispatchEvent(new CustomEvent('tree-change', { detail: { key } }))
  }

  set debug(debug: NpcDebug | null) {
    this.debugValue = debug
    this.paintDebug()
  }

  get debug(): NpcDebug | null {
    return this.debugValue
  }

  private get current(): BehaviorTree | undefined {
    return this.file.trees[this.treeKey]
  }

  private get scope(): TreeScope {
    return { points: this.current?.points ?? [], keys: this.current?.keys ?? [] }
  }

  private commit(edit: (file: BehaviorFile) => string | null | void): boolean {
    const snapshot = JSON.stringify(this.file)
    const draft = clone(this.file)
    const refused = edit(draft)
    if (refused) {
      this.say(refused)
      return false
    }
    this.undoStack.push(snapshot)
    if (this.undoStack.length > 200) this.undoStack.shift()
    this.redoStack = []
    this.file = draft
    this.changed()
    return true
  }

  private changed(): void {
    if (!this.file.trees[this.treeKey]) this.treeKey = Object.keys(this.file.trees)[0] ?? ''
    if (this.selected && (!this.current || !findNode(this.current.root, this.selected))) this.selected = null
    this.validate()
    this.render()
    this.dispatchEvent(new CustomEvent<ChangeDetail>('npc-change', { detail: { value: clone(this.file), valid: this.error === null, error: this.error } }))
  }

  private undo(): void {
    const previous = this.undoStack.pop()
    if (!previous) return
    this.redoStack.push(JSON.stringify(this.file))
    this.file = JSON.parse(previous) as BehaviorFile
    this.changed()
  }

  private redo(): void {
    const next = this.redoStack.pop()
    if (!next) return
    this.undoStack.push(JSON.stringify(this.file))
    this.file = JSON.parse(next) as BehaviorFile
    this.changed()
  }

  private validate(): void {
    try {
      parseBehaviorFile(this.file, this.registryValue)
      this.error = null
    } catch (error) {
      if (!(error instanceof BehaviorFileError)) throw error
      this.error = error
    }
  }

  private say(text: string): void {
    this.notice = text
    this.renderStatus()
    setTimeout(() => {
      if (this.notice !== text) return
      this.notice = ''
      this.renderStatus()
    }, 3500)
  }

  private render(): void {
    this.renderSide()
    this.renderGraph()
    this.renderDetails()
    this.renderStatus()
    this.renderPalette()
  }

  private renderStatus(): void {
    const el = this.root.querySelector('.status')!
    const error = this.error
    el.className = `status ${error ? 'bad' : 'ok'}`
    el.innerHTML = this.notice ? esc(this.notice) : error ? `✗ ${esc(error.message)}` : '✓ Valid'
  }

  private renderSide(): void {
    const tree = this.current
    const keys = Object.keys(this.file.trees)
    this.root.querySelector('.side')!.innerHTML = `
      <section><h3>Behavior trees</h3>
        <select data-bind="tree-select">${keys.map((k) => `<option value="${esc(k)}" ${k === this.treeKey ? 'selected' : ''}>${esc(this.file.trees[k]!.name)} (${esc(k)})</option>`).join('')}</select>
        <div class="row"><button data-action="add-tree">+ New tree</button><button data-action="delete-tree" ${keys.length < 2 ? 'disabled title="A file keeps at least one tree"' : ''}>Delete</button></div>
        ${tree ? `<label>Name<input data-bind="tree-name" value="${esc(tree.name)}" maxlength="60"></label>` : ''}
      </section>
      ${tree ? `<section><h3>Points</h3><p class="hint">home and target always exist. Place the others from your game code.</p>
        <div class="chips">${tree.points.map((p) => `<span class="chip">${esc(p)}<button data-action="remove-point" data-point="${esc(p)}" title="Remove">×</button></span>`).join('')}</div>
        <div class="row"><input data-bind="point-new" placeholder="new_point"><button data-action="add-point">Add</button></div>
      </section>
      <section><h3>Blackboard</h3>
        ${tree.keys.map((k, i) => `<div class="key-row">
          <input data-bind="key-name" data-index="${i}" value="${esc(k.key)}">
          <select data-bind="key-type" data-index="${i}">${['number', 'bool', 'text'].map((t) => `<option ${t === k.type ? 'selected' : ''}>${t}</option>`).join('')}</select>
          ${this.valueInput(k.type, k.value, `data-bind="key-value" data-index="${i}"`)}
          <button data-action="remove-key" data-index="${i}" title="Remove">×</button>
          <span class="live" data-live="${esc(k.key)}"></span></div>`).join('')}
        <button data-action="add-key">+ Key</button>
      </section>` : ''}`
    this.paintDebug()
  }

  private positions(): Map<string, [number, number]> {
    return this.current ? layout(this.current.root, this.collapsed) : new Map()
  }

  private renderGraph(): void {
    const world = this.root.querySelector<HTMLElement>('.world')!
    world.style.transform = `translate(${this.view.x}px, ${this.view.y}px) scale(${this.view.zoom})`
    const cards = this.root.querySelector('.cards')!
    const tree = this.current
    if (!tree) {
      cards.innerHTML = ''
      this.root.querySelector('.cables')!.innerHTML = ''
      return
    }
    const positions = this.positions()
    const parentType = new Map(allNodes(tree.root).flatMap((n) => (n.children ?? []).map((c) => [c.id, n.type] as const)))
    const order = new Map(allNodes(tree.root).map((n, i) => [n.id, i]))
    cards.innerHTML = allNodes(tree.root, this.collapsed)
      .map((node) => {
        const [x, y] = positions.get(node.id)!
        const composite = hasChildren(node)
        const folded = this.collapsed.has(node.id)
        const bad = this.error && this.error.tree === this.treeKey && this.error.node === node.id
        return `<div class="card ${composite ? 'composite' : 'task'} ${node.id === this.selected ? 'selected' : ''} ${bad ? 'bad' : ''}" data-node="${esc(node.id)}" style="left:${Number(x)}px;top:${Number(y)}px;width:${CARD_WIDTH}px">
          ${node.id === tree.root.id ? '' : '<div class="pin top" data-pin="top"></div>'}
          ${(node.decorators ?? []).map((d) => `<div class="deco">${esc(this.decoratorLabel(d.type))}${esc(this.summary(d))}</div>`).join('')}
          <div class="head">${composite ? `<button class="fold" data-action="fold" data-node="${esc(node.id)}" title="${folded ? 'Unfold' : 'Fold'}">${folded ? '▸' : '▾'}</button>` : ''}<span class="order">${order.get(node.id)}</span><b>${esc(this.label(node.type))}</b>${parentType.get(node.id) === 'random' ? `<span class="weight">×${esc(node.weight ?? 1)}</span>` : ''}<span class="result"></span></div>
          <div class="id">${esc(node.id)}</div>
          <div class="sum">${esc(this.summary(node, ['id', 'type', 'decorators', 'services', 'children', 'weight', 'pos']))}</div>
          ${(node.services ?? []).map((s) => `<div class="svc">◆ ${esc(this.registryValue.services[s.type]?.label ?? s.type)}${esc(this.summary(s))}</div>`).join('')}
          ${folded ? `<div class="folded">+${allNodes(node).length - 1} hidden</div>` : ''}
          ${composite ? '<div class="pin bottom" data-pin="bottom"></div>' : ''}
        </div>`
      })
      .join('')
    this.renderCables()
    this.paintDebug()
  }

  private fit(): void {
    const graph = this.root.querySelector<HTMLElement>('.graph')!
    const cards = [...this.root.querySelectorAll<HTMLElement>('.card')]
    if (cards.length === 0 || graph.clientWidth === 0) return
    const left = Math.min(...cards.map((c) => c.offsetLeft))
    const top = Math.min(...cards.map((c) => c.offsetTop))
    const right = Math.max(...cards.map((c) => c.offsetLeft + c.offsetWidth))
    const bottom = Math.max(...cards.map((c) => c.offsetTop + c.offsetHeight))
    const zoom = Math.min(1, (graph.clientWidth - 40) / (right - left), (graph.clientHeight - 90) / (bottom - top))
    this.view = { zoom, x: (graph.clientWidth - (right - left) * zoom) / 2 - left * zoom, y: 44 - top * zoom }
    this.root.querySelector<HTMLElement>('.world')!.style.transform = `translate(${this.view.x}px, ${this.view.y}px) scale(${zoom})`
  }

  private renderCables(extra?: { from: [number, number]; to: [number, number] }): void {
    const tree = this.current
    if (!tree) return
    const cardOf = (id: string) => this.root.querySelector<HTMLElement>(`.card[data-node="${CSS.escape(id)}"]`)
    const paths: string[] = []
    for (const node of allNodes(tree.root, this.collapsed)) {
      const from = cardOf(node.id)
      if (!from) continue
      for (const child of node.children ?? []) {
        const to = cardOf(child.id)
        if (!to) continue
        const a: [number, number] = [from.offsetLeft + CARD_WIDTH / 2, from.offsetTop + from.offsetHeight]
        const b: [number, number] = [to.offsetLeft + CARD_WIDTH / 2, to.offsetTop]
        paths.push(this.cable(a, b, ''))
      }
    }
    if (extra) paths.push(this.cable(extra.from, extra.to, 'pending'))
    this.root.querySelector('.cables')!.innerHTML = paths.join('')
  }

  private cable([x1, y1]: [number, number], [x2, y2]: [number, number], cls: string): string {
    const bend = Math.max(30, Math.abs(y2 - y1) / 2)
    return `<path class="${cls}" d="M${x1},${y1} C${x1},${y1 + bend} ${x2},${y2 - bend} ${x2},${y2}"/>`
  }

  private paintDebug(): void {
    const debug = this.debugValue
    const now = Date.now()
    for (const card of this.root.querySelectorAll<HTMLElement>('.card')) {
      const id = card.dataset.node!
      card.classList.toggle('active', !!debug?.active.includes(id))
      const result = debug?.results[id]
      const fresh = result && this.lastResults.get(id) !== result.at ? result : null
      const badge = card.querySelector('.result')!
      if (fresh) this.resultShown.set(id, { status: fresh.status, until: now + RESULT_MS })
      if (result) this.lastResults.set(id, result.at)
      const shown = this.resultShown.get(id)
      badge.textContent = shown && shown.until > now ? (shown.status === 'success' ? '✓' : '✗') : ''
      badge.className = `result ${shown?.status ?? ''}`
    }
    for (const live of this.root.querySelectorAll<HTMLElement>('[data-live]')) {
      const value = debug?.values[live.dataset.live!]
      live.textContent = value === undefined ? '' : `live: ${String(value)}`
    }
  }

  private readonly lastResults = new Map<string, number>()
  private readonly resultShown = new Map<string, { status: string; until: number }>()

  private label(type: string): string {
    return (this.registryValue.composites[type] ?? this.registryValue.tasks[type])?.label ?? type
  }

  private decoratorLabel(type: string): string {
    return this.registryValue.decorators[type]?.label ?? type
  }

  private summary(item: Record<string, unknown>, skip: readonly string[] = ['type']): string {
    const parts = Object.entries(item)
      .filter(([k, v]) => !skip.includes(k) && k !== 'abort' && !(k === 'invert' && v === false))
      .map(([k, v]) => (k === 'invert' ? 'not' : `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`))
    if (item.abort && item.abort !== 'none') parts.push(`abort ${item.abort}`)
    const text = parts.join(' · ')
    return text ? ` — ${text.length > 90 ? `${text.slice(0, 89)}…` : text}` : ''
  }

  private renderDetails(): void {
    const el = this.root.querySelector('.details')!
    const tree = this.current
    const node = tree && this.selected ? findNode(tree.root, this.selected) : null
    if (!tree || !node) {
      el.innerHTML = `<h3>Details</h3><p class="hint">Select a node.</p><h3>Shortcuts</h3><ul class="hint">
        <li>Space or right-click: add a node</li><li>Drag a card; Shift drags its children too</li>
        <li>Drag the bottom pin of a composite onto a node to make it a child, or into the void to add one</li>
        <li>Drag the top pin of a node onto a composite to move it there</li><li>Delete: remove · Ctrl+Z / Ctrl+Shift+Z: undo / redo</li>
        <li>Ctrl+C / X / V: copy, cut, paste (under the selected composite, or after the selected task) · Ctrl+D: duplicate</li><li>▾ on a composite folds its branch</li>
        <li>Drag the background to pan, wheel to zoom</li></ul>`
      return
    }
    const composite = hasChildren(node)
    const info = composite ? this.registryValue.composites[node.type] : this.registryValue.tasks[node.type]
    const parent = parentOf(tree.root, node.id)
    const fields: Fields = info?.fields ?? {}
    el.innerHTML = `<h3>${esc(info?.label ?? node.type)}</h3><p class="hint">${esc(info?.description ?? 'Unknown node type for this registry.')}</p>
      <label>Id<input data-bind="node-id" value="${esc(node.id)}"></label>
      ${parent?.type === 'random' ? `<label>Weight<input type="number" min="1" max="100" data-bind="weight" value="${esc(node.weight ?? 1)}"></label>` : ''}
      ${Object.entries(fields).map(([name, field]) => this.fieldRow(name, field, node, 'node-field', '', fields)).join('')}
      <h3>Decorators</h3>
      ${(node.decorators ?? []).map((d, i) => this.subItem('dec', i, this.decoratorLabel(d.type), d, this.registryValue.decorators[d.type] ? decoratorFields(this.registryValue.decorators[d.type]!) : {})).join('')}
      <select data-bind="add-decorator"><option value="">+ Decorator…</option>${Object.entries(this.registryValue.decorators).map(([t, d]) => `<option value="${esc(t)}">${esc(d.label)}</option>`).join('')}</select>
      ${composite ? `<h3>Services</h3>${(node.services ?? []).map((s, i) => this.subItem('svc', i, this.registryValue.services[s.type]?.label ?? s.type, s, this.registryValue.services[s.type] ? serviceFields(this.registryValue.services[s.type]!) : {})).join('')}
        <select data-bind="add-service"><option value="">+ Service…</option>${Object.entries(this.registryValue.services).map(([t, s]) => `<option value="${esc(t)}">${esc(s.label)}</option>`).join('')}</select>` : ''}
      ${parent ? '<div class="row node-actions"><button data-action="duplicate">Duplicate</button><button class="danger" data-action="delete-node">Delete node</button></div>' : ''}`
  }

  private subItem(kind: 'dec' | 'svc', index: number, label: string, item: Record<string, unknown>, fields: Fields): string {
    return `<div class="sub ${kind}"><div class="sub-head"><b>${esc(label)}</b><button data-action="remove-${kind}" data-index="${index}" title="Remove">×</button></div>
      ${Object.entries(fields).map(([name, field]) => this.fieldRow(name, field, item, `${kind}-field`, `data-index="${index}"`, fields)).join('')}</div>`
  }

  private fieldRow(name: string, field: Field, item: Record<string, unknown>, bind: string, extra: string, fields: Fields): string {
    const attrs = `data-bind="${bind}" data-field="${esc(name)}" ${extra}`
    const value = item[name]
    const label = esc(field.label ?? name)
    switch (field.kind) {
      case 'number':
        return `<label>${label}<input type="number" step="any" min="${field.min}" max="${field.max}" value="${esc(value ?? '')}" ${attrs}></label>`
      case 'choice':
        return `<label>${label}<select ${attrs}>${field.options.map((o) => `<option ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`
      case 'bool':
        return `<label class="check"><input type="checkbox" ${value ? 'checked' : ''} ${attrs}>${label}</label>`
      case 'text':
        return `<label>${label}<input maxlength="${field.maxLength}" value="${esc(value ?? '')}" ${attrs}></label>`
      case 'lines':
        return `<label>${label} <small>(one per line)</small><textarea rows="3" ${attrs}>${esc(Array.isArray(value) ? value.join('\n') : '')}</textarea></label>`
      case 'point':
        return `<label>${label}<select ${attrs}>${this.pointOptions(value)}</select></label>`
      case 'points':
        return `<label>${label} <small>(comma separated: home, target, ${esc(this.scope.points.join(', ') || 'your points')})</small><input value="${esc(Array.isArray(value) ? value.join(', ') : '')}" ${attrs}></label>`
      case 'key': {
        const keys = this.scope.keys.filter((k) => !field.types || field.types.includes(k.type))
        if (keys.length === 0) return `<p class="hint bad">${label}: add a blackboard key to this tree first.</p>`
        return `<label>${label}<select ${attrs}>${keys.map((k) => `<option value="${esc(k.key)}" ${k.key === value ? 'selected' : ''}>${esc(k.key)} (${esc(k.type)})</option>`).join('')}</select></label>`
      }
      case 'value': {
        const keyField = Object.entries(fields).find(([, f]) => f.kind === 'key')?.[0]
        const type = this.scope.keys.find((k) => k.key === item[keyField ?? ''])?.type ?? 'number'
        return `<label>${label}${this.valueInput(type, value, attrs)}</label>`
      }
      case 'tree':
        return `<label>${label}<select ${attrs}><option value=""></option>${Object.keys(this.file.trees)
          .filter((k) => k !== this.treeKey)
          .map((k) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(this.file.trees[k]!.name)}</option>`)
          .join('')}</select></label>`
    }
  }

  private pointOptions(value: unknown): string {
    return ['home', 'target', ...this.scope.points].map((p) => `<option ${p === value ? 'selected' : ''}>${esc(p)}</option>`).join('')
  }

  private valueInput(type: KeyType, value: unknown, attrs: string): string {
    if (type === 'bool') return `<input type="checkbox" ${value === true ? 'checked' : ''} ${attrs} data-type="bool">`
    if (type === 'number') return `<input type="number" step="any" value="${esc(value ?? 0)}" ${attrs} data-type="number">`
    return `<input maxlength="200" value="${esc(value ?? '')}" ${attrs} data-type="text">`
  }

  private renderPalette(): void {
    const el = this.root.querySelector<HTMLElement>('.palette')!
    const palette = this.palette
    el.hidden = !palette
    if (!palette) return
    el.style.left = `${palette.screen[0]}px`
    el.style.top = `${palette.screen[1]}px`
    if (!el.querySelector('input')) el.innerHTML = '<input data-bind="palette-query" placeholder="Search a node…"><div class="items"></div>'
    const query = palette.query.trim().toLowerCase()
    const groups = new Map<string, Array<[string, string]>>()
    const add = (category: string, type: string, label: string) => {
      if (query && !`${label} ${type}`.toLowerCase().includes(query)) return
      groups.set(category, [...(groups.get(category) ?? []), [type, label]])
    }
    for (const [type, def] of Object.entries(this.registryValue.composites)) add(def.category ?? 'Composites', type, def.label)
    for (const [type, def] of Object.entries(this.registryValue.tasks)) add(def.category ?? 'Tasks', type, def.label)
    el.querySelector('.items')!.innerHTML =
      [...groups].map(([category, items]) => `<h4>${esc(category)}</h4>${items.map(([type, label]) => `<button data-action="pick" data-type="${esc(type)}">${esc(label)}</button>`).join('')}`).join('') || '<p class="hint">No node matches.</p>'
  }

  private openPalette(screen: [number, number], parent: string | null, at: [number, number] | null): void {
    if (!this.current) return
    this.palette = { parent, at, screen, query: '' }
    this.root.querySelector('.palette')!.innerHTML = ''
    this.renderPalette()
    this.root.querySelector<HTMLInputElement>('.palette input')!.focus()
  }

  private closePalette(): void {
    this.palette = null
    this.renderPalette()
    this.focus()
  }

  private pick(type: string): void {
    const palette = this.palette
    const tree = this.current
    if (!palette || !tree) return
    let id = ''
    const done = this.commit((file) => {
      const root = file.trees[this.treeKey]!.root
      const node = createNode(this.registryValue, type, root, this.scope)
      id = node.id
      const place = this.insertionPoint(root, palette.parent)
      if (typeof place === 'string') return place
      if (palette.at) {
        withPositions(root, this.collapsed)
        node.pos = palette.at
        node.children?.forEach((child, i) => (child.pos = [palette.at![0] + i * 240, palette.at![1] + 170]))
      }
      const refused = attach(root, node, place.parent, place.index, this.maxChildren)
      if (refused) return refused
      if (palette.at) sortByX(root, layout(root, this.collapsed), this.collapsed)
    })
    this.closePalette()
    if (done) this.select(id)
  }

  private readonly maxChildren = (type: string): number => Math.min(16, this.registryValue.composites[type]?.maxChildren ?? 16)

  private insertionPoint(root: BtNode, parent: string | null): { parent: string; index?: number } | string {
    if (parent) return { parent }
    const selected = this.selected ? findNode(root, this.selected) : null
    if (selected && hasChildren(selected) && !this.collapsed.has(selected.id)) return { parent: selected.id }
    const above = selected ? parentOf(root, selected.id) : null
    if (selected && above) return { parent: above.id, index: above.children!.findIndex((c) => c.id === selected.id) + 1 }
    if (hasChildren(root)) return { parent: root.id }
    return 'Select a composite to add a node under it.'
  }

  private copy(): boolean {
    const node = this.current && this.selected ? findNode(this.current.root, this.selected) : null
    if (!node) return false
    this.clipboard = clone(node)
    this.say(`Copied ${node.id}.`)
    return true
  }

  private paste(source: BtNode | null, after?: string): void {
    if (!source || !this.current) return
    let id = ''
    const done = this.commit((file) => {
      const root = file.trees[this.treeKey]!.root
      const node = clone(source)
      renameAll(node, root)
      id = node.id
      for (const n of allNodes(node)) if (n.pos) n.pos = [n.pos[0] + 40, n.pos[1] + 40]
      const above = after ? parentOf(root, after) : null
      const place = above ? { parent: above.id, index: above.children!.findIndex((c) => c.id === after) + 1 } : this.insertionPoint(root, null)
      if (typeof place === 'string') return place
      if (findNode(root, place.parent)?.type !== 'random') delete node.weight
      return attach(root, node, place.parent, place.index, this.maxChildren)
    })
    if (done) this.select(id)
  }

  private select(id: string | null): void {
    this.selected = id
    for (const card of this.root.querySelectorAll<HTMLElement>('.card')) card.classList.toggle('selected', card.dataset.node === id)
    this.renderDetails()
  }

  private editNode(edit: (node: BtNode, root: BtNode) => string | null | void): void {
    const id = this.selected
    if (!id) return
    this.commit((file) => {
      const root = file.trees[this.treeKey]!.root
      const node = findNode(root, id)
      return node ? edit(node, root) : null
    })
  }

  private onClick(e: MouseEvent): void {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')
    if (!target) return
    const action = target.dataset.action
    const index = Number(target.dataset.index)
    switch (action) {
      case 'undo':
        return this.undo()
      case 'redo':
        return this.redo()
      case 'fit':
        return this.fit()
      case 'layout':
        this.commit((file) => {
          for (const node of allNodes(file.trees[this.treeKey]!.root)) delete node.pos
        })
        return
      case 'add-tree': {
        let key = ''
        this.commit((file) => {
          for (let n = 1; !key; n++) if (!file.trees[`tree_${n}`]) key = `tree_${n}`
          file.trees[key] = newTree(this.registryValue, 'New tree')
        })
        this.tree = key
        return
      }
      case 'delete-tree':
        if (!confirm(`Delete the tree "${this.current?.name}"?`)) return
        this.commit((file) => {
          delete file.trees[this.treeKey]
        })
        this.dispatchEvent(new CustomEvent('tree-change', { detail: { key: this.treeKey } }))
        return
      case 'add-point': {
        const input = this.root.querySelector<HTMLInputElement>('[data-bind="point-new"]')!
        const name = input.value.trim()
        if (!name) return
        this.commit((file) => {
          const tree = file.trees[this.treeKey]!
          if (tree.points.includes(name)) return `"${name}" already exists.`
          tree.points.push(name)
        })
        return
      }
      case 'remove-point':
        this.commit((file) => {
          const tree = file.trees[this.treeKey]!
          tree.points = tree.points.filter((p) => p !== target.dataset.point)
        })
        return
      case 'add-key':
        this.commit((file) => {
          const tree = file.trees[this.treeKey]!
          let key = ''
          for (let n = 1; !key; n++) if (!tree.keys.some((k) => k.key === `key_${n}`)) key = `key_${n}`
          tree.keys.push({ key, type: 'number', value: 0 })
        })
        return
      case 'remove-key':
        this.commit((file) => {
          file.trees[this.treeKey]!.keys.splice(index, 1)
        })
        return
      case 'remove-dec':
        return this.editNode((node) => {
          node.decorators.splice(index, 1)
        })
      case 'remove-svc':
        return this.editNode((node) => {
          node.services!.splice(index, 1)
        })
      case 'delete-node':
        return this.deleteSelected()
      case 'duplicate':
        return this.duplicate()
      case 'fold': {
        const id = target.dataset.node!
        if (!this.collapsed.delete(id)) this.collapsed.add(id)
        const node = this.current && findNode(this.current.root, id)
        if (node && this.selected && this.selected !== id && findNode(node, this.selected)) this.select(id)
        return this.renderGraph()
      }
      case 'pick':
        return this.pick(target.dataset.type!)
    }
  }

  private duplicate(): void {
    const node = this.current && this.selected ? findNode(this.current.root, this.selected) : null
    if (node && node.id !== this.current!.root.id) this.paste(node, node.id)
  }

  private deleteSelected(): void {
    const id = this.selected
    if (!id) return
    if (this.commit((file) => detach(file.trees[this.treeKey]!.root, id))) this.select(null)
  }

  private onInput(e: Event): void {
    const el = e.target as HTMLInputElement
    if (el.dataset.bind !== 'palette-query' || !this.palette) return
    this.palette.query = el.value
    this.renderPalette()
  }

  private readInput(el: HTMLInputElement, field?: Field): unknown {
    const kind = field?.kind === 'value' ? el.dataset.type : field?.kind ?? el.dataset.type
    if (el.type === 'checkbox') return el.checked
    if (kind === 'number') return el.value === '' ? Number.NaN : Number(el.value)
    if (kind === 'lines') return el.value.split('\n').map((l) => l.trim()).filter(Boolean)
    if (kind === 'points') return el.value.split(/[\s,]+/).filter(Boolean)
    return el.value
  }

  private onChange(e: Event): void {
    const el = e.target as HTMLInputElement
    const bind = el.dataset.bind
    const index = Number(el.dataset.index)
    const name = el.dataset.field ?? ''
    switch (bind) {
      case 'tree-select':
        this.tree = el.value
        return
      case 'tree-name':
        this.commit((file) => {
          file.trees[this.treeKey]!.name = el.value
        })
        return
      case 'key-name':
      case 'key-type':
      case 'key-value':
        this.commit((file) => {
          const key = file.trees[this.treeKey]!.keys[index]!
          if (bind === 'key-name') key.key = el.value.trim()
          if (bind === 'key-type') {
            key.type = el.value as KeyType
            key.value = defaultValue(key.type)
          }
          if (bind === 'key-value') key.value = this.readInput(el) as never
        })
        return
      case 'node-id':
        return this.editNode((node, root) => {
          const id = el.value.trim()
          if (id !== node.id && findNode(root, id)) return `"${id}" is used by another node.`
          node.id = id
          this.selected = id
        })
      case 'weight':
        return this.editNode((node) => {
          node.weight = Number(el.value)
        })
      case 'node-field':
        return this.editNode((node) => this.setField(node, (this.registryValue.composites[node.type] ?? this.registryValue.tasks[node.type])?.fields ?? {}, name, el))
      case 'dec-field':
        return this.editNode((node) => {
          const d = node.decorators[index]!
          this.setField(d, decoratorFields(this.registryValue.decorators[d.type]!), name, el)
        })
      case 'svc-field':
        return this.editNode((node) => {
          const s = node.services![index]!
          this.setField(s, serviceFields(this.registryValue.services[s.type]!), name, el)
        })
      case 'add-decorator':
        if (el.value) {
          const def = this.registryValue.decorators[el.value]!
          const type = el.value
          this.editNode((node) => {
            node.decorators = [...(node.decorators ?? []), { type, ...defaultsOf(decoratorFields(def), this.scope) }]
          })
        }
        return
      case 'add-service':
        if (el.value) {
          const def = this.registryValue.services[el.value]!
          const type = el.value
          this.editNode((node) => {
            node.services = [...(node.services ?? []), { type, ...defaultsOf(serviceFields(def), this.scope) } as never]
          })
        }
        return
    }
  }

  private setField(item: Record<string, unknown>, fields: Fields, name: string, el: HTMLInputElement): void {
    const field = fields[name]
    item[name] = this.readInput(el, field)
    if (field?.kind !== 'key') return
    const type = this.scope.keys.find((k) => k.key === item[name])?.type ?? 'number'
    for (const [other, f] of Object.entries(fields)) if (f.kind === 'value') item[other] = defaultValue(type)
  }

  private toWorld(clientX: number, clientY: number): [number, number] {
    const rect = this.root.querySelector('.graph')!.getBoundingClientRect()
    return [(clientX - rect.left - this.view.x) / this.view.zoom, (clientY - rect.top - this.view.y) / this.view.zoom]
  }

  private toLocal(clientX: number, clientY: number): [number, number] {
    const rect = this.root.querySelector('.app')!.getBoundingClientRect()
    return [clientX - rect.left, clientY - rect.top]
  }

  private onPointerDown(e: PointerEvent): void {
    const target = e.target as HTMLElement
    if (this.palette && !target.closest('.palette')) this.closePalette()
    if (e.button !== 0 || !target.closest('.graph') || target.closest('.toolbar')) return
    const pin = target.closest<HTMLElement>('[data-pin]')
    const card = target.closest<HTMLElement>('.card')
    if (pin && card) {
      this.drag = { kind: 'pin', id: card.dataset.node!, from: pin.dataset.pin as 'top' | 'bottom', start: this.toWorld(e.clientX, e.clientY) }
    } else if (card && this.current) {
      const id = card.dataset.node!
      this.select(id)
      const node = findNode(this.current.root, id)!
      const positions = this.positions()
      const moving = e.shiftKey ? allNodes(node, this.collapsed) : [node]
      this.drag = { kind: 'card', id, start: [e.clientX, e.clientY], origin: new Map(moving.map((n) => [n.id, positions.get(n.id)!])), snapshot: JSON.stringify(this.file), moved: false }
    } else {
      this.select(null)
      this.drag = { kind: 'pan', start: [e.clientX, e.clientY], view: [this.view.x, this.view.y] }
    }
    this.focus()
    e.preventDefault()
  }

  private onPointerMove(e: PointerEvent): void {
    this.pointer = [e.clientX, e.clientY]
    const drag = this.drag
    if (!drag) return
    if (drag.kind === 'pan') {
      this.view.x = drag.view[0] + e.clientX - drag.start[0]
      this.view.y = drag.view[1] + e.clientY - drag.start[1]
      this.root.querySelector<HTMLElement>('.world')!.style.transform = `translate(${this.view.x}px, ${this.view.y}px) scale(${this.view.zoom})`
    } else if (drag.kind === 'card') {
      const dx = (e.clientX - drag.start[0]) / this.view.zoom
      const dy = (e.clientY - drag.start[1]) / this.view.zoom
      if (!drag.moved && Math.hypot(dx, dy) < 3) return
      const root = this.current!.root
      if (!drag.moved) withPositions(root, this.collapsed)
      drag.moved = true
      for (const [id, [x, y]] of drag.origin) {
        const node = findNode(root, id)!
        node.pos = [Math.round(x + dx), Math.round(y + dy)]
        const card = this.root.querySelector<HTMLElement>(`.card[data-node="${CSS.escape(id)}"]`)!
        card.style.left = `${node.pos[0]}px`
        card.style.top = `${node.pos[1]}px`
      }
      this.renderCables()
    } else {
      const card = this.root.querySelector<HTMLElement>(`.card[data-node="${CSS.escape(drag.id)}"]`)!
      const pinAt: [number, number] = [card.offsetLeft + CARD_WIDTH / 2, card.offsetTop + (drag.from === 'bottom' ? card.offsetHeight : 0)]
      const at = this.toWorld(e.clientX, e.clientY)
      this.renderCables(drag.from === 'bottom' ? { from: pinAt, to: at } : { from: at, to: pinAt })
    }
  }

  private cancelDrag(): void {
    const drag = this.drag
    this.drag = null
    if (drag?.kind === 'card' && drag.moved) this.file = JSON.parse(drag.snapshot) as BehaviorFile
    if (drag) this.renderGraph()
  }

  private onPointerUp(e: PointerEvent): void {
    const drag = this.drag
    this.drag = null
    if (!drag) return
    if (drag.kind === 'card' && drag.moved) {
      const root = this.current!.root
      sortByX(root, layout(root, this.collapsed), this.collapsed)
      this.undoStack.push(drag.snapshot)
      this.redoStack = []
      this.changed()
      return
    }
    if (drag.kind !== 'pin') return
    const over = (this.root.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('.card')
    const other = over?.dataset.node
    if (other && other !== drag.id) {
      const [child, parent] = drag.from === 'bottom' ? [other, drag.id] : [drag.id, other]
      this.commit((file) => move(file.trees[this.treeKey]!.root, child, parent, this.maxChildren))
    } else if (!other && drag.from === 'bottom') {
      this.openPalette(this.toLocal(e.clientX, e.clientY), drag.id, this.toWorld(e.clientX, e.clientY).map(Math.round) as [number, number])
    } else this.renderCables()
  }

  private onContextMenu(e: MouseEvent): void {
    if (!(e.target as HTMLElement).closest('.graph')) return
    e.preventDefault()
    const card = (e.target as HTMLElement).closest<HTMLElement>('.card')
    if (card) this.select(card.dataset.node!)
    this.openPalette(this.toLocal(e.clientX, e.clientY), null, card ? null : (this.toWorld(e.clientX, e.clientY).map(Math.round) as [number, number]))
  }

  private onDoubleClick(e: MouseEvent): void {
    const card = (e.target as HTMLElement).closest<HTMLElement>('.card')
    if (card) this.root.querySelector<HTMLElement>('.details input')?.focus()
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault()
    const rect = this.root.querySelector('.graph')!.getBoundingClientRect()
    const [mx, my] = [e.clientX - rect.left, e.clientY - rect.top]
    const zoom = Math.min(2, Math.max(0.25, this.view.zoom * Math.exp(-e.deltaY * 0.0015)))
    this.view.x = mx - ((mx - this.view.x) * zoom) / this.view.zoom
    this.view.y = my - ((my - this.view.y) * zoom) / this.view.zoom
    this.view.zoom = zoom
    this.root.querySelector<HTMLElement>('.world')!.style.transform = `translate(${this.view.x}px, ${this.view.y}px) scale(${zoom})`
  }

  private onKey(e: KeyboardEvent): void {
    const inner = e.composedPath()[0] ?? null
    if (this.palette) {
      if (e.key === 'Escape') this.closePalette()
      if (e.key === 'Enter') this.root.querySelector<HTMLElement>('.palette [data-action="pick"]')?.click()
      return
    }
    if (typing(inner)) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      return e.shiftKey ? this.redo() : this.undo()
    }
    const key = e.key.toLowerCase()
    if (mod && key === 'c') return void this.copy()
    if (mod && key === 'x') {
      if (this.current && this.selected === this.current.root.id) return this.say('The root cannot be cut.')
      if (this.copy()) this.deleteSelected()
      return
    }
    if (mod && key === 'v') return this.paste(this.clipboard)
    if (mod && key === 'd') {
      e.preventDefault()
      return this.duplicate()
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      return this.redo()
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      return this.deleteSelected()
    }
    if (e.key === ' ' && !(inner instanceof HTMLElement && inner.closest('button'))) {
      e.preventDefault()
      const graph = this.root.querySelector('.graph')!.getBoundingClientRect()
      const inside = this.pointer[0] >= graph.left && this.pointer[0] <= graph.right && this.pointer[1] >= graph.top && this.pointer[1] <= graph.bottom
      const [x, y] = inside ? this.pointer : [graph.left + graph.width / 2, graph.top + graph.height / 2]
      this.openPalette(this.toLocal(x, y), null, null)
    }
    if (e.key === 'Escape') this.select(null)
  }
}
