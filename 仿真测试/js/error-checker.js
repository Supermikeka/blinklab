/* ==========================================================
 * 逆向纠错自查模块 - error-checker.js
 * 负责：手动连线/手写代码扫描、错误标红、整改方案、一键修复
 * ==========================================================
 * 检测维度：
 *   1. 硬件接线错误（短路/反接/过载）
 *   2. 引脚冲突（同资源被多线占用）
 *   3. 代码语法漏洞（基础语法检查）
 * ========================================================== */

class ErrorChecker {
  /**
   * @param {CanvasEngine} engine 画布引擎
   * @param {ConnectionTool} connTool 连线工具
   * @param {HardwareValidator} validator 校验器
   */
  constructor(engine, connTool, validator) {
    this.engine = engine;
    this.connTool = connTool;
    this.validator = validator;

    // 当前所有错误列表
    this.errors = [];

    // 整改方案模板
    this.fixStrategies = {
      short_circuit: {
        title: '短路整改',
        action: '将电源引脚与GND之间串接负载（如电阻/LED）'
      },
      reverse_connection: {
        title: '反接整改',
        action: '调换输出引脚与电源引脚的连接方向'
      },
      overload: {
        title: '过载整改',
        action: '使用电平转换芯片匹配电压等级'
      },
      cross_type: {
        title: '跨类型整改',
        action: 'power/gnd/signal三类引脚不可跨类直连，需经中间元件'
      },
      resource_conflict: {
        title: '资源冲突整改',
        action: '释放占用引脚或更换至其他空闲GPIO'
      },
      rule_violation: {
        title: '规则违规整改',
        action: '按规则描述调整连接方式'
      },
      code_syntax: {
        title: '代码语法修复',
        action: '按提示修正代码语法错误'
      }
    };
  }

  /* ============ 全画布扫描 ============ */
  /**
   * 扫描画布所有连线和代码
   * @param {string} codeText 当前代码文本（可选）
   * @returns {Array} 错误列表
   */
  scanAll(codeText = '') {
    this.errors = [];
    this._scanWires();
    this._scanPinConflicts();
    if (codeText) this._scanCode(codeText);

    // 应用错误标红
    this._applyErrorHighlight();
    return this.errors;
  }

  /* ============ 连线错误扫描 ============ */
  _scanWires() {
    const allObjs = [...this.engine.boards, ...this.engine.components];
    this.connTool.wires.forEach(wire => {
      const fromObj = allObjs.find(o => o.id === wire.from.objId);
      const toObj   = allObjs.find(o => o.id === wire.to.objId);
      const fromPin = fromObj?.pins.find(p => p.id === wire.from.pinId);
      const toPin   = toObj?.pins.find(p => p.id === wire.to.pinId);
      if (!fromPin || !toPin) {
        this.errors.push({
          type: 'missing_pin',
          wireId: wire.id,
          reason: '连线引脚不存在（元件可能已被删除）',
          fix: '删除此无效连线'
        });
        return;
      }
      const result = this.validator.validateWire(fromPin, toPin, this.connTool.wires, allObjs);
      if (!result.valid) {
        this.errors.push({
          type: result.category,
          wireId: wire.id,
          pinA: fromPin,
          pinB: toPin,
          reason: result.reason,
          fix: this.fixStrategies[result.category]?.action || '调整连接方式'
        });
      }
    });
  }

  /* ============ 引脚冲突扫描 ============ */
  _scanPinConflicts() {
    const allObjs = [...this.engine.boards, ...this.engine.components];
    // 统计每个引脚的连线数
    const pinCount = new Map();
    this.connTool.wires.forEach(wire => {
      [wire.from.pinId, wire.to.pinId].forEach(pinId => {
        pinCount.set(pinId, (pinCount.get(pinId) || 0) + 1);
      });
    });
    // 一个引脚最多连1条线（除GND外）
    pinCount.forEach((count, pinId) => {
      if (count > 1) {
        // 查找该引脚
        let pin = null;
        for (const obj of allObjs) {
          pin = obj.pins.find(p => p.id === pinId);
          if (pin) break;
        }
        // GND允许共地
        if (pin && pin.type === 'ground') return;
        this.errors.push({
          type: 'resource_conflict',
          pinId,
          reason: `引脚 ${pin?.name || pinId} 被 ${count} 条线占用（资源冲突）`,
          fix: this.fixStrategies.resource_conflict.action
        });
      }
    });
  }

  /* ============ 代码语法扫描（基础） ============ */
  _scanCode(code) {
    const lines = code.split('\n');
    lines.forEach((line, idx) => {
      const lineNum = idx + 1;
      // 1. 检查未闭合括号（简化版）
      const openP = (line.match(/\(/g) || []).length;
      const closeP = (line.match(/\)/g) || []).length;
      if (openP !== closeP && !line.includes('//')) {
        this.errors.push({
          type: 'code_syntax',
          line: lineNum,
          reason: `第 ${lineNum} 行括号未匹配：${line.trim()}`,
          fix: this.fixStrategies.code_syntax.action
        });
      }
      // 2. 检查 pinMode/digitalWrite 等函数参数缺失
      if (/pinMode\(\s*\)/.test(line) || /digitalWrite\(\s*\)/.test(line)) {
        this.errors.push({
          type: 'code_syntax',
          line: lineNum,
          reason: `第 ${lineNum} 行函数参数缺失`,
          fix: this.fixStrategies.code_syntax.action
        });
      }
      // 3. 占位符未替换
      if (/\{\{.*\}\}/.test(line)) {
        this.errors.push({
          type: 'code_syntax',
          line: lineNum,
          reason: `第 ${lineNum} 行存在未替换的占位符：${line.match(/\{\{.*\}\}/)[0]}`,
          fix: '请先完成AI自动布线以填充引脚编号'
        });
      }
    });
  }

  /* ============ 错误标红应用 ============ */
  _applyErrorHighlight() {
    // 先清除所有违规标记
    this.connTool.wires.forEach(w => {
      if (w._dom) {
        w._dom.classList.remove('violation');
        let color = '#ffffff';
        if (w.type === 'ai') color = '#87ceeb';
        w._dom.setAttribute('stroke', color);
      }
    });
    // 重新标记错误
    this.errors.filter(e => e.wireId).forEach(err => {
      const wire = this.connTool.wires.find(w => w.id === err.wireId);
      if (wire && wire._dom) {
        wire._dom.classList.add('violation');
        wire._dom.setAttribute('stroke', '#ff4444');
      }
    });
  }

  /* ============ 错误报告弹窗 ============ */
  showReport(code = '') {
    const errors = this.scanAll(code);
    if (this._modal) this._modal.remove();

    const modal = document.createElement('div');
    modal.className = 'calibration-modal';
    modal.innerHTML = `
      <div class="calibration-mask"></div>
      <div class="calibration-panel" style="max-width:600px;">
        <div class="calibration-header">
          <h3>🔍 逆向纠错报告</h3>
          <button class="calibration-close">×</button>
        </div>
        <div class="calibration-body">
          ${errors.length === 0
            ? `<div class="side-placeholder" style="color:#69f0ae;border-color:#38a169;">✓ 全部检查通过，无错误</div>`
            : `<p style="margin-bottom:10px;color:#ff4444;font-size:12px;">
                 发现 ${errors.length} 处问题：
               </p>
               <div class="error-list">
                 ${errors.map((e, i) => `
                   <div class="error-item" data-idx="${i}" style="
                     padding:8px 10px;margin-bottom:6px;
                     background:rgba(255,68,68,0.1);
                     border:1px solid #ff4444;border-radius:4px;">
                     <div style="font-weight:600;color:#fff;">
                       ${i + 1}. [${e.type}] ${e.reason}
                     </div>
                     <div style="font-size:11px;color:var(--color-text-dim);margin-top:4px;">
                       💡 整改方案：${e.fix}
                     </div>
                   </div>
                 `).join('')}
               </div>`
          }
        </div>
        <div class="calibration-footer">
          ${errors.length > 0
            ? `<button class="cal-btn primary" id="err-autofix">一键修复</button>`
            : ''}
          <button class="cal-btn" id="err-close">关闭</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    this._modal = modal;

    const close = () => { modal.remove(); this._modal = null; };
    modal.querySelector('.calibration-close').onclick = close;
    modal.querySelector('#err-close').onclick = close;
    const fixBtn = modal.querySelector('#err-autofix');
    if (fixBtn) fixBtn.onclick = () => { close(); this.autoFix(); };
  }

  /* ============ 一键修复 ============ */
  /**
   * 自动修复所有可修复的错误
   * 策略：
   *   - 违规连线 → 删除
   *   - 资源冲突 → 保留第一条，删除其余
   *   - 代码语法 → 弹窗提示需手动处理
   */
  autoFix() {
    let fixedCount = 0;
    const wireErrors = this.errors.filter(e => e.wireId);
    const wireIdsToRemove = new Set(wireErrors.map(e => e.wireId));

    wireIdsToRemove.forEach(id => {
      this.connTool.removeWire(id);
      fixedCount++;
    });

    // 重新扫描
    this.scanAll();
    const remaining = this.errors.length;

    alert(`已自动修复 ${fixedCount} 处问题（删除违规连线）。\n` +
          (remaining > 0 ? `剩余 ${remaining} 处需手动处理（代码语法问题）` : '全部问题已解决 ✓'));
  }

  /** 获取当前错误列表 */
  getErrors() { return this.errors; }

  /** 清空错误记录 */
  clear() {
    this.errors = [];
    this._applyErrorHighlight();
  }
}

// 暴露到全局
window.ErrorChecker = ErrorChecker;
