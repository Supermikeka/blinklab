/* ==========================================================
 * 画布引擎模块 - canvas-engine.js
 * 负责：SVG无限画布、平移缩放、网格标尺、吸附对齐、撤销重做、图层管理、元件渲染框架
 * ==========================================================
 * 核心能力：
 *   1. 全屏SVG画布，右键/中键拖拽平移，滚轮缩放，无限延伸无边界
 *   2. 网格背景 + 顶部/左侧标尺刻度
 *   3. 元件吸附对齐（可开关）
 *   4. 撤销/重做栈
 *   5. 图层管理：置顶、置底、锁定、删除、复制
 *   6. 元件/开发板渲染框架（SVG占位，等待用户库对接）
 * ========================================================== */

class CanvasEngine {
  /**
   * @param {SVGSVGElement} svgEl 主SVG元素
   * @param {Object} options 配置项
   */
  constructor(svgEl, options = {}) {
    this.svg = svgEl;
    this.svgNS = 'http://www.w3.org/2000/svg';

    // 视口状态：x/y为屏幕偏移，scale为缩放倍率
    this.viewport = options.viewport || { x: 0, y: 0, scale: 1 };
    this.gridSize = options.gridSize || 20;       // 网格大小（画布坐标系）
    this.snapEnabled = options.snapEnabled !== false;

    // 画布对象集合
    this.components = [];   // 元件列表
    this.boards = [];       // 开发板列表
    this.selected = null;   // 当前选中对象

    // 撤销/重做栈
    this.history = [];
    this.future = [];
    this.maxHistory = 50;
    this.layerCounter = 0;

    // 画布对象集合
    this.selectedWire = null;   // 当前选中的连线（由ConnectionTool管理）

    // 回调钩子（外部注入）
    this.onSelectCallback = null;         // 选中变化
    this.onComponentMoveCallback = null;  // 元件移动（用于连线刷新）
    this.onViewportChangeCallback = null; // 视口变化
    this.onDeleteObjectCallback = null;   // 元件删除（用于级联删除连线）
    this.onDeselectAllCallback = null;    // 取消所有选中（含连线）

    this._init();
  }

  /* ============ 初始化 ============ */
  _init() {
    this._ensureSvgStructure();
    this._bindEvents();
    this.render();
  }

  /** 构建SVG内部层级：defs(网格pattern) → 背景rect → viewport(wire层/component层) → 标尺 */
  _ensureSvgStructure() {
    const svg = this.svg;
    svg.setAttribute('xmlns', this.svgNS);

    // defs区
    let defs = svg.querySelector('defs');
    if (!defs) {
      defs = document.createElementNS(this.svgNS, 'defs');
      svg.appendChild(defs);
    }
    // 网格pattern
    if (!defs.querySelector('#canvas-grid')) {
      const pattern = document.createElementNS(this.svgNS, 'pattern');
      pattern.setAttribute('id', 'canvas-grid');
      pattern.setAttribute('width', this.gridSize);
      pattern.setAttribute('height', this.gridSize);
      pattern.setAttribute('patternUnits', 'userSpaceOnUse');
      const path = document.createElementNS(this.svgNS, 'path');
      path.setAttribute('d', `M ${this.gridSize} 0 L 0 0 0 ${this.gridSize}`);
      path.setAttribute('fill', 'none');
      // 网格颜色优先读 CSS 变量 --canvas-grid（主题切换用），缺省回退原深色值
      const gridColor = getComputedStyle(document.body).getPropertyValue('--canvas-grid').trim() || 'rgba(255,255,255,0.09)';
      path.setAttribute('stroke', gridColor);
      path.setAttribute('stroke-width', '1');
      pattern.appendChild(path);
      defs.appendChild(pattern);
    }

    // 背景rect（覆盖全屏，承载网格）
    let bg = svg.querySelector('#canvas-bg');
    if (!bg) {
      bg = document.createElementNS(this.svgNS, 'rect');
      bg.setAttribute('id', 'canvas-bg');
      bg.setAttribute('fill', 'url(#canvas-grid)');
      svg.appendChild(bg);
    }
    this.bgRect = bg;

    // 主viewport组（所有元件挂载点）
    let vp = svg.querySelector('#viewport');
    if (!vp) {
      vp = document.createElementNS(this.svgNS, 'g');
      vp.setAttribute('id', 'viewport');
      svg.appendChild(vp);
    }
    this.viewportGroup = vp;

    // 连线层（位于元件下层）
    let wire = vp.querySelector('#wire-layer');
    if (!wire) {
      wire = document.createElementNS(this.svgNS, 'g');
      wire.setAttribute('id', 'wire-layer');
      vp.appendChild(wire);
    }
    this.wireLayer = wire;

    // 元件层
    let comp = vp.querySelector('#component-layer');
    if (!comp) {
      comp = document.createElementNS(this.svgNS, 'g');
      comp.setAttribute('id', 'component-layer');
      vp.appendChild(comp);
    }
    this.componentLayer = comp;

    // 标尺层（不随viewport变换）
    let rulerTop = svg.querySelector('#ruler-top');
    if (!rulerTop) {
      rulerTop = document.createElementNS(this.svgNS, 'g');
      rulerTop.setAttribute('id', 'ruler-top');
      svg.appendChild(rulerTop);
    }
    let rulerLeft = svg.querySelector('#ruler-left');
    if (!rulerLeft) {
      rulerLeft = document.createElementNS(this.svgNS, 'g');
      rulerLeft.setAttribute('id', 'ruler-left');
      svg.appendChild(rulerLeft);
    }
  }

  /** 绑定画布基础事件（平移、缩放、空白点击） */
  _bindEvents() {
    // 滚轮缩放（围绕鼠标点）
    this.svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = this.svg.getBoundingClientRect();
      
      // Ctrl + 滚轮：缩放选中的元件
      if (e.ctrlKey && this.selected) {
        const factor = e.deltaY > 0 ? 0.9 : 1.1;
        const obj = this.selected;
        const newScale = Math.max(0.3, Math.min(3, (obj._scale || 1) * factor));
        obj._scale = newScale;
        if (obj._dom) {
          obj._dom.setAttribute('transform', `translate(${obj.x},${obj.y}) scale(${newScale})`);
        }
        // 触发连线更新
        if (this.onComponentMoveCallback) this.onComponentMoveCallback(obj);
        return;
      }
      
      // 普通滚轮：缩放画布
      const factor = e.deltaY > 0 ? 0.9 : 1.1;
      this.zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
    });

    // 右键/中键拖拽平移
    this.svg.addEventListener('contextmenu', (e) => e.preventDefault());
    let panning = false;
    let panStart = null;
    this.svg.addEventListener('mousedown', (e) => {
      if (e.button === 2 || e.button === 1) {
        panning = true;
        panStart = { mx: e.clientX, my: e.clientY, vx: this.viewport.x, vy: this.viewport.y };
        this.svg.style.cursor = 'grabbing';
        e.preventDefault();
      } else if (e.button === 0 && (e.target === this.svg || e.target === this.bgRect)) {
        // 左键点击空白处取消选择（含连线）
        this.select(null);
        if (this.onDeselectAllCallback) this.onDeselectAllCallback();
      }
    });
    this._onPanMove = (e) => {
      if (!panning) return;
      this.viewport.x = panStart.vx + (e.clientX - panStart.mx);
      this.viewport.y = panStart.vy + (e.clientY - panStart.my);
      this.render();
    };
    this._onPanUp = () => {
      if (panning) {
        panning = false;
        this.svg.style.cursor = '';
      }
    };
    window.addEventListener('mousemove', this._onPanMove);
    window.addEventListener('mouseup', this._onPanUp);
  }

  /* ============ 坐标变换 ============ */
  /** 围绕屏幕点(sx,sy)缩放 */
  zoomAt(sx, sy, factor) {
    const newScale = Math.max(0.2, Math.min(4, this.viewport.scale * factor));
    const actual = newScale / this.viewport.scale;
    // 保持鼠标点对应的画布坐标不变
    this.viewport.x = sx - (sx - this.viewport.x) * actual;
    this.viewport.y = sy - (sy - this.viewport.y) * actual;
    this.viewport.scale = newScale;
    this.render();
  }

  /** 屏幕坐标 → 画布坐标 */
  screenToCanvas(sx, sy) {
    return {
      x: (sx - this.viewport.x) / this.viewport.scale,
      y: (sy - this.viewport.y) / this.viewport.scale
    };
  }

  /** 画布坐标 → 屏幕坐标 */
  canvasToScreen(cx, cy) {
    return {
      x: cx * this.viewport.scale + this.viewport.x,
      y: cy * this.viewport.scale + this.viewport.y
    };
  }

  /** 网格吸附 */
  snap(x, y) {
    if (!this.snapEnabled) return { x, y };
    return {
      x: Math.round(x / this.gridSize) * this.gridSize,
      y: Math.round(y / this.gridSize) * this.gridSize
    };
  }

  /* ============ 主渲染 ============ */
  render() {
    const { x, y, scale } = this.viewport;
    // viewport变换（平移+缩放）
    this.viewportGroup.setAttribute('transform', `translate(${x},${y}) scale(${scale})`);

    // 网格背景跟随视口
    const w = this.svg.clientWidth;
    const h = this.svg.clientHeight;
    this.bgRect.setAttribute('x', 0);
    this.bgRect.setAttribute('y', 0);
    this.bgRect.setAttribute('width', w);
    this.bgRect.setAttribute('height', h);
    // pattern偏移使网格视觉跟随
    const pattern = this.svg.querySelector('#canvas-grid');
    const offX = x % (this.gridSize * scale);
    const offY = y % (this.gridSize * scale);
    pattern.setAttribute('patternTransform', `translate(${offX},${offY}) scale(${scale})`);

    this._renderRulers();
    if (this.onViewportChangeCallback) this.onViewportChangeCallback(this.viewport);
  }

  /** 标尺刻度渲染 */
  _renderRulers() {
    const top = this.svg.querySelector('#ruler-top');
    const left = this.svg.querySelector('#ruler-left');
    top.innerHTML = '';
    left.innerHTML = '';
    const w = this.svg.clientWidth;
    const h = this.svg.clientHeight;
    const step = 100; // 每100画布单位一刻度
    const { x, y, scale } = this.viewport;

    // 顶部水平标尺
    const startCx = Math.floor(-x / scale / step) * step;
    for (let cx = startCx; cx * scale + x < w; cx += step) {
      const sx = cx * scale + x;
      const t = document.createElementNS(this.svgNS, 'text');
      t.setAttribute('x', sx + 2); t.setAttribute('y', 12);
      t.setAttribute('fill', 'rgba(255,255,255,0.4)');
      t.setAttribute('font-size', '10');
      t.textContent = cx;
      top.appendChild(t);
      const tk = document.createElementNS(this.svgNS, 'line');
      tk.setAttribute('x1', sx); tk.setAttribute('y1', 0);
      tk.setAttribute('x2', sx); tk.setAttribute('y2', 6);
      tk.setAttribute('stroke', 'rgba(255,255,255,0.3)');
      top.appendChild(tk);
    }

    // 左侧垂直标尺
    const startCy = Math.floor(-y / scale / step) * step;
    for (let cy = startCy; cy * scale + y < h; cy += step) {
      const sy = cy * scale + y;
      const t = document.createElementNS(this.svgNS, 'text');
      t.setAttribute('x', 2); t.setAttribute('y', sy + 10);
      t.setAttribute('fill', 'rgba(255,255,255,0.4)');
      t.setAttribute('font-size', '10');
      t.textContent = cy;
      left.appendChild(t);
      const tk = document.createElementNS(this.svgNS, 'line');
      tk.setAttribute('x1', 0); tk.setAttribute('y1', sy);
      tk.setAttribute('x2', 6); tk.setAttribute('y2', sy);
      tk.setAttribute('stroke', 'rgba(255,255,255,0.3)');
      left.appendChild(tk);
    }
  }

  /* ============ 元件渲染 ============ */
  /**
   * 添加元件到画布
   * @param {Object} data 元件数据
   * @returns {Object} 渲染后的元件实例
   */
  addComponent(data) {
    const comp = {
      id: data.id || window.hardwareStorage.uid('comp'),
      type: data.type || 'unknown',
      name: data.name || '元件',
      svgContent: data.svgContent || '',
      x: data.x || 0,
      y: data.y || 0,
      width: data.width || 60,
      height: data.height || 60,
      pins: data.pins || [],
      locked: false,
      layer: ++this.layerCounter,
      params: data.params || {},
      ...data
    };
    this.components.push(comp);
    this._renderComponent(comp);
    this._pushHistory({ type: 'add', target: comp });
    return comp;
  }

  /** 渲染单个元件（白色圆角框 + 引脚） */
  _renderComponent(comp) {
    const g = document.createElementNS(this.svgNS, 'g');
    g.setAttribute('class', 'hw-component');
    g.setAttribute('data-id', comp.id);
    const cs = comp._scale || 1;
    g.setAttribute('transform', `translate(${comp.x},${comp.y}) scale(${cs})`);
    if (comp.locked) g.classList.add('locked');

    if (comp.svgContent) {
      const wrap = document.createElementNS(this.svgNS, 'g');
      wrap.innerHTML = comp.svgContent;
      Array.from(wrap.childNodes).forEach(n => g.appendChild(n));
    } else {
      // 元件主体：白色圆角矩形
      const rect = document.createElementNS(this.svgNS, 'rect');
      rect.setAttribute('class', 'hw-comp-body');
      rect.setAttribute('x', 0); rect.setAttribute('y', 0);
      rect.setAttribute('width', comp.width);
      rect.setAttribute('height', comp.height);
      g.appendChild(rect);

      // 图标（居中上方）
      if (comp.icon) {
        const icon = document.createElementNS(this.svgNS, 'text');
        icon.setAttribute('x', comp.width / 2);
        icon.setAttribute('y', comp.height / 2 - 8);
        icon.setAttribute('text-anchor', 'middle');
        icon.setAttribute('dominant-baseline', 'middle');
        icon.setAttribute('font-size', '20');
        icon.setAttribute('pointer-events', 'none');
        icon.textContent = comp.icon;
        g.appendChild(icon);
      }

      // 元件名称（居中下方）
      const t = document.createElementNS(this.svgNS, 'text');
      t.setAttribute('class', 'hw-comp-label');
      t.setAttribute('x', comp.width / 2);
      t.setAttribute('y', comp.height / 2 + (comp.icon ? 10 : 0));
      t.textContent = comp.name;
      g.appendChild(t);
    }

    this._renderPins(g, comp);
    this._bindObjectInteraction(g, comp);
    this.componentLayer.appendChild(g);
    comp._dom = g;
  }

  /** 渲染引脚（彩色圆点 + 标签自动避让） */
  _renderPins(parentG, obj) {
    if (!obj.pins || !obj.pins.length) return;
    const pg = document.createElementNS(this.svgNS, 'g');
    pg.setAttribute('class', 'hw-pins');
    obj.pins.forEach(pin => {
      // 引脚圆点
      const c = document.createElementNS(this.svgNS, 'circle');
      c.setAttribute('cx', pin.x);
      c.setAttribute('cy', pin.y);
      c.setAttribute('r', 4);
      c.setAttribute('class', `hw-pin pin-type-${pin.type || 'signal'}`);
      c.setAttribute('data-pin-id', pin.id);
      c.setAttribute('data-obj-id', obj.id);
      if (pin.locked) c.classList.add('locked');
      pg.appendChild(c);

      // 引脚标签（根据引脚所在边自动放置）
      const lbl = document.createElementNS(this.svgNS, 'text');
      lbl.setAttribute('class', 'hw-pin-label');
      const side = pin.side || 'right';
      const name = pin.name || pin.id;
      const PIN_R = 4;
      const LBL_OFFSET = 5;
      if (side === 'left') {
        lbl.setAttribute('x', pin.x - PIN_R - LBL_OFFSET);
        lbl.setAttribute('y', pin.y + 3);
        lbl.setAttribute('text-anchor', 'end');
      } else if (side === 'right') {
        lbl.setAttribute('x', pin.x + PIN_R + LBL_OFFSET);
        lbl.setAttribute('y', pin.y + 3);
        lbl.setAttribute('text-anchor', 'start');
      } else if (side === 'top') {
        lbl.setAttribute('x', pin.x);
        lbl.setAttribute('y', pin.y - PIN_R - LBL_OFFSET);
        lbl.setAttribute('text-anchor', 'middle');
      } else {
        lbl.setAttribute('x', pin.x);
        lbl.setAttribute('y', pin.y + PIN_R + LBL_OFFSET + 6);
        lbl.setAttribute('text-anchor', 'middle');
      }
      lbl.textContent = name;
      pg.appendChild(lbl);
    });
    parentG.appendChild(pg);
  }

  /** 元件/开发板交互绑定（选中、拖拽移动、元件缩放） */
  _bindObjectInteraction(g, obj) {
    let dragging = false;
    let startMouse = null, startPos = null;
    // 右键上下文菜单
    g.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.select(obj);
      if (this.onContextMenuCallback) this.onContextMenuCallback(obj, e.clientX, e.clientY);
    });
    g.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (obj.locked) return;
      // 点到引脚时不触发元件拖拽（连线工具接管）
      if (e.target.classList && e.target.classList.contains('hw-pin')) return;
      // 校准按钮点击不触发拖拽
      if (e.target.closest('.hw-calibrate-btn')) return;
      e.stopPropagation();
      this.select(obj);
      dragging = true;
      const rect = this.svg.getBoundingClientRect();
      startMouse = this.screenToCanvas(e.clientX - rect.left, e.clientY - rect.top);
      startPos = { x: obj.x, y: obj.y };
    });
    this._onObjMove = (e) => {
      if (!dragging) return;
      const rect = this.svg.getBoundingClientRect();
      const cur = this.screenToCanvas(e.clientX - rect.left, e.clientY - rect.top);
      let nx = startPos.x + (cur.x - startMouse.x);
      let ny = startPos.y + (cur.y - startMouse.y);
      const sp = this.snap(nx, ny);
      obj.x = sp.x; obj.y = sp.y;
      const s = obj._scale || 1;
      g.setAttribute('transform', `translate(${obj.x},${obj.y}) scale(${s})`);
      if (this.onComponentMoveCallback) this.onComponentMoveCallback(obj);
    };
    this._onObjUp = () => {
      if (dragging) {
        dragging = false;
        this._pushHistory({ type: 'move', target: obj, from: startPos, to: { x: obj.x, y: obj.y } });
      }
    };
    window.addEventListener('mousemove', this._onObjMove);
    window.addEventListener('mouseup', this._onObjUp);
  }

  /* ============ 选中管理 ============ */
  select(obj) {
    this.selected = obj;
    document.querySelectorAll('.hw-component.selected, .hw-board.selected, .hw-wire.selected')
      .forEach(el => el.classList.remove('selected'));
    if (obj && obj._dom) obj._dom.classList.add('selected');
    // 选中元件时取消连线选中
    if (obj && this.onDeselectAllCallback) this.onDeselectAllCallback();
    if (this.onSelectCallback) this.onSelectCallback(obj);
  }

  /* ============ 图层管理 ============ */
  bringToFront(obj)  { if (obj && obj._dom) this.componentLayer.appendChild(obj._dom); }
  sendToBack(obj)     { if (obj && obj._dom) this.componentLayer.insertBefore(obj._dom, this.componentLayer.firstChild); }
  toggleLock(obj)     {
    if (!obj) return;
    obj.locked = !obj.locked;
    if (obj._dom) obj._dom.classList.toggle('locked', obj.locked);
  }
  deleteObject(obj)   {
    if (!obj) return;
    // ① 先拍连线快照（必须在级联删除连线之前，否则快照为空）
    const wireSnapshot = this._wireSnapshotFn ? this._wireSnapshotFn(obj.id) : [];
    // ② 级联删除关联连线
    if (this.onDeleteObjectCallback) {
      try { this.onDeleteObjectCallback(obj); } catch (e) { console.warn('级联删除连线失败:', e); }
    }
    // ③ 存入撤销历史（含关联连线快照，支持完整撤销）
    this._pushHistory({ type: 'delete', target: { ...obj, _dom: undefined }, wires: wireSnapshot });
    if (obj._dom) obj._dom.remove();
    this.components = this.components.filter(c => c.id !== obj.id);
    this.boards = this.boards.filter(b => b.id !== obj.id);
    if (this.selected === obj) this.select(null);
  }
  duplicate(obj)      {
    if (!obj) return null;
    const copy = { ...obj, id: window.hardwareStorage.uid(obj.type || 'comp'), x: obj.x + 20, y: obj.y + 20 };
    delete copy._dom;
    return this.components.includes(obj) ? this.addComponent(copy) : this.addBoard(copy);
  }

  /* ============ 开发板渲染 ============ */
  addBoard(data) {
    const board = {
      id: data.id || window.hardwareStorage.uid('board'),
      type: data.type || 'unknown',
      name: data.name || '开发板',
      svgContent: data.svgContent || '',
      x: data.x || 0,
      y: data.y || 0,
      width: data.width || 240,
      height: data.height || 160,
      pins: data.pins || [],
      info: data.info || {},
      peripherals: data.peripherals || {},
      locked: false,
      layer: ++this.layerCounter,
      ...data
    };
    this.boards.push(board);
    this._renderBoard(board);
    return board;
  }

  _renderBoard(board) {
    const g = document.createElementNS(this.svgNS, 'g');
    g.setAttribute('class', 'hw-board');
    g.setAttribute('data-id', board.id);
    const bs = board._scale || 1;
    g.setAttribute('transform', `translate(${board.x},${board.y}) scale(${bs})`);

    if (board.svgContent) {
      const wrap = document.createElementNS(this.svgNS, 'g');
      wrap.innerHTML = board.svgContent;
      Array.from(wrap.childNodes).forEach(n => g.appendChild(n));
    } else {
      // 开发板主体：浅紫色圆角矩形
      const rect = document.createElementNS(this.svgNS, 'rect');
      rect.setAttribute('class', 'hw-board-body');
      rect.setAttribute('x', 0); rect.setAttribute('y', 0);
      rect.setAttribute('width', board.width);
      rect.setAttribute('height', board.height);
      g.appendChild(rect);

      // 开发板名称
      const t = document.createElementNS(this.svgNS, 'text');
      t.setAttribute('class', 'hw-board-label');
      t.setAttribute('x', board.width / 2);
      t.setAttribute('y', board.height / 2 - 8);
      t.textContent = board.name;
      g.appendChild(t);

      // 副标题
      if (board.subtitle) {
        const sub = document.createElementNS(this.svgNS, 'text');
        sub.setAttribute('class', 'hw-board-sub');
        sub.setAttribute('x', board.width / 2);
        sub.setAttribute('y', board.height / 2 + 12);
        sub.textContent = board.subtitle;
        g.appendChild(sub);
      }
    }

    this._renderPins(g, board);

    // 右上角【参数校准】按钮入口（讲师模式可见）
    const btn = document.createElementNS(this.svgNS, 'g');
    btn.setAttribute('class', 'hw-calibrate-btn teacher-only');
    btn.setAttribute('transform', `translate(${board.width - 32}, 6)`);
    const br = document.createElementNS(this.svgNS, 'rect');
    br.setAttribute('width', 26); br.setAttribute('height', 18);
    br.setAttribute('rx', 3); br.setAttribute('fill', '#667eea');
    const bt = document.createElementNS(this.svgNS, 'text');
    bt.setAttribute('x', 13); bt.setAttribute('y', 13);
    bt.setAttribute('text-anchor', 'middle');
    bt.setAttribute('fill', '#fff'); bt.setAttribute('font-size', '9');
    bt.setAttribute('pointer-events', 'none');
    bt.textContent = '校准';
    btn.appendChild(br); btn.appendChild(bt);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.calibrationPage) window.calibrationPage.open(board);
    });
    g.appendChild(btn);

    this._bindObjectInteraction(g, board);
    this.componentLayer.appendChild(g);
    board._dom = g;
  }

  /* ============ 撤销/重做 ============ */
  _pushHistory(action) {
    this.history.push(action);
    if (this.history.length > this.maxHistory) this.history.shift();
    this.future = [];
  }

  undo() {
    const action = this.history.pop();
    if (!action) return;
    this.future.push(action);
    this._applyHistory(action, true);
  }

  redo() {
    const action = this.future.pop();
    if (!action) return;
    this.history.push(action);
    this._applyHistory(action, false);
  }

  /** 应用历史动作（reverse=true为撤销，false为重做） */
  _applyHistory(action, reverse) {
    const t = action.target;
    if (action.type === 'move') {
      const obj = this._findObject(t.id);
      if (obj) {
        const p = reverse ? action.from : action.to;
        obj.x = p.x; obj.y = p.y;
        const us = obj._scale || 1;
        if (obj._dom) obj._dom.setAttribute('transform', `translate(${obj.x},${obj.y}) scale(${us})`);
        if (this.onComponentMoveCallback) this.onComponentMoveCallback(obj);
      }
    } else if (action.type === 'add') {
      if (reverse) {
        // 撤销添加 = 删除
        const obj = this._findObject(t.id);
        if (obj) {
          if (obj._dom) obj._dom.remove();
          this.components = this.components.filter(c => c.id !== t.id);
          this.boards = this.boards.filter(b => b.id !== t.id);
        }
      } else {
        // 重做添加 = 重新加入
        const copy = { ...t }; delete copy._dom;
        if (copy.type && copy.info) this.addBoard(copy);
        else this.addComponent(copy);
      }
    } else if (action.type === 'delete') {
      if (reverse) {
        const copy = { ...t }; delete copy._dom;
        if (copy.info) this.addBoard(copy);
        else this.addComponent(copy);
        // 恢复关联连线
        if (action.wires && action.wires.length > 0 && this.onRestoreWiresCallback) {
          try { this.onRestoreWiresCallback(action.wires); } catch (e) { console.warn('恢复连线失败:', e); }
        }
      } else {
        const obj = this._findObject(t.id);
        if (obj) {
          // 重做删除 = 先拍快照再级联删连线
          const wireSnap = this._wireSnapshotFn ? this._wireSnapshotFn(obj.id) : [];
          if (this.onDeleteObjectCallback) {
            try { this.onDeleteObjectCallback(obj); } catch (e) { console.warn('级联删除连线失败:', e); }
          }
          action.wires = wireSnap; // 更新快照供下次撤销使用
          if (obj._dom) obj._dom.remove();
          this.components = this.components.filter(c => c.id !== t.id);
          this.boards = this.boards.filter(b => b.id !== t.id);
        }
      }
    }
  }

  /** 在元件和开发板中查找 */
  _findObject(id) {
    return this.components.find(c => c.id === id) || this.boards.find(b => b.id === id);
  }

  /** 查找对象的所有连线（供连线工具调用） */
  findObj(id) { return this._findObject(id); }

  /** 重置视口到原点 */
  resetView() {
    this.viewport = { x: 0, y: 0, scale: 1 };
    this.render();
  }

  /** 刷新网格颜色（主题切换时调用，读取 CSS 变量 --canvas-grid） */
  refreshGridColor() {
    const path = this.svg.querySelector('#canvas-grid path');
    if (!path) return;
    const gridColor = getComputedStyle(document.body).getPropertyValue('--canvas-grid').trim() || 'rgba(255,255,255,0.09)';
    path.setAttribute('stroke', gridColor);
    // 同步刷新标尺刻度颜色
    const rulerColor = getComputedStyle(document.body).getPropertyValue('--ruler-stroke').trim() || 'rgba(255,255,255,0.3)';
    this.svg.querySelectorAll('#ruler-top line, #ruler-left line, #ruler-top text, #ruler-left text').forEach(el => {
      el.setAttribute('stroke', rulerColor);
    });
  }
}

// 暴露到全局
window.CanvasEngine = CanvasEngine;
