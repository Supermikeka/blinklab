/* ==========================================================
 * 元件原理悬浮弹窗模块 - component-tooltip.js
 * 负责：鼠标悬停元件/引脚时弹出原理、电气参数、接线禁忌、示例代码
 * ==========================================================
 * 数据来源：component_lib.json 中的 knowledge 字段
 * 字段结构示例：
 *   {
 *     "type": "led",
 *     "knowledge": {
 *       "principle": "发光二极管，正向导通时发光",
 *       "electrical": { "正向电压": "2V", "工作电流": "20mA" },
 *       "taboos": ["不可直接接5V电源，需串接限流电阻"],
 *       "exampleCode": "digitalWrite(LED_PIN, HIGH);"
 *     }
 *   }
 * ========================================================== */

class ComponentTooltip {
  /**
   * @param {HardwareLibrary} library 硬件库（读取 knowledge 字段）
   */
  constructor(library) {
    this.library = library;
    this.tooltipEl = null;
    this._hideTimer = null;
    this._showTimer = null;
    this._ensureTooltipEl();
  }

  /** 创建/获取 tooltip DOM */
  _ensureTooltipEl() {
    let el = document.getElementById('hover-tooltip');
    if (!el) {
      el = document.createElement('div');
      el.id = 'hover-tooltip';
      el.className = 'hover-tooltip hidden';
      document.body.appendChild(el);
    }
    // 升级样式：支持更丰富的内容
    el.style.maxWidth = '320px';
    el.style.padding = '0';
    el.style.overflow = 'hidden';
    this.tooltipEl = el;
  }

  /**
   * 绑定到画布SVG（监听元件和引脚的悬停）
   * @param {SVGSVGElement} svg 画布SVG
   * @param {CanvasEngine} engine 画布引擎
   */
  bindToCanvas(svg, engine) {
    this.engine = engine;

    svg.addEventListener('mouseover', (e) => {
      // 检测悬停目标：引脚 or 元件
      const pinEl = e.target.closest('.hw-pin');
      const compEl = e.target.closest('.hw-component, .hw-board');
      if (pinEl) {
        this._showPinTooltip(pinEl, e);
      } else if (compEl) {
        this._showComponentTooltip(compEl, e);
      }
    });

    svg.addEventListener('mouseout', (e) => {
      const pinEl = e.target.closest && e.target.closest('.hw-pin');
      const compEl = e.target.closest && e.target.closest('.hw-component, .hw-board');
      if (pinEl || compEl) {
        this._scheduleHide(200);
      }
    });

    // 跟随鼠标移动
    svg.addEventListener('mousemove', (e) => {
      if (!this.tooltipEl.classList.contains('hidden')) {
        this._position(e.clientX, e.clientY);
      }
    });
  }

  /* ============ 元件悬浮弹窗 ============ */
  _showComponentTooltip(compEl, e) {
    const id = compEl.getAttribute('data-id');
    const obj = this.engine.findObj(id);
    if (!obj) return;

    // 从硬件库查询 knowledge 字段
    const libData = obj.pins && obj.info
      ? this.library.findBoardByType(obj.type)
      : this.library.findComponentByType(obj.type);
    const knowledge = libData?.knowledge || obj.knowledge;

    let html = '';
    // 头部
    html += `<div style="background:#3182ce;color:#fff;padding:6px 10px;font-weight:600;">
      ${obj.name || obj.type}
    </div>`;

    if (knowledge) {
      // 原理
      if (knowledge.principle) {
        html += `<div style="padding:6px 10px;border-bottom:1px solid #4a5568;">
          <div style="font-size:10px;color:#87ceeb;margin-bottom:3px;">原理</div>
          <div style="font-size:12px;">${knowledge.principle}</div>
        </div>`;
      }
      // 电气参数
      if (knowledge.electrical) {
        const params = Object.entries(knowledge.electrical)
          .map(([k, v]) => `${k}: ${v}`).join(' · ');
        html += `<div style="padding:6px 10px;border-bottom:1px solid #4a5568;">
          <div style="font-size:10px;color:#ffd54f;margin-bottom:3px;">电气参数</div>
          <div style="font-size:11px;">${params}</div>
        </div>`;
      }
      // 接线禁忌
      if (knowledge.taboos && knowledge.taboos.length) {
        html += `<div style="padding:6px 10px;border-bottom:1px solid #4a5568;">
          <div style="font-size:10px;color:#ff6b6b;margin-bottom:3px;">⚠ 接线禁忌</div>
          <div style="font-size:11px;">${knowledge.taboos.map(t => `· ${t}`).join('<br>')}</div>
        </div>`;
      }
      // 示例代码
      if (knowledge.exampleCode) {
        html += `<div style="padding:6px 10px;">
          <div style="font-size:10px;color:#69f0ae;margin-bottom:3px;">示例代码</div>
          <pre style="font-family:Consolas,monospace;font-size:10px;color:#b388ff;margin:0;white-space:pre-wrap;">${knowledge.exampleCode}</pre>
        </div>`;
      }
    } else {
      // 无 knowledge 字段时的占位提示
      html += `<div style="padding:10px;font-size:11px;color:#a0aec0;">
        <div>类型：${obj.type}</div>
        <div>尺寸：${obj.width} × ${obj.height}</div>
        <div>引脚数：${obj.pins?.length || 0}</div>
        <div style="margin-top:6px;color:#718096;">（暂无原理知识库，等待导入 component_lib.json）</div>
      </div>`;
    }

    this.tooltipEl.innerHTML = html;
    this._show(e.clientX, e.clientY);
  }

  /* ============ 引脚悬浮弹窗 ============ */
  _showPinTooltip(pinEl, e) {
    const objId = pinEl.getAttribute('data-obj-id');
    const pinId = pinEl.getAttribute('data-pin-id');
    const obj = this.engine.findObj(objId);
    if (!obj) return;
    const pin = obj.pins.find(p => p.id === pinId);
    if (!pin) return;

    const typeColor = {
      power: '#ff6b6b', ground: '#718096', signal: '#87ceeb',
      input: '#ffd54f', output: '#69f0ae', analog: '#b388ff'
    }[pin.type] || '#87ceeb';

    let html = `<div style="background:${typeColor};color:#000;padding:6px 10px;font-weight:600;">
      ${pin.name} (${pin.type})
    </div>`;
    html += `<div style="padding:6px 10px;font-size:11px;">
      <div>电压：${pin.voltage || '未指定'}</div>
      <div>坐标：(${pin.x}, ${pin.y})</div>
      <div>状态：${pin.locked ? '🔒 已锁定' : '✓ 可用'}</div>
    </div>`;
    if (pin.type === 'power') {
      html += `<div style="padding:6px 10px;font-size:11px;color:#ff6b6b;border-top:1px solid #4a5568;">
        ⚠ 电源引脚禁止接信号/输入/输出引脚
      </div>`;
    } else if (pin.type === 'ground') {
      html += `<div style="padding:6px 10px;font-size:11px;color:#87ceeb;border-top:1px solid #4a5568;">
        ✓ GND 可与其他 GND 共地连接
      </div>`;
    }

    this.tooltipEl.innerHTML = html;
    this._show(e.clientX, e.clientY);
  }

  /* ============ 显示/隐藏控制 ============ */
  _show(x, y) {
    clearTimeout(this._hideTimer);
    clearTimeout(this._showTimer);
    this._showTimer = setTimeout(() => {
      this.tooltipEl.classList.remove('hidden');
      this._position(x, y);
    }, 100);  // 100ms 延迟显示，避免频繁闪烁
  }

  _scheduleHide(delay) {
    clearTimeout(this._showTimer);
    this._hideTimer = setTimeout(() => {
      this.tooltipEl.classList.add('hidden');
    }, delay);
  }

  _position(x, y) {
    const rect = this.tooltipEl.getBoundingClientRect();
    let left = x + 14;
    let top = y + 14;
    // 防止超出视口
    if (left + rect.width > window.innerWidth)  left = x - rect.width - 14;
    if (top + rect.height > window.innerHeight) top = y - rect.height - 14;
    this.tooltipEl.style.left = left + 'px';
    this.tooltipEl.style.top = top + 'px';
  }
}

// 暴露到全局
window.ComponentTooltip = ComponentTooltip;
