/* ==========================================================
 * 连线工具模块 - connection-tool.js
 * 负责：引脚吸附连线、平滑路径、合规/违规颜色渲染
 * ==========================================================
 * 颜色规范（严格遵守统一视觉规范）：
 *   - 正常连线：白色发光 #ffffff
 *   - 违规接线：红色闪烁 #ff4444
 *   - AI自动布线：浅蓝高亮 #87ceeb
 *   - 冲突引脚：灰色锁定 #718096
 * ========================================================== */

class ConnectionTool {
  /**
   * @param {CanvasEngine} engine 画布引擎实例
   * @param {HardwareStorage} storage 硬件存储实例
   */
  constructor(engine, storage) {
    this.engine = engine;
    this.storage = storage;

    this.wires = [];         // 已完成连线列表
    this.pendingWire = null; // 正在绘制的连线
    this.activePin = null;   // 当前连线起点 {obj, pin}
    this.selectedWire = null; // 当前选中的连线

    // 回调钩子
    this.onWireSelectCallback = null; // 连线选中变化

    // 颜色常量
    this.colors = {
      normal:    '#ffffff',
      violation: '#ff4444',
      ai:        '#87ceeb',
      locked:    '#718096'
    };

    this.svgNS = 'http://www.w3.org/2000/svg';
    this._bindPinEvents();
    this._bindCanvasMove();
  }

  /* ============ 事件绑定 ============ */
  /** 引脚鼠标按下：开始连线 */
  _bindPinEvents() {
    this.engine.svg.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const pinEl = e.target.closest('.hw-pin');
      if (!pinEl) return;
      if (pinEl.classList.contains('locked')) return; // 冲突引脚锁定
      e.stopPropagation();
      e.preventDefault();
      const objId = pinEl.getAttribute('data-obj-id');
      const pinId = pinEl.getAttribute('data-pin-id');
      const obj = this.engine.findObj(objId);
      const pin = obj?.pins.find(p => p.id === pinId);
      if (!obj || !pin) return;
      this._startWire(obj, pin);
    });
  }

  /** 计算引脚的全局坐标（考虑元件缩放） */
  _pinGlobalPos(obj, pin) {
    const s = obj._scale || 1;
    return { x: obj.x + pin.x * s, y: obj.y + pin.y * s };
  }

  /** 鼠标移动：实时绘制临时连线 + 实时校验 */
  _bindCanvasMove() {
    this.engine.svg.addEventListener('mousemove', (e) => {
      if (!this.pendingWire) return;
      const rect = this.engine.svg.getBoundingClientRect();
      const pt = this.engine.screenToCanvas(e.clientX - rect.left, e.clientY - rect.top);

      // 检测是否悬停在另一引脚上
      let endPt = pt;
      let valid = true;
      let endPinSide = null;
      const pinEl = e.target.closest && e.target.closest('.hw-pin');
      if (pinEl && !pinEl.classList.contains('locked')) {
        const objId = pinEl.getAttribute('data-obj-id');
        const pinId = pinEl.getAttribute('data-pin-id');
        const obj = this.engine.findObj(objId);
        const pin = obj?.pins.find(p => p.id === pinId);
        if (obj && pin && pin.id !== this.activePin.pin.id) {
          endPt = this._pinGlobalPos(obj, pin);
          endPinSide = pin.side || null;
          const result = this.storage.validateConnection(this.activePin.pin, pin);
          valid = result.allowed;
        }
      }
      this.pendingWire.end = endPt;
      this.pendingWire.valid = valid;
      this.pendingWire.endPinSide = endPinSide;
      this._renderPendingWire();
    });

    window.addEventListener('mouseup', (e) => {
      if (!this.pendingWire) return;
      const pinEl = e.target.closest && e.target.closest('.hw-pin');
      if (pinEl && !pinEl.classList.contains('locked')) {
        const objId = pinEl.getAttribute('data-obj-id');
        const pinId = pinEl.getAttribute('data-pin-id');
        const obj = this.engine.findObj(objId);
        const pin = obj?.pins.find(p => p.id === pinId);
        if (obj && pin && pin.id !== this.activePin.pin.id) {
          this._completeWire(obj, pin);
          return;
        }
      }
      this._cancelPendingWire();
    });
  }

  /* ============ 连线绘制 ============ */
  /** 开始连线 */
  _startWire(obj, pin) {
    this.activePin = { obj, pin };
    const pos = this._pinGlobalPos(obj, pin);
    this.pendingWire = {
      start: { x: pos.x, y: pos.y },
      end:   { x: pos.x, y: pos.y },
      valid: true
    };
  }

  /** 完成连线 */
  _completeWire(endObj, endPin) {
    const result = this.storage.validateConnection(this.activePin.pin, endPin);
    const wire = {
      id: this.storage.uid('wire'),
      from: { objId: this.activePin.obj.id, pinId: this.activePin.pin.id },
      to:   { objId: endObj.id, pinId: endPin.id },
      valid: result.allowed,
      reason: result.reason,
      type: 'manual' // manual | ai
    };
    this.wires.push(wire);
    this._renderWire(wire);
    this._cancelPendingWire();
  }

  /** 取消正在绘制的连线 */
  _cancelPendingWire() {
    if (this.pendingWire && this.pendingWire._dom) {
      this.pendingWire._dom.remove();
    }
    this.pendingWire = null;
    this.activePin = null;
  }

  /** 渲染临时连线（虚线，颜色实时反映合规状态） */
  _renderPendingWire() {
    if (!this.pendingWire) return;
    if (!this.pendingWire._dom) {
      const path = document.createElementNS(this.svgNS, 'path');
      path.setAttribute('class', 'hw-wire pending');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke-dasharray', '6 3');
      this.engine.wireLayer.appendChild(path);
      this.pendingWire._dom = path;
    }
    const d = this._buildPath(this.pendingWire.start, this.pendingWire.end, this.activePin?.pin?.side, this.pendingWire.endPinSide);
    this.pendingWire._dom.setAttribute('d', d);
    let color = this._pinTypeColor(this.activePin?.pin?.type);
    if (!this.pendingWire.valid) color = this.colors.violation;
    this.pendingWire._dom.setAttribute('stroke', color);
  }

  /** 根据引脚类型返回连线颜色 */
  _pinTypeColor(pinType) {
    const map = {
      power:   '#22c55e',
      vcc:     '#22c55e',
      ground:  '#6b7280',
      gnd:     '#6b7280',
      digital: '#3b82f6',
      signal:  '#3b82f6',
      dout:    '#3b82f6',
      din:     '#3b82f6',
      dinout:  '#3b82f6',
      pwm:     '#3b82f6',
      analog:  '#a855f7',
      ain:     '#a855f7',
      i2c:     '#f97316',
      sda:     '#f97316',
      scl:     '#f97316',
    };
    return map[pinType] || this.colors.normal;
  }

  /** 渲染已完成连线（按引脚类型着色） */
  _renderWire(wire) {
    const fromObj = this.engine.findObj(wire.from.objId);
    const toObj = this.engine.findObj(wire.to.objId);
    const fromPin = fromObj?.pins.find(p => p.id === wire.from.pinId);
    const toPin = toObj?.pins.find(p => p.id === wire.to.pinId);
    if (!fromObj || !toObj || !fromPin || !toPin) return;

    const start = this._pinGlobalPos(fromObj, fromPin);
    const end   = this._pinGlobalPos(toObj, toPin);

    const path = document.createElementNS(this.svgNS, 'path');
    let cls = 'hw-wire';
    if (!wire.valid) cls += ' violation';
    if (wire.type === 'ai') cls += ' ai';
    path.setAttribute('class', cls);
    // 根据引脚方向构建路径，确保连线准确连接到触点
    path.setAttribute('d', this._buildPath(start, end, fromPin.side, toPin.side));
    path.setAttribute('fill', 'none');

    if (!wire.valid) {
      path.setAttribute('stroke', this.colors.violation);
    } else {
      const color = this._pinTypeColor(fromPin.type) || this._pinTypeColor(toPin.type) || this.colors.normal;
      path.setAttribute('stroke', color);
    }
    path.setAttribute('data-wire-id', wire.id);

    path.addEventListener('click', (e) => {
      e.stopPropagation();
      this.selectWire(wire.id);
    });

    this.engine.wireLayer.appendChild(path);
    wire._dom = path;
  }

  /** 元件移动后刷新所有连线端点与颜色 */
  refreshAllWires() {
    this.wires.forEach(wire => {
      const fromObj = this.engine.findObj(wire.from.objId);
      const toObj = this.engine.findObj(wire.to.objId);
      const fromPin = fromObj?.pins.find(p => p.id === wire.from.pinId);
      const toPin = toObj?.pins.find(p => p.id === wire.to.pinId);
      if (!fromObj || !toObj || !fromPin || !toPin) return;
      const start = this._pinGlobalPos(fromObj, fromPin);
      const end   = this._pinGlobalPos(toObj, toPin);
      if (wire._dom) {
        wire._dom.setAttribute('d', this._buildPath(start, end, fromPin.side, toPin.side));
        if (wire.valid) {
          const color = this._pinTypeColor(fromPin.type) || this._pinTypeColor(toPin.type) || this.colors.normal;
          wire._dom.setAttribute('stroke', color);
        }
      }
    });
  }

  /** 构建平滑贝塞尔路径（自动避让感，根据引脚方向调整控制点） */
  _buildPath(start, end, fromSide, toSide) {
    const dx = Math.abs(end.x - start.x);
    const dy = Math.abs(end.y - start.y);
    const dist = Math.sqrt(dx * dx + dy * dy);
    const offset = Math.max(30, Math.min(120, dist * 0.35));

    // 根据引脚所在方向决定贝塞尔控制点延伸方向
    let cp1x = start.x + offset;  // 默认：从右侧延伸
    let cp2x = end.x - offset;    // 默认：从左侧进入

    if (fromSide === 'left') cp1x = start.x - offset;
    if (toSide === 'right') cp2x = end.x + offset;

    return `M ${start.x} ${start.y} C ${cp1x} ${start.y}, ${cp2x} ${end.y}, ${end.x} ${end.y}`;
  }

  /** 删除连线 */
  removeWire(wireId) {
    const idx = this.wires.findIndex(w => w.id === wireId);
    if (idx >= 0) {
      const wire = this.wires[idx];
      if (wire._dom) wire._dom.remove();
      if (this.selectedWire === wire) {
        this.selectedWire = null;
        this.engine.selectedWire = null;
        if (this.onWireSelectCallback) this.onWireSelectCallback(null);
      }
      this.wires.splice(idx, 1);
    }
  }

  /** 选中连线 */
  selectWire(wireId) {
    // 取消之前选中
    this.deselectWire();
    const wire = this.wires.find(w => w.id === wireId);
    if (!wire) return;
    this.selectedWire = wire;
    this.engine.selectedWire = wire;
    if (wire._dom) wire._dom.classList.add('selected');
    // 同时取消元件选中
    this.engine.select(null);
    if (this.onWireSelectCallback) this.onWireSelectCallback(wire);
  }

  /** 取消选中连线 */
  deselectWire() {
    if (this.selectedWire && this.selectedWire._dom) {
      this.selectedWire._dom.classList.remove('selected');
    }
    this.selectedWire = null;
    this.engine.selectedWire = null;
    if (this.onWireSelectCallback) this.onWireSelectCallback(null);
  }

  /** 删除当前选中的连线 */
  deleteSelectedWire() {
    if (!this.selectedWire) return;
    this.removeWire(this.selectedWire.id);
  }

  /** 删除与指定元件关联的所有连线 */
  removeWiresForObject(objId) {
    const wiresToRemove = this.wires.filter(w => w.from.objId === objId || w.to.objId === objId);
    wiresToRemove.forEach(w => {
      if (w._dom) w._dom.remove();
      if (this.selectedWire === w) {
        this.selectedWire = null;
        this.engine.selectedWire = null;
      }
    });
    this.wires = this.wires.filter(w => w.from.objId !== objId && w.to.objId !== objId);
    if (this.selectedWire === null && this.onWireSelectCallback) {
      this.onWireSelectCallback(null);
    }
  }

  /** 清空所有连线 */
  clearAll() {
    this.wires.forEach(w => { if (w._dom) w._dom.remove(); });
    this.wires = [];
  }

  /**
   * AI自动布线接口
   * 接收 AI 返回的连线规格（支持两种格式）：
   *   1. 点分字符串：{ from: "boardId.pinId", to: "compId.pinId" }
   *   2. 对象格式：  { from: {objId, pinId}, to: {objId, pinId} }
   * 内部统一转换为 {objId, pinId} 格式后渲染
   * @param {Array} wireSpecs 连线规格数组
   */
  addAIWires(wireSpecs) {
    wireSpecs.forEach(spec => {
      const from = this._normalizeWireEnd(spec.from);
      const to   = this._normalizeWireEnd(spec.to);
      if (!from || !to) return;
      const wire = {
        id: this.storage.uid('wire'),
        from, to,
        valid: spec.valid !== false,
        reason: 'AI自动布线',
        type: 'ai'
      };
      this.wires.push(wire);
      this._renderWire(wire);
    });
  }

  /** 将点分字符串 "objId.pinId" 或对象 {objId, pinId} 统一为 {objId, pinId} */
  _normalizeWireEnd(end) {
    if (!end) return null;
    if (typeof end === 'string') {
      const idx = end.indexOf('.');
      if (idx < 0) return null;
      return { objId: end.slice(0, idx), pinId: end.slice(idx + 1) };
    }
    if (end.objId && end.pinId) return { objId: end.objId, pinId: end.pinId };
    return null;
  }

  /**
   * 从快照恢复连线（用于加载已保存的工程）
   * @param {Object} fromObj 起点元件对象
   * @param {string} fromPinId 起点引脚ID
   * @param {Object} toObj 终点元件对象
   * @param {string} toPinId 终点引脚ID
   * @param {string} type 连线类型：manual | ai
   * @param {boolean} valid 是否合规
   */
  addWireFromSnapshot(fromObj, fromPinId, toObj, toPinId, type = 'manual', valid = true) {
    const fromPin = fromObj?.pins.find(p => p.id === fromPinId);
    const toPin = toObj?.pins.find(p => p.id === toPinId);
    if (!fromObj || !toObj || !fromPin || !toPin) return;

    const result = this.storage.validateConnection(fromPin, toPin);
    const wire = {
      id: this.storage.uid('wire'),
      from: { objId: fromObj.id, pinId: fromPinId },
      to:   { objId: toObj.id, pinId: toPinId },
      valid: result.allowed,
      reason: result.reason,
      type: type || 'manual'
    };
    this.wires.push(wire);
    this._renderWire(wire);
  }
}

// 暴露到全局
window.ConnectionTool = ConnectionTool;
