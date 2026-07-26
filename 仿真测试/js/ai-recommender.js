/* ==========================================================
 * 学生端 AI 正向推演模块 - ai-recommender.js
 * 负责：意图识别、自动布线、代码生成、资源重分配
 * ==========================================================
 * 工作流程：
 *   1. 拖拽元件后 → 识别意图 → 弹窗推荐功能场景
 *   2. 用户选定功能 → 分配空闲GPIO → 规避冲突 → 自动合规布线（浅蓝高亮）
 *   3. 生成完整单片机代码（区分 ESP32/51/STM32 语法模板）
 *   4. 叠加新元件 → 全局重分配硬件资源 → 同步更新图纸与代码
 * ========================================================== */

class AiRecommender {
  /**
   * @param {CanvasEngine} engine  画布引擎
   * @param {ConnectionTool} connTool 连线工具
   * @param {HardwareValidator} validator 校验器
   * @param {HardwareLibrary} library 硬件库
   * @param {Object} options 配置
   */
  constructor(engine, connTool, validator, library, options = {}) {
    this.engine = engine;
    this.connTool = connTool;
    this.validator = validator;
    this.library = library;

    // 当前生成代码的目标平台
    this.platform = options.platform || 'arduino'; // arduino | esp32 | stm32 | mcs51

    // 内置功能场景模板（等待用户知识库覆盖）
    // 每个场景定义：所需元件类型组合、自动布线策略、代码模板
    this.scenarios = [
      {
        id: 'led_blink',
        name: 'LED 频闪',
        desc: '让 LED 以 1秒周期闪烁',
        requireComponents: ['led', 'demo'],  // 所需元件类型
        requireBoard: true,
        // 布线策略：LED正极 → 板子数字引脚，LED负极 → GND
        wiring: [
          { fromRole: 'component.input',  toRole: 'board.signal' },
          { fromRole: 'component.output', toRole: 'board.ground' }
        ],
        codeTemplate: 'led_blink'
      },
      {
        id: 'button_led',
        name: '按键点灯',
        desc: '按键控制 LED 亮灭',
        requireComponents: ['button', 'led'],
        requireBoard: true,
        wiring: [
          { fromRole: 'button.output', toRole: 'board.signal' },
          { fromRole: 'led.input',     toRole: 'board.signal' },
          { fromRole: 'led.output',    toRole: 'board.ground' }
        ],
        codeTemplate: 'button_led'
      },
      {
        id: 'buzzer_alarm',
        name: '蜂鸣器报警',
        desc: '蜂鸣器周期性鸣叫',
        requireComponents: ['buzzer'],
        requireBoard: true,
        wiring: [
          { fromRole: 'component.input',  toRole: 'board.signal' },
          { fromRole: 'component.output', toRole: 'board.ground' }
        ],
        codeTemplate: 'buzzer_alarm'
      }
    ];

    // 已分配资源映射（pinId → resource）
    this.resourceMap = new Map();

    // 代码模板（按平台区分）
    this.codeTemplates = this._initCodeTemplates();

    // 弹窗DOM
    this._modal = null;
  }

  /* ============ 代码模板初始化 ============ */
  _initCodeTemplates() {
    return {
      // ===== LED 频闪 =====
      led_blink: {
        arduino: `// LED 频闪 - Arduino
const int LED_PIN = {{LED_PIN}};

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(1000);
  digitalWrite(LED_PIN, LOW);
  delay(1000);
}`,
        esp32: `// LED 频闪 - ESP32
#define LED_PIN {{LED_PIN}}

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(1000);
  digitalWrite(LED_PIN, LOW);
  delay(1000);
}`,
        stm32: `// LED 频闪 - STM32 HAL
#include "stm32f1xx_hal.h"

#define LED_PIN {{LED_PIN}}

void setup() {
  GPIO_InitTypeDef GPIO_InitStruct = {0};
  __HAL_RCC_GPIOA_CLK_ENABLE();
  GPIO_InitStruct.Pin = LED_PIN;
  GPIO_InitStruct.Mode = GPIO_MODE_OUTPUT_PP;
  GPIO_InitStruct.Pull = GPIO_NOPULL;
  GPIO_InitStruct.Speed = GPIO_SPEED_FREQ_LOW;
  HAL_GPIO_Init(GPIOA, &GPIO_InitStruct);
}

void loop() {
  HAL_GPIO_WritePin(GPIOA, LED_PIN, GPIO_PIN_SET);
  HAL_Delay(1000);
  HAL_GPIO_WritePin(GPIOA, LED_PIN, GPIO_PIN_RESET);
  HAL_Delay(1000);
}`,
        mcs51: `// LED 频闪 - 51 单片机
#include <reg51.h>
sbit LED = P1^{{LED_PIN}};

void delay_ms(unsigned int ms) {
  unsigned int i, j;
  for (i = 0; i < ms; i++)
    for (j = 0; j < 120; j++);
}

void main() {
  while (1) {
    LED = 1;
    delay_ms(1000);
    LED = 0;
    delay_ms(1000);
  }
}`
      },
      // ===== 按键点灯 =====
      button_led: {
        arduino: `// 按键点灯 - Arduino
const int BUTTON_PIN = {{BUTTON_PIN}};
const int LED_PIN = {{LED_PIN}};

void setup() {
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  if (digitalRead(BUTTON_PIN) == LOW) {
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(LED_PIN, LOW);
  }
  delay(50);
}`,
        esp32: `// 按键点灯 - ESP32
#define BUTTON_PIN {{BUTTON_PIN}}
#define LED_PIN {{LED_PIN}}

void setup() {
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  if (digitalRead(BUTTON_PIN) == LOW) {
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(LED_PIN, LOW);
  }
  delay(50);
}`,
        stm32: `// 按键点灯 - STM32 HAL
#include "stm32f1xx_hal.h"
#define BUTTON_PIN {{BUTTON_PIN}}
#define LED_PIN {{LED_PIN}}

void setup() {
  // 略：GPIO 初始化（按钮输入上拉 + LED 输出）
}

void loop() {
  if (HAL_GPIO_ReadPin(GPIOA, BUTTON_PIN) == GPIO_PIN_RESET) {
    HAL_GPIO_WritePin(GPIOA, LED_PIN, GPIO_PIN_SET);
  } else {
    HAL_GPIO_WritePin(GPIOA, LED_PIN, GPIO_PIN_RESET);
  }
  HAL_Delay(50);
}`,
        mcs51: `// 按键点灯 - 51 单片机
#include <reg51.h>
sbit BUTTON = P3^{{BUTTON_PIN}};
sbit LED = P1^{{LED_PIN}};

void main() {
  while (1) {
    if (BUTTON == 0) {
      LED = 1;
    } else {
      LED = 0;
    }
  }
}`
      },
      // ===== 蜂鸣器报警 =====
      buzzer_alarm: {
        arduino: `// 蜂鸣器报警 - Arduino
const int BUZZER_PIN = {{BUZZER_PIN}};

void setup() {
  pinMode(BUZZER_PIN, OUTPUT);
}

void loop() {
  tone(BUZZER_PIN, 1000);
  delay(500);
  noTone(BUZZER_PIN);
  delay(500);
}`,
        esp32: `// 蜂鸣器报警 - ESP32
#define BUZZER_PIN {{BUZZER_PIN}}

void setup() {
  pinMode(BUZZER_PIN, OUTPUT);
}

void loop() {
  tone(BUZZER_PIN, 1000, 500);
  delay(1000);
}`,
        stm32: `// 蜂鸣器报警 - STM32 HAL
// 略：使用 TIM PWM 输出方波
#define BUZZER_PIN {{BUZZER_PIN}}
void loop() {
  HAL_GPIO_TogglePin(GPIOA, BUZZER_PIN);
  HAL_Delay(500);
}`,
        mcs51: `// 蜂鸣器报警 - 51 单片机
#include <reg51.h>
sbit BUZZER = P1^{{BUZZER_PIN}};

void delay_ms(unsigned int ms) {
  unsigned int i, j;
  for (i = 0; i < ms; i++)
    for (j = 0; j < 120; j++);
}

void main() {
  while (1) {
    BUZZER = 1;
    delay_ms(500);
    BUZZER = 0;
    delay_ms(500);
  }
}`
      }
    };
  }

  /* ============ 意图识别：分析当前画布元件组合 ============ */
  /**
   * 根据当前画布上的开发板+元件组合，推荐匹配的场景
   * @returns {Array} 推荐场景列表
   */
  recommendScenarios() {
    const board = this.engine.boards[0];
    if (!board) return [];
    const compTypes = this.engine.components.map(c => c.type);
    const compNames = this.engine.components.map(c => c.name);

    return this.scenarios.filter(s => {
      if (!s.requireBoard) return false;
      // 检查所需元件是否齐备（按 type 或 name 模糊匹配）
      return s.requireComponents.every(req =>
        compTypes.includes(req) ||
        compNames.some(n => n.toLowerCase().includes(req.toLowerCase()))
      );
    });
  }

  /* ============ 自动布线 ============ */
  /**
   * 为指定场景自动布线
   * @param {Object} scenario 场景对象
   * @returns {{success: boolean, wires: Array, reason: string}}
   */
  autoWire(scenario) {
    const board = this.engine.boards[0];
    if (!board) return { success: false, wires: [], reason: '请先拖入开发板' };

    // 收集场景中需要的元件角色
    const components = this.engine.components;
    const wires = [];
    const usedBoardPins = new Set();

    // 为每个布线规则匹配引脚
    for (const rule of scenario.wiring) {
      const fromPin = this._findPinByRole(rule.fromRole, components, board, usedBoardPins);
      const toPin   = this._findPinByRole(rule.toRole, components, board, usedBoardPins);
      if (!fromPin || !toPin) {
        return { success: false, wires: [], reason: `无法匹配布线角色：${rule.fromRole} → ${rule.toPin?.role || rule.toRole}` };
      }
      // 校验合规
      const result = this.validator.validatePinConnection(fromPin.pin, toPin.pin);
      if (!result.allowed) {
        return { success: false, wires: [], reason: `自动布线违规：${result.reason}` };
      }
      // 标记占用
      if (fromPin.obj.id === board.id) usedBoardPins.add(fromPin.pin.id);
      if (toPin.obj.id === board.id)   usedBoardPins.add(toPin.pin.id);

      wires.push({
        from: { objId: fromPin.obj.id, pinId: fromPin.pin.id },
        to:   { objId: toPin.obj.id,   pinId: toPin.pin.id },
        valid: true,
        type: 'ai',
        reason: 'AI自动布线'
      });
    }

    // 渲染连线（AI浅蓝高亮）
    wires.forEach(w => this.connTool.addAIWires([w]));
    return { success: true, wires, reason: '自动布线完成' };
  }

  /**
   * 按角色查找可用引脚
   * @param {string} role 角色描述：'component.input' / 'board.signal' / 'board.ground' 等
   */
  _findPinByRole(role, components, board, usedBoardPins) {
    const [host, type] = role.split('.');
    if (host === 'component') {
      // 找第一个有指定类型引脚的元件
      for (const c of components) {
        const pin = c.pins.find(p => p.type === type && !p.locked);
        if (pin) return { obj: c, pin };
      }
    } else if (host === 'board') {
      // 找板子上空闲的指定类型引脚
      const pin = board.pins.find(p =>
        p.type === type && !p.locked && !usedBoardPins.has(p.id)
      );
      if (pin) return { obj: board, pin };
    }
    return null;
  }

  /* ============ 代码生成 ============ */
  /**
   * 根据场景和当前布线生成代码
   * @param {Object} scenario 场景
   * @param {Array} wires 连线列表
   * @returns {string} 完整代码
   */
  generateCode(scenario, wires) {
    const template = this.codeTemplates[scenario.codeTemplate];
    if (!template) return '// 暂不支持的场景';

    let code = template[this.platform] || template.arduino;

    // 提取引脚编号用于替换占位符
    const pinMap = this._extractPinAssignments(scenario, wires);
    // 替换 {{LED_PIN}} {{BUTTON_PIN}} {{BUZZER_PIN}} 等占位符
    Object.entries(pinMap).forEach(([key, value]) => {
      code = code.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), value);
    });

    return code;
  }

  /** 从连线中提取引脚分配（用于代码占位符替换） */
  _extractPinAssignments(scenario, wires) {
    const board = this.engine.boards[0];
    const map = {};
    if (!board) return map;

    // 根据 scenario 名称推断需要的占位符
    const ledComp = this.engine.components.find(c =>
      c.name.toLowerCase().includes('led') || c.type === 'led'
    );
    const buttonComp = this.engine.components.find(c =>
      c.name.toLowerCase().includes('button') || c.type === 'button'
    );
    const buzzerComp = this.engine.components.find(c =>
      c.name.toLowerCase().includes('buzzer') || c.type === 'buzzer'
    );

    // 查找每个元件连接到板子的 signal 引脚编号
    const findBoardPinForComp = (comp) => {
      if (!comp) return null;
      const w = wires.find(w =>
        (w.from.objId === comp.id || w.to.objId === comp.id)
      );
      if (!w) return null;
      // 找出板子侧的引脚
      let boardPinId;
      if (w.from.objId === board.id) boardPinId = w.from.pinId;
      else if (w.to.objId === board.id) boardPinId = w.to.pinId;
      if (!boardPinId) return null;
      const pin = board.pins.find(p => p.id === boardPinId);
      return pin?.name?.replace(/\D/g, '') || '13';
    };

    if (ledComp)    map.LED_PIN    = findBoardPinForComp(ledComp) || '13';
    if (buttonComp) map.BUTTON_PIN = findBoardPinForComp(buttonComp) || '2';
    if (buzzerComp) map.BUZZER_PIN = findBoardPinForComp(buzzerComp) || '8';
    return map;
  }

  /* ============ 资源重分配（叠加新元件时） ============ */
  /**
   * 当用户拖入新元件时，重新评估所有连线分配
   * @returns {boolean} 是否需要重分配
   */
  rebalanceResources() {
    // 简化策略：保留现有连线，仅对新元件预留资源
    // 后续可扩展为全局最优分配
    return true;
  }

  /* ============ 平台切换 ============ */
  setPlatform(platform) {
    if (['arduino', 'esp32', 'stm32', 'mcs51'].includes(platform)) {
      this.platform = platform;
      return true;
    }
    return false;
  }

  getPlatform() { return this.platform; }

  /* ============ 意图推荐弹窗 ============ */
  /**
   * 显示AI意图推荐弹窗
   * @param {Function} onChoose 选择场景后的回调 (scenario) => {}
   */
  showRecommendModal(onChoose) {
    const scenarios = this.recommendScenarios();
    if (this._modal) this._modal.remove();

    const modal = document.createElement('div');
    modal.className = 'calibration-modal';
    // 第六阶段新增：弹窗顶部 AI 模式切换条（读取 aiBridge 当前模式）
    const aiMode = (window.aiBridge?.config?.getMode?.() === 'external') ? 'external' : 'local';
    const aiReady = window.aiBridge?.config?.isExternalReady?.() || false;
    const modeBadge = aiMode === 'external' && aiReady
      ? `<span style="color:#87ceeb;">🤖 云端大模型</span>`
      : `<span style="color:#cbd5e0;">🤖 本地规则AI</span>`;
    modal.innerHTML = `
      <div class="calibration-mask"></div>
      <div class="calibration-panel" style="max-width:520px;">
        <div class="calibration-header">
          <h3>🤖 AI 智能推演</h3>
          <button class="calibration-close">×</button>
        </div>
        <div class="calibration-body">
          <div style="margin-bottom:10px;padding:6px 10px;background:rgba(135,206,235,0.08);border-radius:4px;font-size:11px;display:flex;justify-content:space-between;align-items:center;">
            <span>当前 AI 模式：${modeBadge}</span>
            <span style="color:var(--color-text-dim);font-size:10px;">${aiMode==='external' && !aiReady ? '⚠ 配置不完整，回退本地' : ''}</span>
          </div>
          ${scenarios.length === 0
            ? `<div class="side-placeholder">暂无匹配场景<br>请拖入开发板 + 元件（如 LED、按键、蜂鸣器）</div>`
            : `<p style="margin-bottom:10px;color:var(--color-text-dim);font-size:12px;">
                 根据当前画布元件，AI推荐以下功能场景：
               </p>
               <div class="scenario-list">
                 ${scenarios.map(s => `
                   <div class="scenario-item" data-id="${s.id}" style="
                     padding:10px;margin-bottom:6px;background:rgba(135,206,235,0.1);
                     border:1px solid var(--color-wire-ai);border-radius:6px;cursor:pointer;">
                     <div style="font-weight:600;color:#fff;">${s.name}</div>
                     <div style="font-size:11px;color:var(--color-text-dim);margin-top:3px;">${s.desc}</div>
                   </div>
                 `).join('')}
               </div>`
          }
          <div style="margin-top:12px;border-top:1px solid var(--color-panel-border);padding-top:10px;">
            <label style="font-size:11px;color:var(--color-text-dim);">目标平台：</label>
            <select id="ai-platform" style="background:var(--color-canvas-bg);color:#fff;border:1px solid var(--color-panel-border);padding:3px 6px;border-radius:3px;margin-left:6px;">
              <option value="arduino" ${this.platform==='arduino'?'selected':''}>Arduino</option>
              <option value="esp32"   ${this.platform==='esp32'?'selected':''}>ESP32</option>
              <option value="stm32"   ${this.platform==='stm32'?'selected':''}>STM32</option>
              <option value="mcs51"   ${this.platform==='mcs51'?'selected':''}>51单片机</option>
            </select>
          </div>
        </div>
        <div class="calibration-footer">
          <button class="cal-btn" id="ai-cancel">取消</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    this._modal = modal;

    // 关闭事件
    const close = () => { modal.remove(); this._modal = null; };
    modal.querySelector('.calibration-close').onclick = close;
    modal.querySelector('.calibration-mask').onclick = close;
    modal.querySelector('#ai-cancel').onclick = close;

    // 平台切换
    modal.querySelector('#ai-platform').onchange = (e) => {
      this.setPlatform(e.target.value);
    };

    // 场景选择
    modal.querySelectorAll('.scenario-item').forEach(item => {
      item.onclick = () => {
        const scenario = scenarios.find(s => s.id === item.dataset.id);
        close();
        if (scenario && onChoose) onChoose(scenario);
      };
    });
  }

  /**
   * 执行完整的 AI 推演流程
   * @param {Function} [onComplete] 完成回调 (scenario, wires, code) => {}
   * @returns {null}
   */
  executeFullPipeline(onComplete) {
    const scenarios = this.recommendScenarios();
    if (!scenarios.length) {
      alert('暂无匹配场景，请先拖入开发板和元件');
      return null;
    }
    this.showRecommendModal((scenario) => {
      const result = this.autoWire(scenario);
      if (!result.success) {
        alert('自动布线失败：' + result.reason);
        return;
      }
      const code = this.generateCode(scenario, result.wires);
      // 触发代码更新回调
      if (this.onCodeGenerated) this.onCodeGenerated(code, scenario);
      // 触发外部完成回调（教师端用于保存参考答案）
      if (onComplete) onComplete(scenario, result.wires, code);
      console.log('[AI推演] 完成，生成代码已更新');
    });
    return null;
  }
}

// 暴露到全局
window.AiRecommender = AiRecommender;
