class SimulationStatusManager {
  constructor() {
    // 仿真状态
    this.isSimulating = false;
    
    // 元件状态存储
    this.componentStates = new Map();
    
    // SVG命名空间
    this.svgNS = 'http://www.w3.org/2000/svg';
    
    // 元件状态定义模板
    this.STATUS_TEMPLATES = {
      // 输出元件 - 显示ON/OFF
      led: { type: 'boolean', label: 'LED', onText: 'ON', offText: 'OFF' },
      buzzer: { type: 'boolean', label: '蜂鸣器', onText: '响', offText: '静' },
      motor: { type: 'speed', label: '电机' },
      
      // 输入元件 - 可交互
      button: { type: 'interactive', label: '按钮', canClick: true },
      switch: { type: 'interactive', label: '开关', canClick: true }
    };
  }

  /**
   * 初始化元件状态显示
   * @param {Object} component - 元件对象
   */
  initComponentStatus(component) {
    const element = component._dom;
    if (!element) return;
    
    const template = this.STATUS_TEMPLATES[component.type];
    if (!template) return;
    
    // 移除已存在的状态显示
    this._removeStatusDisplay(element);
    
    // 创建状态显示容器
    const statusGroup = this._createStatusContainer(element, component, template);
    
    // 存储元件状态
    this.componentStates.set(component.id, {
      type: component.type,
      template: template,
      element: element,
      statusGroup: statusGroup,
      value: template.type === 'boolean' ? false : 0,
      pressed: false
    });
    
    // 如果是可交互元件，添加点击事件
    if (template.canClick) {
      this._addInteractiveEvents(component, element);
    }
  }

  /**
   * 创建状态显示容器
   * @private
   */
  _createStatusContainer(element, component, template) {
    const body = element.querySelector('.hw-comp-body');
    if (!body) return null;
    
    const width = parseFloat(body.getAttribute('width') || 80);
    const height = parseFloat(body.getAttribute('height') || 55);
    
    // 创建状态显示组
    const statusGroup = document.createElementNS(this.svgNS, 'g');
    statusGroup.setAttribute('class', 'sim-status-container');
    statusGroup.style.opacity = '0';
    
    // 创建运行指示器（右上角小圆点）
    const indicator = document.createElementNS(this.svgNS, 'g');
    indicator.setAttribute('class', 'sim-running-indicator');
    const indicatorCircle = document.createElementNS(this.svgNS, 'circle');
    indicatorCircle.setAttribute('cx', width - 5);
    indicatorCircle.setAttribute('cy', '5');
    indicatorCircle.setAttribute('r', '5');
    indicator.appendChild(indicatorCircle);
    statusGroup.appendChild(indicator);
    
    // 根据元件类型创建不同的状态显示
    switch (template.type) {
      case 'boolean':
        this._createBooleanStatus(statusGroup, width, height, template);
        break;
      case 'interactive':
        this._createInteractiveStatus(statusGroup, width, height, template, component.type);
        break;
      case 'speed':
        this._createSpeedStatus(statusGroup, width, height, template);
        break;
    }
    
    element.appendChild(statusGroup);
    return statusGroup;
  }

  /**
   * 创建布尔状态显示（LED、蜂鸣器等）
   * @private
   */
  _createBooleanStatus(group, width, height, template) {
    // 状态背景
    const bg = document.createElementNS(this.svgNS, 'rect');
    bg.setAttribute('x', '5');
    bg.setAttribute('y', height + 5);
    bg.setAttribute('width', width - 10);
    bg.setAttribute('height', '24');
    bg.setAttribute('rx', '4');
    bg.setAttribute('class', 'sim-value-bg');
    group.appendChild(bg);
    
    // 状态文本
    const text = document.createElementNS(this.svgNS, 'text');
    text.setAttribute('x', width / 2);
    text.setAttribute('y', height + 22);
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-size', '13');
    text.setAttribute('class', 'sim-status-text');
    text.setAttribute('data-status-text', 'true');
    text.textContent = template.offText;
    group.appendChild(text);
  }

  /**
   * 创建交互状态显示（按钮/开关）
   * @private
   */
  _createInteractiveStatus(group, width, height, template, compType) {
    const isSwitch = compType === 'switch';
    
    // 交互区域背景
    const interactiveBg = document.createElementNS(this.svgNS, 'rect');
    interactiveBg.setAttribute('x', '0');
    interactiveBg.setAttribute('y', '0');
    interactiveBg.setAttribute('width', width);
    interactiveBg.setAttribute('height', height);
    interactiveBg.setAttribute('fill', 'transparent');
    interactiveBg.setAttribute('class', 'btn-interactive-area');
    interactiveBg.setAttribute('data-interactive', 'true');
    group.appendChild(interactiveBg);
    
    // 状态文本
    const text = document.createElementNS(this.svgNS, 'text');
    text.setAttribute('x', width / 2);
    text.setAttribute('y', height + 18);
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-size', '11');
    text.setAttribute('class', 'sim-status-text sim-status-off');
    text.setAttribute('data-status-text', 'true');
    text.textContent = isSwitch ? '关' : '未按下';
    group.appendChild(text);
    
    // 可点击的按钮区域
    const btnRect = document.createElementNS(this.svgNS, 'rect');
    btnRect.setAttribute('x', width / 2 - 25);
    btnRect.setAttribute('y', height + 24);
    btnRect.setAttribute('width', '50');
    btnRect.setAttribute('height', '22');
    btnRect.setAttribute('rx', '4');
    btnRect.setAttribute('fill', '#4a90d9');
    btnRect.setAttribute('stroke', '#357abd');
    btnRect.setAttribute('stroke-width', '1');
    btnRect.setAttribute('cursor', 'pointer');
    btnRect.setAttribute('class', 'btn-sim-button');
    btnRect.setAttribute('data-btn-sim', 'true');
    group.appendChild(btnRect);
    
    const btnText = document.createElementNS(this.svgNS, 'text');
    btnText.setAttribute('x', width / 2);
    btnText.setAttribute('y', height + 39);
    btnText.setAttribute('text-anchor', 'middle');
    btnText.setAttribute('font-size', '11');
    btnText.setAttribute('fill', 'white');
    btnText.setAttribute('pointer-events', 'none');
    btnText.setAttribute('class', 'btn-sim-text');
    btnText.setAttribute('data-btn-sim-text', 'true');
    btnText.textContent = isSwitch ? '切换' : '点击';
    group.appendChild(btnText);
  }

  /**
   * 创建速度状态显示（电机）
   * @private
   */
  _createSpeedStatus(group, width, height, template) {
    // 状态背景
    const bg = document.createElementNS(this.svgNS, 'rect');
    bg.setAttribute('x', '5');
    bg.setAttribute('y', height + 5);
    bg.setAttribute('width', width - 10);
    bg.setAttribute('height', '24');
    bg.setAttribute('rx', '4');
    bg.setAttribute('class', 'sim-value-bg');
    group.appendChild(bg);
    
    // 速度文本
    const text = document.createElementNS(this.svgNS, 'text');
    text.setAttribute('x', width / 2);
    text.setAttribute('y', height + 22);
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-size', '13');
    text.setAttribute('class', 'sim-status-text sim-status-value');
    text.setAttribute('data-status-value', 'true');
    text.textContent = '停止';
    group.appendChild(text);
  }

  /**
   * 添加按钮交互事件
   * @private
   */
  _addInteractiveEvents(component, element) {
    const interactiveArea = element.querySelector('.btn-interactive-area');
    const simBtn = element.querySelector('[data-btn-sim]');
    if (!interactiveArea && !simBtn) return;

    const isSwitch = component.type === 'switch';

    // 更新视觉状态的辅助方法
    const updateVisual = (pressed) => {
      element.classList.toggle('btn-pressed', pressed);
      const statusText = element.querySelector('[data-status-text]');
      if (statusText) {
        if (isSwitch) {
          statusText.textContent = pressed ? '开' : '关';
        } else {
          statusText.textContent = pressed ? '按下' : '未按下';
        }
        statusText.setAttribute('class', pressed ?
          'sim-status-text sim-status-on' : 'sim-status-text sim-status-off');
      }
      if (simBtn) {
        simBtn.setAttribute('fill', pressed ? '#e74c3c' : '#4a90d9');
        simBtn.setAttribute('stroke', pressed ? '#c0392b' : '#357abd');
      }
      const simBtnText = element.querySelector('[data-btn-sim-text]');
      if (simBtnText) simBtnText.textContent = pressed ? '按下' : (isSwitch ? '切换' : '点击');
    };

    if (isSwitch) {
      // 开关模式：点击切换状态（开↔关）
      const toggleState = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.isSimulating) return;

        const state = this.componentStates.get(component.id);
        if (!state) return;

        state.pressed = !state.pressed;
        updateVisual(state.pressed);

        if (this.onButtonPress) {
          this.onButtonPress(component.id, state.pressed);
        }
      };

      if (interactiveArea) {
        interactiveArea.addEventListener('mousedown', toggleState);
        interactiveArea.addEventListener('touchstart', toggleState);
      }
      if (simBtn) {
        simBtn.addEventListener('mousedown', toggleState);
        simBtn.addEventListener('touchstart', toggleState);
      }
    } else {
      // 按钮模式：按住按下，松开自动回弹
      let reboundTimer = null;

      const handlePress = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.isSimulating) return;

        const state = this.componentStates.get(component.id);
        if (!state) return;

        // 清除之前的回弹定时器
        if (reboundTimer) { clearTimeout(reboundTimer); reboundTimer = null; }

        state.pressed = true;
        updateVisual(true);

        if (this.onButtonPress) {
          this.onButtonPress(component.id, true);
        }
      };

      const handleRelease = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.isSimulating) return;

        const state = this.componentStates.get(component.id);
        if (!state) return;

        // 200ms后自动回弹
        if (reboundTimer) clearTimeout(reboundTimer);
        reboundTimer = setTimeout(() => {
          state.pressed = false;
          updateVisual(false);
          if (this.onButtonPress) {
            this.onButtonPress(component.id, false);
          }
          reboundTimer = null;
        }, 200);
      };

      if (interactiveArea) {
        interactiveArea.addEventListener('mousedown', handlePress);
        interactiveArea.addEventListener('mouseup', handleRelease);
        interactiveArea.addEventListener('mouseleave', handleRelease);
        interactiveArea.addEventListener('touchstart', handlePress);
        interactiveArea.addEventListener('touchend', handleRelease);
      }
      if (simBtn) {
        simBtn.addEventListener('mousedown', handlePress);
        simBtn.addEventListener('mouseup', handleRelease);
        simBtn.addEventListener('mouseleave', handleRelease);
        simBtn.addEventListener('touchstart', handlePress);
        simBtn.addEventListener('touchend', handleRelease);
      }
    }
  }

  /**
   * 移除状态显示
   * @private
   */
  _removeStatusDisplay(element) {
    const existing = element.querySelector('.sim-status-container');
    if (existing) existing.remove();
  }

  /**
   * 开始仿真 - 显示所有状态
   */
  startSimulation() {
    this.isSimulating = true;
    
    // 显示所有元件的状态
    this.componentStates.forEach((state, id) => {
      const element = state.element;
      element.classList.add('sim-active');
      
      const statusGroup = state.statusGroup;
      if (statusGroup) {
        statusGroup.style.opacity = '1';
      }
    });
    
    console.log('[仿真状态] 仿真已开始，显示所有状态');
  }

  /**
   * 停止仿真 - 隐藏所有状态
   */
  stopSimulation() {
    this.isSimulating = false;
    
    // 隐藏所有元件的状态
    this.componentStates.forEach((state, id) => {
      const element = state.element;
      element.classList.remove('sim-active', 'sim-led-on', 'sim-buzzer-active', 'sim-motor-running', 'btn-pressed');
      
      const statusGroup = state.statusGroup;
      if (statusGroup) {
        statusGroup.style.opacity = '0';
      }
    });
    
    console.log('[仿真状态] 仿真已停止，隐藏所有状态');
  }

  /**
   * 更新元件状态
   * @param {string} componentId - 元件ID
   * @param {*} value - 状态值
   */
  updateComponentStatus(componentId, value) {
    const state = this.componentStates.get(componentId);
    if (!state || !this.isSimulating) return;
    
    const element = state.element;
    const template = state.template;
    
    state.value = value;
    
    switch (template.type) {
      case 'boolean':
        this._updateBooleanStatus(element, value, template);
        break;
      case 'speed':
        this._updateSpeedStatus(element, value);
        break;
    }
  }

  /**
   * 更新布尔状态
   * @private
   */
  _updateBooleanStatus(element, value, template) {
    const statusText = element.querySelector('[data-status-text]');
    if (!statusText) return;
    
    if (value) {
      statusText.textContent = template.onText;
      statusText.setAttribute('class', 'sim-status-text sim-status-on');
      element.classList.add('sim-led-on');
    } else {
      statusText.textContent = template.offText;
      statusText.setAttribute('class', 'sim-status-text sim-status-off');
      element.classList.remove('sim-led-on');
    }
  }

  /**
   * 更新速度状态
   * @private
   */
  _updateSpeedStatus(element, value) {
    const valueText = element.querySelector('[data-status-value]');
    if (!valueText) return;
    
    if (typeof value === 'object') {
      if (value.speed === 0) {
        valueText.textContent = '停止';
        valueText.setAttribute('class', 'sim-status-text sim-status-off');
      } else {
        valueText.textContent = `${value.speed}% ${value.direction === 'forward' ? '正转' : '反转'}`;
        valueText.setAttribute('class', 'sim-status-text sim-status-value');
      }
    }
  }

  /**
   * 移除元件状态
   * @param {string} componentId - 元件ID
   */
  removeComponent(componentId) {
    const state = this.componentStates.get(componentId);
    if (!state) return;
    
    this._removeStatusDisplay(state.element);
    this.componentStates.delete(componentId);
  }

  /**
   * 清除所有状态
   */
  clearAll() {
    this.componentStates.forEach((state, id) => {
      this._removeStatusDisplay(state.element);
    });
    this.componentStates.clear();
    this.isSimulating = false;
  }

  /**
   * 获取按钮状态
   * @param {string} componentId - 元件ID
   * @returns {boolean}
   */
  getButtonState(componentId) {
    const state = this.componentStates.get(componentId);
    return state ? state.pressed : false;
  }
}

/* ============================================================
 * 仿真引擎模块 - AVR仿真器 + 元件行为模型
 * ============================================================
 * 设计目标：
 *   - 完全离线运行，无需外部依赖
 *   - 基于Arduino代码解析实现简化仿真
 *   - 支持常见元件的行为模拟
 *   - 实时可视化更新
 * ============================================================ */

/* ============================================================
 * AVR86Simulator - 简化的AVR仿真器
 * ============================================================
 * 实现基本的AVR指令执行和引脚状态管理
 * 支持Arduino Uno/Nano (ATmega328P)
 * ============================================================ */
class AVR86Simulator {
  constructor() {
    // AVR寄存器
    this.registers = new Uint8Array(32);  // R0-R31
    this.pc = 0;                          // 程序计数器
    this.sp = 0x08FF;                     // 栈指针 (RAMEND for ATmega328P)
    this.sreg = 0;                        // 状态寄存器
    
    // 内存空间
    this.flash = new Uint8Array(32768);   // 32KB Flash
    this.sram = new Uint8Array(2048);     // 2KB SRAM
    this.eeprom = new Uint8Array(1024);   // 1KB EEPROM
    
    // I/O寄存器 (端口B/C/D)
    this.ddrb = 0; this.portb = 0; this.pinb = 0;
    this.ddrc = 0; this.portc = 0; this.pinc = 0;
    this.ddrd = 0; this.portd = 0; this.pind = 0;
    
    // 定时器
    this.tcnt0 = 0; this.tccr0a = 0; this.tccr0b = 0;
    this.tcnt1 = 0; this.tccr1a = 0; this.tccr1b = 0; this.ocr1a = 0;
    
    // ADC (模拟输入)
    this.adcValues = new Uint16Array(8);  // ADC0-ADC7
    this.admux = 0; this.adcsra = 0;
    
    // 串口
    this.udr0 = 0; this.ucsra = 0; this.ucsrb = 0; this.ucsrc = 0;
    this.serialBuffer = '';
    
    // 仿真状态
    this.isRunning = false;
    this.isPaused = false;
    this.cycles = 0;
    this.clockSpeed = 16000000;  // 16MHz
    this.instructionCount = 0;
    
    // 引脚映射 (Arduino引脚号 -> AVR端口)
    this.pinMapping = this._createArduinoPinMapping();
    
    // 外部引脚状态 (连接到元件)
    this.externalPinStates = new Map();
    
    // 回调函数
    this.onPinChange = null;
    this.onSerialWrite = null;
    this.onCycleComplete = null;
  }

  // 创建Arduino引脚到AVR端口的映射
  _createArduinoPinMapping() {
    return {
      'D0':  { port: 'D', bit: 0, adc: -1 },
      'D1':  { port: 'D', bit: 1, adc: -1 },
      'D2':  { port: 'D', bit: 2, adc: -1 },
      'D3':  { port: 'D', bit: 3, adc: -1 },
      'D4':  { port: 'D', bit: 4, adc: -1 },
      'D5':  { port: 'D', bit: 5, adc: -1 },
      'D6':  { port: 'D', bit: 6, adc: -1 },
      'D7':  { port: 'D', bit: 7, adc: -1 },
      'D8':  { port: 'B', bit: 0, adc: -1 },
      'D9':  { port: 'B', bit: 1, adc: -1 },
      'D10': { port: 'B', bit: 2, adc: -1 },
      'D11': { port: 'B', bit: 3, adc: -1 },
      'D12': { port: 'B', bit: 4, adc: -1 },
      'D13': { port: 'B', bit: 5, adc: -1 },
      'A0':  { port: 'C', bit: 0, adc: 0 },
      'A1':  { port: 'C', bit: 1, adc: 1 },
      'A2':  { port: 'C', bit: 2, adc: 2 },
      'A3':  { port: 'C', bit: 3, adc: 3 },
      'A4':  { port: 'C', bit: 4, adc: 4 },
      'A5':  { port: 'C', bit: 5, adc: 5 }
    };
  }

  // 加载编译后的程序
  loadProgram(hexData) {
    // 解析Intel HEX格式
    const program = this._parseIntelHex(hexData);
    this.flash.set(program);
    this.pc = 0;
    this.cycles = 0;
    this.instructionCount = 0;
  }

  // 解析Intel HEX格式
  _parseIntelHex(hexString) {
    const lines = hexString.split('\n');
    const program = new Uint8Array(32768);
    let baseAddress = 0;
    
    for (const line of lines) {
      if (!line.startsWith(':')) continue;
      
      const byteCount = parseInt(line.substr(1, 2), 16);
      const address = parseInt(line.substr(3, 4), 16);
      const recordType = parseInt(line.substr(7, 2), 16);
      
      if (recordType === 0x00) {  // Data record
        for (let i = 0; i < byteCount; i++) {
          const data = parseInt(line.substr(9 + i * 2, 2), 16);
          const addr = baseAddress + address + i;
          if (addr < 32768) {
            program[addr] = data;
          }
        }
      } else if (recordType === 0x02) {  // Extended segment address
        baseAddress = parseInt(line.substr(9, 4), 16) << 4;
      } else if (recordType === 0x01) {  // End of file
        break;
      }
    }
    
    return program;
  }

  // 执行一个指令周期
  step() {
    if (this.pc >= 32768) return false;
    
    // 读取指令
    const opcode = this.flash[this.pc] | (this.flash[this.pc + 1] << 8);
    let pcIncrement = 2;
    
    // 解码并执行指令
    const instruction = this._decodeInstruction(opcode);
    if (instruction) {
      pcIncrement = this._executeInstruction(instruction, opcode) || 2;
    }
    
    this.pc += pcIncrement;
    this.cycles++;
    this.instructionCount++;
    
    // 更新定时器
    this._updateTimers();
    
    // 触发回调
    if (this.onCycleComplete) {
      this.onCycleComplete(this.cycles);
    }
    
    return true;
  }

  // 解码AVR指令
  _decodeInstruction(opcode) {
    // 简化的指令解码，支持常用Arduino指令
    const op = opcode & 0xFFFF;
    
    // NOP
    if (op === 0x0000) return 'NOP';
    
    // ADD Rd, Rr
    if ((op & 0xFC00) === 0x0C00) return 'ADD';
    
    // SUB Rd, Rr
    if ((op & 0xFC00) === 0x1800) return 'SUB';
    
    // AND Rd, Rr
    if ((op & 0xFC00) === 0x2000) return 'AND';
    
    // OR Rd, Rr
    if ((op & 0xFC00) === 0x2800) return 'OR';
    
    // EOR Rd, Rr
    if ((op & 0xFC00) === 0x2400) return 'EOR';
    
    // LDI Rd, K
    if ((op & 0xF000) === 0xE000) return 'LDI';
    
    // LDS Rd, k
    if ((op & 0xFE0F) === 0x9000) return 'LDS';
    
    // STS k, Rr
    if ((op & 0xFE0F) === 0x9200) return 'STS';
    
    // IN Rd, A
    if ((op & 0xF800) === 0xB000) return 'IN';
    
    // OUT A, Rr
    if ((op & 0xF800) === 0xB800) return 'OUT';
    
    // RJMP k
    if ((op & 0xF000) === 0xC000) return 'RJMP';
    
    // RCALL k
    if ((op & 0xF000) === 0xD000) return 'RCALL';
    
    // RET
    if (op === 0x9508) return 'RET';
    
    // SBI A, b
    if ((op & 0xFF00) === 0x9A00) return 'SBI';
    
    // CBI A, b
    if ((op & 0xFF00) === 0x9800) return 'CBI';
    
    // SBIS A, b
    if ((op & 0xFF00) === 0x9B00) return 'SBIS';
    
    // SBIC A, b
    if ((op & 0xFF00) === 0x9900) return 'SBIC';
    
    // BRBS s, k (BREQ, BRCS, etc.)
    if ((op & 0xFC00) === 0xF000) return 'BRBS';
    
    // BRBC s, k (BRNE, BRCC, etc.)
    if ((op & 0xFC00) === 0xF400) return 'BRBC';
    
    // CALL k
    if ((op & 0xFE0E) === 0x940E) return 'CALL';
    
    // PUSH Rr
    if ((op & 0xFE0F) === 0x920F) return 'PUSH';
    
    // POP Rd
    if ((op & 0xFE0F) === 0x900F) return 'POP';
    
    // MOV Rd, Rr
    if ((op & 0xFC00) === 0x2C00) return 'MOV';
    
    // CPI Rd, K
    if ((op & 0xF000) === 0x3000) return 'CPI';
    
    // CP Rd, Rr
    if ((op & 0xFC00) === 0x1400) return 'CP';
    
    // DEC Rd
    if ((op & 0xFE0F) === 0x940A) return 'DEC';
    
    // INC Rd
    if ((op & 0xFE0F) === 0x9403) return 'INC';
    
    return null;
  }

  // 执行指令
  _executeInstruction(instruction, opcode) {
    const Rd = (opcode >> 4) & 0x1F;
    const Rr = (opcode & 0x0F) | ((opcode >> 5) & 0x10);
    const K = ((opcode >> 4) & 0xF0) | (opcode & 0x0F);
    // SBI/CBI指令: 1001 101x AAAA Abbb，A在bits 7:3，共5位
    const A_sbi = ((opcode >> 3) & 0x1F);  // 提取5位地址
    const b = opcode & 0x07;
    const s = opcode & 0x07;
    const k = opcode & 0x0FFF;
    
    switch (instruction) {
      case 'NOP':
        return 2;
        
      case 'ADD':
        this.registers[Rd] = (this.registers[Rd] + this.registers[Rr]) & 0xFF;
        this._updateFlags(this.registers[Rd]);
        return 1;
        
      case 'SUB':
        this.registers[Rd] = (this.registers[Rd] - this.registers[Rr]) & 0xFF;
        this._updateFlags(this.registers[Rd]);
        return 1;
        
      case 'AND':
        this.registers[Rd] &= this.registers[Rr];
        this._updateFlags(this.registers[Rd]);
        return 1;
        
      case 'OR':
        this.registers[Rd] |= this.registers[Rr];
        this._updateFlags(this.registers[Rd]);
        return 1;
        
      case 'EOR':
        this.registers[Rd] ^= this.registers[Rr];
        this._updateFlags(this.registers[Rd]);
        return 1;
        
      case 'LDI':
        this.registers[Rd] = K;
        return 1;
        
      case 'IN':
        this.registers[Rd] = this._readIO(A);
        return 1;
        
      case 'OUT':
        this._writeIO(A, this.registers[Rr]);
        return 1;
        
      case 'RJMP':
        this.pc = this.pc + ((k << 4) >> 3);
        return 0;
        
      case 'RCALL':
      case 'CALL':
        this.sram[this.sp] = (this.pc + 2) & 0xFF;
        this.sram[this.sp - 1] = ((this.pc + 2) >> 8) & 0xFF;
        this.sp -= 2;
        this.pc = k;
        return 0;
        
      case 'RET':
        this.sp += 2;
        this.pc = this.sram[this.sp] | (this.sram[this.sp - 1] << 8);
        return 0;
        
      case 'SBI':
        const sbiOldVal = this._readIO(A_sbi);
        const sbiNewVal = sbiOldVal | (1 << b);
        this._writeIO(A_sbi, sbiNewVal);
        // console.log(`[指令执行] SBI A=${A_sbi}(0x${(A_sbi+0x20).toString(16)}), b=${b} : 0x${sbiOldVal.toString(16).padStart(2,'0')} -> 0x${sbiNewVal.toString(16).padStart(2,'0')}`);
        return 2;
        
      case 'CBI':
        const cbiOldVal = this._readIO(A_sbi);
        const cbiNewVal = cbiOldVal & ~(1 << b);
        this._writeIO(A_sbi, cbiNewVal);
        // console.log(`[指令执行] CBI A=${A_sbi}(0x${(A_sbi+0x20).toString(16)}), b=${b} : 0x${cbiOldVal.toString(16).padStart(2,'0')} -> 0x${cbiNewVal.toString(16).padStart(2,'0')}`);
        return 2;
        
      case 'PUSH':
        this.sram[this.sp] = this.registers[Rd];
        this.sp--;
        return 2;
        
      case 'POP':
        this.sp++;
        this.registers[Rd] = this.sram[this.sp];
        return 2;
        
      case 'MOV':
        this.registers[Rd] = this.registers[Rr];
        return 1;
        
      case 'CPI':
        const cpResult = this.registers[Rd] - K;
        this._updateFlags(cpResult & 0xFF);
        if (cpResult < 0) this.sreg |= 0x01; // Carry
        return 1;
        
      case 'CP':
        const cpRResult = this.registers[Rd] - this.registers[Rr];
        this._updateFlags(cpRResult & 0xFF);
        if (cpRResult < 0) this.sreg |= 0x01;
        return 1;
        
      case 'DEC':
        this.registers[Rd] = (this.registers[Rd] - 1) & 0xFF;
        this._updateFlags(this.registers[Rd]);
        return 1;
        
      case 'INC':
        this.registers[Rd] = (this.registers[Rd] + 1) & 0xFF;
        this._updateFlags(this.registers[Rd]);
        return 1;
        
      case 'BRBS':
        if (this.sreg & (1 << s)) {
          this.pc += ((opcode >> 3) & 0x7F) - 64;
          return 2;
        }
        return 1;
        
      case 'BRBC':
        if (!(this.sreg & (1 << s))) {
          this.pc += ((opcode >> 3) & 0x7F) - 64;
          return 2;
        }
        return 1;
        
      default:
        return 2;
    }
  }

  // 读取I/O寄存器
  _readIO(address) {
    // 将I/O地址映射到内存地址
    const memAddr = address + 0x20;
    
    switch (memAddr) {
      case 0x23: return this.pinb;
      case 0x24: return this.ddrb;
      case 0x25: return this.portb;
      case 0x26: return this.pinc;
      case 0x27: return this.ddrc;
      case 0x28: return this.portc;
      case 0x29: return this.pind;
      case 0x2A: return this.ddrd;
      case 0x2B: return this.portd;
      case 0x35: return this.tccr0a;
      case 0x36: return this.tccr0b;
      case 0x37: return this.tcnt0;
      case 0x80: return this.admux;
      case 0x7A: return this.adcsra;
      default: return this.sram[memAddr] || 0;
    }
  }

  // 写入I/O寄存器
  _writeIO(address, value) {
    const memAddr = address + 0x20;
    
    switch (memAddr) {
      case 0x24:
        this.ddrb = value;
        this._updatePortState('B');
        break;
      case 0x25:
        this.portb = value;
        this._updatePortState('B');
        break;
      case 0x27:
        this.ddrc = value;
        this._updatePortState('C');
        break;
      case 0x28:
        this.portc = value;
        this._updatePortState('C');
        break;
      case 0x2A:
        this.ddrd = value;
        this._updatePortState('D');
        break;
      case 0x2B:
        this.portd = value;
        this._updatePortState('D');
        break;
      case 0x35:
        this.tccr0a = value;
        break;
      case 0x36:
        this.tccr0b = value;
        break;
      case 0x37:
        this.tcnt0 = value;
        break;
      case 0x80:
        this.admux = value;
        break;
      case 0x7A:
        this.adcsra = value;
        break;
      default:
        this.sram[memAddr] = value;
    }
  }

  // 更新端口状态并触发引脚变化回调
  _updatePortState(port) {
    let ddr, portVal;
    
    switch (port) {
      case 'B':
        ddr = this.ddrb;
        portVal = this.portb;
        break;
      case 'C':
        ddr = this.ddrc;
        portVal = this.portc;
        break;
      case 'D':
        ddr = this.ddrd;
        portVal = this.portd;
        break;
    }
    
    // 调试日志
    if (this._portDebugCount === undefined) this._portDebugCount = 0;
    if (this._portDebugCount < 10) {
      // console.log(`[端口更新] 端口${port}: DDR=0x${ddr.toString(16).padStart(2,'0')}, PORT=0x${portVal.toString(16).padStart(2,'0')}`);
      this._portDebugCount++;
    }
    
    // 检查每个引脚的变化
    for (let bit = 0; bit < 8; bit++) {
      const isOutput = (ddr >> bit) & 1;
      const pinState = (portVal >> bit) & 1;
      
      if (isOutput) {
        const pinName = this._getPinName(port, bit);
        if (pinName) {
          const oldState = this.externalPinStates.get(pinName);
          const newState = pinState ? 5 : 0;  // HIGH=5V, LOW=0V
          
          // 调试日志
          if (this._portDebugCount <= 10) {
            // console.log(`[引脚更新] ${pinName}: ${oldState}V -> ${newState}V (isOutput=${isOutput}, pinState=${pinState})`);
          }
          
          if (oldState !== newState) {
            this.externalPinStates.set(pinName, newState);
            
            // 验证更新
            if (this._portDebugCount <= 10) {
              // console.log(`[引脚更新] externalPinStates after set:`, Object.fromEntries(this.externalPinStates));
            }
            
            if (this.onPinChange) {
              this.onPinChange(pinName, newState);
            }
          }
        }
      }
    }
  }

  // 获取引脚名称
  _getPinName(port, bit) {
    for (const [name, mapping] of Object.entries(this.pinMapping)) {
      if (mapping.port === port && mapping.bit === bit) {
        return name;
      }
    }
    return null;
  }

  // 更新状态标志
  _updateFlags(result) {
    this.sreg &= 0xC0;  // 清除除I和T外的标志
    
    if (result === 0) this.sreg |= 0x02;      // Zero flag
    if (result & 0x80) this.sreg |= 0x04;     // Negative flag
    if ((result & 0x08) ^ ((result >> 3) & 0x08)) {
      this.sreg |= 0x10;                      // Half carry
    }
  }

  // 更新定时器
  _updateTimers() {
    // Timer0 (用于delay(), millis())
    if (this.tccr0b & 0x07) {  // 定时器已启用
      this.tcnt0++;
      if (this.tcnt0 >= 256) {
        this.tcnt0 = 0;
        // 设置溢出标志
        this.sram[0x35] |= 0x02;  // TOV0
      }
    }
    
    // Timer1 (用于Servo库)
    if (this.tccr1b & 0x07) {
      this.tcnt1++;
      if (this.tcnt1 >= 65536) {
        this.tcnt1 = 0;
      }
    }
  }

  // 获取Arduino引脚状态
  getPinState(pinName) {
    // 特殊引脚处理
    if (pinName === 'GND' || pinName === 'GND1' || pinName === 'GND2') {
      return 0;  // GND始终为0V
    }
    if (pinName === 'VCC' || pinName === '5V' || pinName === '3.3V') {
      return 5;  // VCC始终为5V
    }
    return this.externalPinStates.get(pinName) || 0;
  }

  // 设置外部引脚状态 (用于按钮等输入)
  setExternalPinState(pinName, voltage) {
    const mapping = this.pinMapping[pinName];
    if (!mapping) return;
    
    // 更新输入寄存器
    let pinReg;
    switch (mapping.port) {
      case 'B': pinReg = 'pinb'; break;
      case 'C': pinReg = 'pinc'; break;
      case 'D': pinReg = 'pind'; break;
    }
    
    if (voltage > 2.5) {  // HIGH
      this[pinReg] |= (1 << mapping.bit);
    } else {
      this[pinReg] &= ~(1 << mapping.bit);
    }
    
    // 同步到外部引脚状态（供 getPinState / digitalRead 使用）
    this.externalPinStates.set(pinName, voltage);
    console.log(`[外部引脚] ${pinName} = ${voltage}V (${voltage > 2.5 ? 'HIGH' : 'LOW'})`);
  }

  // digitalWrite - 更新输出寄存器 (PORTx)
  digitalWritePin(pinName, voltage) {
    const mapping = this.pinMapping[pinName];
    if (!mapping) return;
    
    // 更新输出寄存器 (PORTx)
    let portReg;
    switch (mapping.port) {
      case 'B': portReg = 'portb'; break;
      case 'C': portReg = 'portc'; break;
      case 'D': portReg = 'portd'; break;
    }
    
    if (voltage > 2.5) {  // HIGH
      this[portReg] |= (1 << mapping.bit);
    } else {  // LOW
      this[portReg] &= ~(1 << mapping.bit);
    }
    
    // 同时更新DDR寄存器设置为输出模式
    let ddrReg;
    switch (mapping.port) {
      case 'B': ddrReg = 'ddrb'; break;
      case 'C': ddrReg = 'ddrc'; break;
      case 'D': ddrReg = 'ddrd'; break;
    }
    this[ddrReg] |= (1 << mapping.bit);  // 设置为输出
    
    // 更新外部引脚状态
    this.externalPinStates.set(pinName, voltage);
    
    // 触发回调
    if (this.onPinChange) {
      this.onPinChange(pinName, voltage);
    }
    
    // 更新端口状态
    this._updatePortState(mapping.port, this[portReg], this[ddrReg]);
    
    // console.log(`[digitalWrite] ${pinName} = ${voltage}V, ${portReg}=0x${this[portReg].toString(16)}, ${ddrReg}=0x${this[ddrReg].toString(16)}`);
  }

  // 重置仿真器
  reset() {
    this.registers.fill(0);
    this.pc = 0;
    this.sp = 0x08FF;
    this.sreg = 0;
    this.sram.fill(0);
    this.cycles = 0;
    this.instructionCount = 0;
    this.externalPinStates.clear();
    this.serialBuffer = '';
    
    // 重置I/O寄存器
    this.ddrb = 0; this.portb = 0; this.pinb = 0;
    this.ddrc = 0; this.portc = 0; this.pinc = 0;
    this.ddrd = 0; this.portd = 0; this.pind = 0;
  }
}

/* ============================================================
 * ComponentBehaviorModels - 元件行为模型
 * ============================================================
 * 定义各种硬件元件的仿真行为
 * ============================================================ */
class ComponentBehaviorModels {
  constructor() {
    // 元件行为定义
    this.models = {
      led: {
        pins: ['anode', 'cathode'],
        evaluate(pins) {
          // LED: 阳极HIGH + 阴极LOW = 亮
          return pins.anode === 5 && pins.cathode === 0;
        },
        updateVisual(element, isOn) {
          if (!element) return;
          const body = element.querySelector('.hw-comp-body');
          if (body) {
            body.style.fill = isOn ? 'rgba(255, 50, 50, 0.6)' : '';
            body.style.stroke = isOn ? '#ff3333' : '';
          }
          element.classList.toggle('sim-led-on', isOn);
        }
      },
      
      buzzer: {
        pins: ['vcc', 'sig', 'gnd'],
        evaluate(pins) {
          return pins.vcc === 5 && pins.sig === 5 && pins.gnd === 0;
        },
        updateVisual(element, isActive) {
          if (!element) return;
          element.classList.toggle('sim-buzzer-active', isActive);
          const body = element.querySelector('.hw-comp-body');
          if (body) {
            body.style.fill = isActive ? 'rgba(245, 158, 11, 0.4)' : '';
          }
        }
      },
      
      button: {
        pins: ['vcc', 'signal', 'gnd'],
        evaluate(pins) {
          // 按钮: 按下时signal为HIGH(5V)
          return pins.signal === 5;
        },
        updateVisual(element, isPressed) {
          if (!element) return;
          const body = element.querySelector('.hw-comp-body');
          if (body) {
            body.style.fill = isPressed ? 'rgba(59, 130, 246, 0.4)' : '';
          }
        }
      },
      
      switch: {
        pins: ['vcc', 'signal', 'gnd'],
        evaluate(pins) {
          // 开关: 开启时signal为HIGH(5V)
          return pins.signal === 5;
        },
        updateVisual(element, isOn) {
          if (!element) return;
          const body = element.querySelector('.hw-comp-body');
          if (body) {
            body.style.fill = isOn ? 'rgba(16, 185, 129, 0.4)' : '';
          }
        }
      },
      
      motor: {
        pins: ['in1', 'in2'],
        evaluate(pins) {
          // 直流电机: in1/in2控制方向和速度
          if (pins.in1 === 5 && pins.in2 === 0) return { speed: 100, direction: 'forward' };
          if (pins.in1 === 0 && pins.in2 === 5) return { speed: 100, direction: 'reverse' };
          if (pins.in1 === 5 && pins.in2 === 5) return { speed: 0, direction: 'brake' };
          return { speed: 0, direction: 'stop' };
        },
        updateVisual(element, state) {
          if (!element) return;
          element.setAttribute('data-motor-speed', state.speed);
          element.setAttribute('data-motor-dir', state.direction);
          if (state.speed > 0) {
            element.classList.add('sim-motor-running');
          } else {
            element.classList.remove('sim-motor-running');
          }
        }
      }
    };
  }

  // 获取元件行为模型
  getModel(componentType) {
    return this.models[componentType] || null;
  }

  // 评估元件状态
  evaluateComponent(componentType, pinStates) {
    const model = this.models[componentType];
    if (!model) return null;
    return model.evaluate(pinStates);
  }

  // 更新元件视觉
  updateComponentVisual(componentType, element, state) {
    const model = this.models[componentType];
    if (!model || !model.updateVisual) return;
    model.updateVisual(element, state);
  }
}

/* ============================================================
 * SimulationController - 仿真控制器
 * ============================================================
 * 整合仿真器和可视化系统
 * 参考Wokwi/Arduino仿真器优化技术：
 * - 时间跳跃：检测delay循环并跳过
 * - 基于真实时间的状态更新
 * - 指令缓存
 * ============================================================ */

/**
 * 变量作用域管理
 * 支持全局变量和局部变量的声明、赋值、读取
 */
class VariableScope {
  constructor(parent = null) {
    this.vars = new Map();   // name -> { type, value }
    this.parent = parent;
  }

  // 声明变量（带可选初始值）
  declare(name, type = 'int', value = 0) {
    this.vars.set(name, { type, value: this._castValue(type, value) });
  }

  // 赋值（向上查找已有变量，否则在当前作用域声明）
  set(name, value) {
    // 先在当前作用域查找
    if (this.vars.has(name)) {
      const v = this.vars.get(name);
      v.value = this._castValue(v.type, value);
      return;
    }
    // 再在父作用域查找
    if (this.parent && this.parent.has(name)) {
      this.parent.set(name, value);
      return;
    }
    // 未声明则自动声明为int
    this.declare(name, 'int', value);
  }

  // 读取变量值
  get(name) {
    if (this.vars.has(name)) {
      return this.vars.get(name).value;
    }
    if (this.parent) {
      return this.parent.get(name);
    }
    return 0; // 未声明变量返回0
  }

  // 检查变量是否存在
  has(name) {
    if (this.vars.has(name)) return true;
    if (this.parent) return this.parent.has(name);
    return false;
  }

  // 类型转换
  _castValue(type, value) {
    switch (type) {
      case 'int': return Math.floor(Number(value)) || 0;
      case 'float': return Number(value) || 0;
      case 'byte': return (Math.floor(Number(value)) || 0) & 0xFF;
      case 'bool': return value ? 1 : 0;
      default: return Number(value) || 0;
    }
  }
}

/**
 * 表达式求值器
 * 支持算术运算、比较运算、逻辑运算、函数调用、变量引用
 * 使用递归下降解析器处理运算符优先级
 *
 * 优先级（从低到高）：
 *   ||  →  &&  →  == !=  →  < > <= >=  →  + -  →  * / %  →  ! unary-  →  ()
 */
class ExpressionEvaluator {
  /**
   * @param {VariableScope} scope - 变量作用域
   * @param {object} funcs - 外部函数映射 { digitalRead: (pin) => ..., analogRead: (pin) => ... }
   */
  constructor(scope, funcs = {}) {
    this.scope = scope;
    this.funcs = funcs;
    this.pos = 0;
    this.expr = '';
  }

  // 公共入口：求值字符串表达式
  evaluate(expression, scope, funcs) {
    if (scope) this.scope = scope;
    if (funcs) this.funcs = funcs;
    this.expr = expression.trim();
    this.pos = 0;
    const result = this._parseOr();
    return result;
  }

  // 跳过空白
  _skipSpaces() {
    while (this.pos < this.expr.length && this.expr[this.pos] === ' ') {
      this.pos++;
    }
  }

  // 查看当前字符（不移动位置）
  _peek() {
    this._skipSpaces();
    return this.pos < this.expr.length ? this.expr[this.pos] : null;
  }

  // 匹配并消费一个字符串
  _match(str) {
    this._skipSpaces();
    if (this.expr.substr(this.pos, str.length) === str) {
      this.pos += str.length;
      return true;
    }
    return false;
  }

  // 或运算：||
  _parseOr() {
    let left = this._parseAnd();
    while (this._match('||')) {
      const right = this._parseAnd();
      left = (left || right) ? 1 : 0;
    }
    return left;
  }

  // 与运算：&&
  _parseAnd() {
    let left = this._parseComparison();
    while (this._match('&&')) {
      const right = this._parseComparison();
      left = (left && right) ? 1 : 0;
    }
    return left;
  }

  // 比较运算：== != >= <= > <
  _parseComparison() {
    let left = this._parseAddSub();
    while (true) {
      if (this._match('==')) {
        left = (left == this._parseAddSub()) ? 1 : 0; // 宽松比较
      } else if (this._match('!=')) {
        left = (left != this._parseAddSub()) ? 1 : 0;
      } else if (this._match('>=')) {
        left = (left >= this._parseAddSub()) ? 1 : 0;
      } else if (this._match('<=')) {
        left = (left <= this._parseAddSub()) ? 1 : 0;
      } else if (this._match('>')) {
        left = (left > this._parseAddSub()) ? 1 : 0;
      } else if (this._match('<')) {
        left = (left < this._parseAddSub()) ? 1 : 0;
      } else {
        break;
      }
    }
    return left;
  }

  // 加减运算：+ -
  _parseAddSub() {
    let left = this._parseMulDiv();
    while (true) {
      if (this._match('+')) {
        left = left + this._parseMulDiv();
      } else if (this._match('-')) {
        left = left - this._parseMulDiv();
      } else {
        break;
      }
    }
    return left;
  }

  // 乘除模运算：* / %
  _parseMulDiv() {
    let left = this._parseUnary();
    while (true) {
      if (this._match('*')) {
        left = left * this._parseUnary();
      } else if (this._match('/')) {
        const right = this._parseUnary();
        left = right !== 0 ? Math.floor(left / right) : 0;
      } else if (this._match('%')) {
        const right = this._parseUnary();
        left = right !== 0 ? left % right : 0;
      } else {
        break;
      }
    }
    return left;
  }

  // 一元运算：! -
  _parseUnary() {
    if (this._match('!')) {
      return this._parseUnary() ? 0 : 1;
    }
    if (this._match('-')) {
      return -this._parseUnary();
    }
    return this._parsePrimary();
  }

  // 基本元素：数字、变量、函数调用、括号
  _parsePrimary() {
    this._skipSpaces();

    // 括号表达式
    if (this._peek() === '(') {
      this.pos++; // 消费 '('
      const result = this._parseOr();
      this._skipSpaces();
      if (this._peek() === ')') this.pos++; // 消费 ')'
      return result;
    }

    // 数字字面量（含负号已在一元运算中处理）
    if (this._peek() >= '0' && this._peek() <= '9') {
      return this._parseNumber();
    }

    // 十六进制 0x...
    if (this.expr.substr(this.pos, 2) === '0x' || this.expr.substr(this.pos, 2) === '0X') {
      this.pos += 2;
      let hex = '';
      while (this.pos < this.expr.length && /[0-9a-fA-F]/.test(this.expr[this.pos])) {
        hex += this.expr[this.pos++];
      }
      return parseInt(hex, 16);
    }

    // 标识符（变量名或函数名）
    if (/[a-zA-Z_]/.test(this._peek() || '')) {
      return this._parseIdentifier();
    }

    return 0;
  }

  // 解析数字
  _parseNumber() {
    this._skipSpaces();
    let num = '';
    while (this.pos < this.expr.length && /[0-9.]/.test(this.expr[this.pos])) {
      num += this.expr[this.pos++];
    }
    return num.includes('.') ? parseFloat(num) : parseInt(num);
  }

  // 解析标识符（变量或函数）
  _parseIdentifier() {
    this._skipSpaces();
    let name = '';
    while (this.pos < this.expr.length && /[a-zA-Z0-9_]/.test(this.expr[this.pos])) {
      name += this.expr[this.pos++];
    }

    this._skipSpaces();

    // 函数调用
    if (this._peek() === '(') {
      return this._parseFunctionCall(name);
    }

    // 特殊常量
    if (name === 'HIGH') return 1;
    if (name === 'LOW') return 0;
    if (name === 'INPUT') return 0;
    if (name === 'OUTPUT') return 1;
    if (name === 'INPUT_PULLUP') return 2;
    if (name === 'true') return 1;
    if (name === 'false') return 0;

    // 变量引用
    return this.scope.get(name);
  }

  // 解析函数调用
  _parseFunctionCall(name) {
    this.pos++; // 消费 '('
    const args = [];
    this._skipSpaces();

    // 收集参数
    if (this._peek() !== ')') {
      args.push(this._parseOr());
      while (this._match(',')) {
        args.push(this._parseOr());
      }
    }

    this._skipSpaces();
    if (this._peek() === ')') this.pos++; // 消费 ')'

    // 执行函数
    if (this.funcs[name]) {
      return this.funcs[name](...args);
    }

    // 未知函数返回0
    console.warn(`[表达式求值] 未知函数: ${name}`);
    return 0;
  }
}

class SimulationController {
  constructor(appController) {
    this.app = appController;
    this.simulator = new AVR86Simulator();
    this.behaviorModels = new ComponentBehaviorModels();
    
    // 仿真状态
    this.isRunning = false;
    this.isPaused = false;
    this.simulationTime = 0;  // 仿真时间(ms)
    this.simulationSpeed = 1;
    this.lastTimestamp = 0;
    this.animationFrameId = null;
    this.loopStartAddress = 0;  // loop()函数起始地址
    this.loopCount = 0;         // loop()执行次数
    
    // 元件状态缓存
    this.componentStates = new Map();
    
    // 引脚连接映射
    this.pinConnections = new Map();
    
    // 时间跳跃优化：记录delay状态
    this.delayUntil = 0;  // 仿真时间点，到达此时间前跳过指令执行
    this.isInDelay = false;
    
    // 指令执行状态
    this._instructionPointer = 0;  // 当前执行到的指令索引
    this._instructionList = [];    // 编译后的指令列表
    
    // 变量系统（阶段1）
    this.globalScope = new VariableScope();
    this.evaluator = new ExpressionEvaluator(this.globalScope);
    
    // 指令缓存
    this._cachedInstructions = null;
    this._cachedPinDefines = null;
    
    // 时间更新频率限制
    this._lastTimeUpdate = 0;
    this._lastIndicatorUpdate = 0;
    
    // DOM元素引用
    this.elements = {
      simPanel: document.getElementById('sim-panel'),
      simTime: document.getElementById('sim-time'),
      simState: document.getElementById('sim-state'),
      simPC: document.getElementById('sim-pc'),
      simPause: document.getElementById('sim-pause'),
      simStep: document.getElementById('sim-step'),
      simSpeed: document.getElementById('sim-speed'),
      btnSimulate: document.getElementById('btn-simulate'),
      btnSimStop: document.getElementById('btn-sim-stop')
    };
    
    // 绑定事件
    this._bindEvents();
    
    // 设置仿真器回调
    this._setupSimulatorCallbacks();
  }

  // 绑定事件
  _bindEvents() {
    // 仿真按钮
    this.elements.btnSimulate.addEventListener('click', () => this.startSimulation());
    this.elements.btnSimStop.addEventListener('click', () => this.stopSimulation());
    
    // 暂停/继续
    this.elements.simPause.addEventListener('click', () => this.togglePause());
    
    // 单步执行
    this.elements.simStep.addEventListener('click', () => this.stepExecution());
    
    // 速度选择
    this.elements.simSpeed.addEventListener('change', (e) => {
      this.simulationSpeed = parseFloat(e.target.value);
    });
  }

  // 设置仿真器回调
  _setupSimulatorCallbacks() {
    this.simulator.onPinChange = (pinName, voltage) => {
      this._handlePinChange(pinName, voltage);
    };
  }

  // 开始仿真
  async startSimulation() {
    // 检查是否有代码
    const codeEl = document.getElementById('code-output');
    if (!codeEl || !codeEl.value.trim()) {
      globalUtils.warning('请先生成代码再启动仿真');
      return;
    }

    // 检查代码是否已修改未保存
    if (this.app._codeDirty) {
      const choice = confirm('代码已修改但未保存，是否保存后仿真？\n\n• 点击「确定」保存并继续仿真\n• 点击「取消」放弃修改，使用上次保存的版本');
      if (choice) {
        this.app._saveCode();
      } else {
        // 恢复到上次保存的版本
        if (this.app._savedCodeSnapshot) {
          codeEl.value = this.app._savedCodeSnapshot;
          this.app._codeDirty = false;
          const badge = document.getElementById('code-modified-badge');
          if (badge) badge.style.display = 'none';
        }
      }
    }

    // 检查是否有开发板
    if (!this.app.engine.boards.length) {
      globalUtils.warning('请先选择开发板');
      return;
    }
    
    // 收集接线配置
    this._buildPinConnections();
    
    // 解析并加载代码
    const code = codeEl.value;
    const hex = this._compileArduinoCode(code);
    
    if (!hex) {
      globalUtils.error('代码编译失败');
      return;
    }
    
    // 加载HEX到仿真器（用于AVR级别的端口操作）
    this.simulator.loadProgram(hex);
    
    // 使用编译后的高级指令列表，展平为线性指令序列
    if (this._compiledSetup && this._compiledLoop) {
      const flatSetup = this._flattenInstructions(this._compiledSetup);
      const flatLoop = this._flattenInstructions(this._compiledLoop);
      const offset = flatSetup.length;
      // 调整flatLoop中的所有跳转目标，加上setup偏移量
      for (const inst of flatLoop) {
        if (inst.jumpTarget !== undefined) inst.jumpTarget += offset;
        if (inst.target !== undefined && inst.type === '_jump') inst.target += offset;
      }
      this._instructionList = [...flatSetup, ...flatLoop];
      this._loopStartIndex = offset;
    }
    
    console.log(`[仿真启动] 指令列表长度: ${this._instructionList?.length || 0}`);
    
    // 重置指令指针
    this._instructionPointer = 0;
    
    // 重置变量作用域
    this.globalScope = new VariableScope();
    this.evaluator = new ExpressionEvaluator(this.globalScope);
    
    // 重置状态
    this.simulationTime = 0;
    this.componentStates.clear();
    this.loopCount = 0;
    
    // 更新UI
    this.isRunning = true;
    this.isPaused = false;
    this._updateUIState();
    this._setSimRunning(true);
    
    // 显示仿真面板
    this.elements.simPanel.style.display = '';
    this.elements.btnSimulate.style.display = 'none';
    this.elements.btnSimStop.style.display = '';
    
    // 显示所有元件的仿真状态
    this.app.simStatusManager.startSimulation();
    
    // 设置按钮交互
    this._setupButtonInteraction();
    
    // 开始仿真循环
    this.lastTimestamp = performance.now();
    this._simulationLoop();
    
    globalUtils.success('仿真已启动');
  }

  // 停止仿真
  stopSimulation() {
    console.log('[仿真停止] stopSimulation被调用，调用栈:', new Error().stack);
    this.isRunning = false;
    this.isPaused = false;
    this._setSimRunning(false);
    
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    
    // 重置仿真器
    this.simulator.reset();
    
    // 重置指令指针（不清除指令列表，以便下次启动时使用）
    this._instructionPointer = 0;
    this.isInDelay = false;
    
    // 清除元件视觉状态
    this._clearComponentVisuals();
    
    // 清除按钮交互
    this._cleanupButtonInteraction();
    
    // 隐藏所有元件的仿真状态
    this.app.simStatusManager.stopSimulation();
    
    // 更新UI
    this._updateUIState();
    
    this.elements.simPanel.style.display = 'none';
    this.elements.btnSimulate.style.display = '';
    this.elements.btnSimStop.style.display = 'none';
    
    globalUtils.info('仿真已停止');
  }

  // 暂停/继续
  togglePause() {
    if (!this.isRunning) return;
    
    this.isPaused = !this.isPaused;
    this.elements.simPause.textContent = this.isPaused ? '▶' : '⏸';
    this._updateUIState();
    
    if (!this.isPaused) {
      this.lastTimestamp = performance.now();
      this._simulationLoop();
    }
  }

  // 单步执行
  stepExecution() {
    if (!this.isRunning) return;
    
    // 如果正在运行，先暂停
    if (!this.isPaused) {
      this.isPaused = true;
      this.elements.simPause.textContent = '▶';
    }
    
    // 执行一条指令
    this.simulator.step();
    this._updateIndicators();
    this._evaluateComponents();
  }

  // 仿真主循环 - 基于真实时间的仿真
  _simulationLoop() {
    if (!this.isRunning || this.isPaused) return;
    
    const now = performance.now();
    const deltaTime = (now - this.lastTimestamp) / 1000;  // 转换为秒
    this.lastTimestamp = now;
    
    // 更新仿真时间（毫秒）
    this.simulationTime += deltaTime * this.simulationSpeed * 1000;
    
    // 时间跳跃优化：如果在delay期间，检查是否到达delay结束时间
    if (this.isInDelay && this.simulationTime < this.delayUntil) {
      // 还在delay期间，跳过指令执行，只更新UI
      this._updateTimeDisplay();
      this._updateIndicators();
      this.animationFrameId = requestAnimationFrame(() => this._simulationLoop());
      return;
    }
    
    // delay结束，恢复正常执行
    if (this.isInDelay) {
      this.isInDelay = false;
      this.simulationTime = this.delayUntil;
    }
    
    // 执行指令（每帧执行一定数量的指令）
    const instructionsPerFrame = Math.floor(1000 * this.simulationSpeed);
    
    for (let i = 0; i < instructionsPerFrame; i++) {
      // 检查是否遇到delay指令
      if (this.isInDelay) {
        break;  // 遇到delay，停止执行当前帧的指令
      }
      
      if (!this.simulator.step()) {
        // AVR程序结束，跳回loop()开始继续执行
        this.simulator.pc = this.loopStartAddress || 0;
        this.loopCount++;
        
        // 注意：不在这里重置_instructionPointer，由_executeHighLevelInstructions自行管理循环重启
        
        // 每次loop结束时更新元件状态
        this._evaluateComponents();
        continue;
      }
    }
    
    // 执行高级指令（Serial.print等）
    this._executeHighLevelInstructions();
    
    // 更新元件状态
    this._evaluateComponents();
    
    // 更新UI
    this._updateTimeDisplay();
    this._updateIndicators();
    
    // 继续下一帧
    this.animationFrameId = requestAnimationFrame(() => this._simulationLoop());
  }

  // 执行高级指令（编译时解析的指令）- 使用指令指针
  _executeHighLevelInstructions() {
    if (!this._instructionList || this._instructionList.length === 0) return;
    
    const instructionList = this._instructionList;
    
    // 设置表达式求值器的外部函数
    const simFuncs = this._buildSimulatorFunctions();
    
    // 每帧最大执行步数（防止无限循环卡死浏览器）
    const MAX_STEPS_PER_FRAME = 100000;
    let stepsThisFrame = 0;
    
    // 从当前指令指针开始执行
    while (this._instructionPointer < instructionList.length) {
      if (++stepsThisFrame > MAX_STEPS_PER_FRAME) {
        console.warn(`[仿真] 单帧执行步数超过上限 ${MAX_STEPS_PER_FRAME}，疑似死循环，已强制中断`);
        this.isInDelay = true;
        this.delayUntil = this.simulationTime + 100; // 暂停100ms后恢复
        return;
      }
      const inst = instructionList[this._instructionPointer];
      
      try {
        switch (inst.type) {
          // ===== 变量操作指令 =====
          case 'varDeclare': {
            const initValue = inst.initExpr 
              ? this.evaluator.evaluate(inst.initExpr, this.globalScope, simFuncs) 
              : 0;
            this.globalScope.declare(inst.varName, inst.varType, initValue);
            this._instructionPointer++;
            break;
          }
            
          case 'varAssign': {
            const value = this.evaluator.evaluate(inst.expr, this.globalScope, simFuncs);
            this.globalScope.set(inst.varName, value);
            this._instructionPointer++;
            break;
          }
            
          case 'varCompoundAssign': {
            const current = this.globalScope.get(inst.varName);
            const operand = this.evaluator.evaluate(inst.expr, this.globalScope, simFuncs);
            let result;
            switch (inst.op) {
              case '+': result = current + operand; break;
              case '-': result = current - operand; break;
              case '*': result = current * operand; break;
              case '/': result = operand !== 0 ? Math.floor(current / operand) : 0; break;
              case '%': result = operand !== 0 ? current % operand : 0; break;
              default: result = current;
            }
            this.globalScope.set(inst.varName, result);
            this._instructionPointer++;
            break;
          }
            
          // ===== 函数调用指令 =====
          case 'serialPrint': {
            let content;
            if (inst.isExpr) {
              // 表达式求值
              const value = this.evaluator.evaluate(inst.content, this.globalScope, simFuncs);
              content = String(value);
            } else {
              content = this._resolveSerialContent(inst.content);
            }
            if (this.app.serialMonitor) {
              this.app.serialMonitor.serialPrint(content, inst.newLine);
            }
            this._instructionPointer++;
            break;
          }
            
          case 'pinMode': {
            // 设置引脚模式，INPUT_PULLUP时默认为HIGH
            if (inst.mode === 'INPUT_PULLUP' || inst.mode === 2) {
              this.simulator.setExternalPinState(`D${inst.pin}`, 5);
            }
            this._instructionPointer++;
            break;
          }
            
          case 'digitalWrite': {
            // 支持表达式作为值（如变量引用）
            let value;
            if (inst.valueExpr) {
              const rawValue = this.evaluator.evaluate(inst.valueExpr, this.globalScope, simFuncs);
              // HIGH=5V, LOW=0V
              value = rawValue > 0 ? 5 : 0;
            } else {
              value = inst.value || 0;
            }
            this.simulator.digitalWritePin(`D${inst.pin}`, value);
            this._instructionPointer++;
            break;
          }
            
          case 'digitalRead': {
            // 读取引脚状态，存入最近一次读取结果（供表达式使用）
            const pinState = this.simulator.getPinState(`D${inst.pin}`);
            this._lastReadValue = pinState > 2.5 ? 1 : 0;
            this._instructionPointer++;
            break;
          }
            
          case 'analogRead': {
            const pinState = this.simulator.getPinState(`A${inst.pin}`);
            this._lastReadValue = Math.round((pinState / 5) * 1023);
            this._instructionPointer++;
            break;
          }
            
          case 'analogWrite': {
            const value = this.evaluator.evaluate(inst.valueExpr, this.globalScope, simFuncs);
            this.simulator.digitalWritePin(`D${inst.pin}`, (value / 255) * 5);
            this._instructionPointer++;
            break;
          }
            
          case 'serialBegin': {
            const baud = this.evaluator.evaluate(inst.baudExpr, this.globalScope, simFuncs);
            console.log(`[串口] Serial.begin(${baud})`);
            this._instructionPointer++;
            break;
          }
            
          case 'delay': {
            const ms = this.evaluator.evaluate(inst.msExpr, this.globalScope, simFuncs);
            this.delayUntil = this.simulationTime + ms;
            this.isInDelay = true;
            this._instructionPointer++;
            return;  // 立即返回，等待delay完成
          }
            
          case 'tone': {
            const freq = this.evaluator.evaluate(inst.freqExpr, this.globalScope, simFuncs);
            const dur = this.evaluator.evaluate(inst.durExpr, this.globalScope, simFuncs);
            // 设置引脚为HIGH，驱动蜂鸣器
            this.simulator.setExternalPinState(`D${inst.pin}`, 5, 'digital');
            this._instructionPointer++;
            break;
          }
            
          case 'noTone':
            // 设置引脚为LOW，关闭蜂鸣器
            this.simulator.setExternalPinState(`D${inst.pin}`, 0, 'digital');
            this._instructionPointer++;
            break;
            
          // ===== 展平后的控制流指令 =====
          case '_ifCheck': {
            const condResult = this.evaluator.evaluate(inst.condition, this.globalScope, simFuncs);
            if (condResult) {
              this._instructionPointer++; // 条件为真，继续执行if体
            } else {
              this._instructionPointer = inst.jumpTarget; // 条件为假，跳到else或if结束
            }
            break;
          }
          
          case '_whileCheck': {
            // 初始化循环迭代计数器
            if (!this._whileIterCounts) this._whileIterCounts = {};
            const loopKey = this._instructionPointer;
            if (!(loopKey in this._whileIterCounts)) this._whileIterCounts[loopKey] = 0;
            this._whileIterCounts[loopKey]++;
            
            const condResult = this.evaluator.evaluate(inst.condition, this.globalScope, simFuncs);
            
            // 检查单个 while 循环的迭代上限
            if (this._whileIterCounts[loopKey] > (inst.maxIterations || 10000)) {
              console.warn(`[仿真] while 循环迭代超过上限 ${inst.maxIterations || 10000}，强制跳出`);
              this._instructionPointer = inst.jumpTarget; // 跳出循环
              delete this._whileIterCounts[loopKey];
            } else if (condResult) {
              this._instructionPointer++; // 条件为真，继续执行循环体
            } else {
              this._instructionPointer = inst.jumpTarget; // 条件为假，跳出循环
              delete this._whileIterCounts[loopKey];
            }
            break;
          }
          
          case '_jump': {
            this._instructionPointer = inst.target; // 无条件跳转
            break;
          }
          
          case '_forInit': {
            // 执行for循环初始化表达式（如 int i = 0）
            try {
              this._executeAssignment(inst.init, simFuncs);
            } catch (e) {
              console.warn('[编译器] for初始化执行失败:', inst.init, e.message);
            }
            this._instructionPointer++;
            break;
          }
          
          case '_forCheck': {
            // 初始化循环迭代计数器
            if (!this._whileIterCounts) this._whileIterCounts = {};
            const loopKey = this._instructionPointer;
            if (!(loopKey in this._whileIterCounts)) this._whileIterCounts[loopKey] = 0;
            this._whileIterCounts[loopKey]++;
            
            const condResult = this.evaluator.evaluate(inst.condition, this.globalScope, simFuncs);
            
            if (this._whileIterCounts[loopKey] > (inst.maxIterations || 10000)) {
              console.warn(`[仿真] for循环迭代超过上限 ${inst.maxIterations || 10000}，强制跳出`);
              this._instructionPointer = inst.jumpTarget;
              delete this._whileIterCounts[loopKey];
            } else if (condResult) {
              this._instructionPointer++; // 条件为真，继续执行循环体
            } else {
              this._instructionPointer = inst.jumpTarget; // 条件为假，跳出循环
              delete this._whileIterCounts[loopKey];
            }
            break;
          }
          
          case '_forUpdate': {
            // 执行for循环更新表达式（如 i++）
            try {
              this._executeAssignment(inst.update, simFuncs);
            } catch (e) {
              console.warn('[编译器] for更新执行失败:', inst.update, e.message);
            }
            this._instructionPointer++;
            break;
          }
            
          default:
            this._instructionPointer++;
            break;
        }
      } catch (e) {
        console.error(`[指令执行] 错误: ${e.message}`, inst);
        this._instructionPointer++;
      }
    }
    
    // 所有指令执行完毕，重置指针到loop起始位置（准备下一次loop）
    this._instructionPointer = this._loopStartIndex || 0;
  }
  
  // 执行指令块（用于if/else体）
  _executeInstructionBlock(instructions, simFuncs) {
    for (let i = 0; i < instructions.length; i++) {
      const inst = instructions[i];
      this._executeSingleInstruction(inst, simFuncs);
      // 如果遇到delay，需要中断执行
      if (this.isInDelay) break;
    }
  }
  
  // 执行单条指令
  _executeSingleInstruction(inst, simFuncs) {
    try {
      switch (inst.type) {
        case 'varDeclare': {
          const initValue = inst.initExpr 
            ? this.evaluator.evaluate(inst.initExpr, this.globalScope, simFuncs) 
            : 0;
          this.globalScope.declare(inst.varName, inst.varType, initValue);
          console.log(`[变量] 声明 ${inst.varType} ${inst.varName} = ${initValue}`);
          break;
        }
          
        case 'varAssign': {
          const value = this.evaluator.evaluate(inst.expr, this.globalScope, simFuncs);
          this.globalScope.set(inst.varName, value);
          break;
        }
          
        case 'varCompoundAssign': {
          const current = this.globalScope.get(inst.varName);
          const operand = this.evaluator.evaluate(inst.expr, this.globalScope, simFuncs);
          let result;
          switch (inst.op) {
            case '+': result = current + operand; break;
            case '-': result = current - operand; break;
            case '*': result = current * operand; break;
            case '/': result = operand !== 0 ? Math.floor(current / operand) : 0; break;
            case '%': result = operand !== 0 ? current % operand : 0; break;
            default: result = current;
          }
          this.globalScope.set(inst.varName, result);
          break;
        }
          
        case 'serialPrint': {
          let content;
          if (inst.isExpr) {
            const value = this.evaluator.evaluate(inst.content, this.globalScope, simFuncs);
            content = String(value);
          } else {
            content = this._resolveSerialContent(inst.content);
          }
          if (this.app.serialMonitor) {
            this.app.serialMonitor.serialPrint(content, inst.newLine);
          }
          break;
        }
          
        case 'pinMode':
          break;
          
        case 'digitalWrite': {
          let value;
          if (inst.valueExpr) {
            const rawValue = this.evaluator.evaluate(inst.valueExpr, this.globalScope, simFuncs);
            value = rawValue > 0 ? 5 : 0;
          } else {
            value = inst.value || 0;
          }
          this.simulator.digitalWritePin(`D${inst.pin}`, value);
          break;
        }
          
        case 'digitalRead': {
          const pinState = this.simulator.getPinState(`D${inst.pin}`);
          this._lastReadValue = pinState > 2.5 ? 1 : 0;
          break;
        }
          
        case 'analogRead': {
          const pinState = this.simulator.getPinState(`A${inst.pin}`);
          this._lastReadValue = Math.round((pinState / 5) * 1023);
          break;
        }
          
        case 'analogWrite': {
          const value = this.evaluator.evaluate(inst.valueExpr, this.globalScope, simFuncs);
          this.simulator.digitalWritePin(`D${inst.pin}`, (value / 255) * 5);
          break;
        }
          
        case 'serialBegin': {
          const baud = this.evaluator.evaluate(inst.baudExpr, this.globalScope, simFuncs);
          console.log(`[串口] Serial.begin(${baud})`);
          break;
        }
          
        case 'delay': {
          const ms = this.evaluator.evaluate(inst.msExpr, this.globalScope, simFuncs);
          // console.log(`[指令执行] delay ${ms}ms`);
          this.delayUntil = this.simulationTime + ms;
          this.isInDelay = true;
          break;
        }
          
        case 'tone': {
          const freq = this.evaluator.evaluate(inst.freqExpr, this.globalScope, simFuncs);
          const dur = this.evaluator.evaluate(inst.durExpr, this.globalScope, simFuncs);
          // 设置引脚为HIGH，驱动蜂鸣器
          this.simulator.setExternalPinState(`D${inst.pin}`, 5, 'digital');
          console.log(`[蜂鸣器] tone D${inst.pin}, ${freq}Hz, ${dur}ms`);
          break;
        }
          
        case 'noTone':
          // 设置引脚为LOW，关闭蜂鸣器
          this.simulator.setExternalPinState(`D${inst.pin}`, 0, 'digital');
          console.log(`[蜂鸣器] noTone D${inst.pin}`);
          break;
          
        case 'if': {
          const condResult = this.evaluator.evaluate(inst.condition, this.globalScope, simFuncs);
          console.log(`[if] 条件: ${inst.condition} = ${condResult}`);
          if (condResult) {
            if (inst.body && inst.body.length > 0) {
              this._executeInstructionBlock(inst.body, simFuncs);
            }
          } else if (inst.elseBody && inst.elseBody.length > 0) {
            this._executeInstructionBlock(inst.elseBody, simFuncs);
          }
          break;
        }
          
        default:
          console.warn(`[指令执行] 未知指令类型: ${inst.type}`);
          break;
      }
    } catch (e) {
      console.error(`[指令执行] 错误: ${e.message}`, inst);
    }
  }
  
  // 展平嵌套指令列表为线性序列（使用跳转指令处理控制流）
  _flattenInstructions(instructions) {
    const result = [];
    for (const inst of instructions) {
      if (inst.type === 'if') {
        const flatBody = inst.body ? this._flattenInstructions(inst.body) : [];
        const flatElse = inst.elseBody ? this._flattenInstructions(inst.elseBody) : [];
        
        if (flatElse.length > 0) {
          // _ifCheck -> body -> _jump(跳过else) -> elseBody
          // _ifCheck如果条件为假，跳到_elseBody开始位置（跳过body和_jump）
          const ifCheckIdx = result.length;
          result.push({ type: '_ifCheck', condition: inst.condition, jumpTarget: result.length + 1 + flatBody.length + 1 });
          result.push(...flatBody);
          result.push({ type: '_jump', target: result.length + 1 + flatElse.length });
          result.push(...flatElse);
        } else {
          // _ifCheck -> body
          result.push({ type: '_ifCheck', condition: inst.condition, jumpTarget: result.length + 1 + flatBody.length });
          result.push(...flatBody);
        }
      } else if (inst.type === 'while') {
        // _whileCheck -> body -> _jump(回到check)
        const flatBody = inst.body ? this._flattenInstructions(inst.body) : [];
        const checkIndex = result.length;
        result.push({ type: '_whileCheck', condition: inst.condition, jumpTarget: result.length + 1 + flatBody.length + 1, maxIterations: inst.maxIterations || 10000 });
        result.push(...flatBody);
        result.push({ type: '_jump', target: checkIndex });
      } else if (inst.type === 'for') {
        // _forInit -> _forCheck -> body -> _forUpdate -> _jump(回到check)
        const flatBody = inst.body ? this._flattenInstructions(inst.body) : [];
        result.push({ type: '_forInit', init: inst.init });
        const checkIndex = result.length;
        result.push({ type: '_forCheck', condition: inst.condition, jumpTarget: result.length + 1 + flatBody.length + 1 + 1, maxIterations: inst.maxIterations || 10000 });
        result.push(...flatBody);
        result.push({ type: '_forUpdate', update: inst.update });
        result.push({ type: '_jump', target: checkIndex });
      } else {
        result.push(inst);
      }
    }
    return result;
  }
  
  // 构建仿真器外部函数（供表达式求值器使用）
  _buildSimulatorFunctions() {
    return {
      digitalRead: (pin) => {
        const pinName = `D${pin}`;
        const voltage = this.simulator.getPinState(pinName);
        return voltage > 2.5 ? 1 : 0;
      },
      analogRead: (pin) => {
        const pinName = `A${pin}`;
        const voltage = this.simulator.getPinState(pinName);
        return Math.round((voltage / 5) * 1023);
      },
      millis: () => Math.round(this.simulationTime),
      micros: () => Math.round(this.simulationTime * 1000),
      abs: (x) => Math.abs(x),
      min: (a, b) => Math.min(a, b),
      max: (a, b) => Math.max(a, b),
      map: (x, inMin, inMax, outMin, outMax) => {
        return Math.floor((x - inMin) * (outMax - outMin) / (inMax - inMin) + outMin);
      },
      constrain: (x, a, b) => Math.max(a, Math.min(x, b)),
      random: (max) => Math.floor(Math.random() * max),
      randomSeed: (seed) => { /* 仿真环境下 randomSeed 无实际效果，Math.random 不可播种 */ },
      pow: (base, exp) => Math.pow(base, exp),
      sqrt: (x) => Math.sqrt(x),
    };
  }

  // 解析串口输出内容
  _resolveSerialContent(content) {
    // 处理字符串字面量
    if (typeof content === 'string') {
      // 处理转义字符
      return content
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\r/g, '\r')
        .replace(/\\\\/g, '\\')
        .replace(/\\"/g, '"');
    }
    return String(content);
  }

  // 构建引脚连接映射
  _buildPinConnections() {
    this.pinConnections.clear();
    
    const wires = this.app.connTool.wires;
    const boards = this.app.engine.boards;
    const components = this.app.engine.components;
    
    wires.forEach(wire => {
      const fromObj = this.app.engine.findObj(wire.from.objId);
      const toObj = this.app.engine.findObj(wire.to.objId);
      
      if (!fromObj || !toObj) return;
      
      const fromPin = fromObj.pins.find(p => p.id === wire.from.pinId);
      const toPin = toObj.pins.find(p => p.id === wire.to.pinId);
      
      if (!fromPin || !toPin) return;
      
      // 建立连接映射
      const fromKey = `${fromObj.id}.${fromPin.id}`;
      const toKey = `${toObj.id}.${toPin.id}`;
      
      this.pinConnections.set(fromKey, { objId: toObj.id, pinId: toPin.id, obj: toObj });
      this.pinConnections.set(toKey, { objId: fromObj.id, pinId: fromPin.id, obj: fromObj });
    });
  }

  // 编译Arduino代码为简化HEX
  _compileArduinoCode(code) {
    // 简化的编译器：将Arduino代码转换为AVR指令序列
    
    // 提取引脚定义
    const pinDefines = {};
    const defineRegex = /#define\s+(\w+)\s+\(?(\d+)[UuLl]?\)?/g;
    let match;
    while ((match = defineRegex.exec(code)) !== null) {
      pinDefines[match[1]] = parseInt(match[2]);
    }
    
    // 去掉 const 前缀
    code = code.replace(/\bconst\s+/g, '');
    // unsigned long → int
    code = code.replace(/\bunsigned\s+long\b/g, 'int');
    // 去掉 static 前缀
    code = code.replace(/\bstatic\s+/g, '');
    
    // 提取setup和loop（使用括号计数处理嵌套花括号）
    const setupBody = this._extractFunctionBody(code, 'setup');
    const loopBody = this._extractFunctionBody(code, 'loop');
    
    if (setupBody === null || loopBody === null) {
      return null;
    }
    
    // 解析setup和loop中的指令
    const setupInstructions = this._parseCodeToInstructions(setupBody, pinDefines);
    const loopInstructions = this._parseCodeToInstructions(loopBody, pinDefines);
    
    // 调试：打印解析的指令
    console.log('[编译器] setup指令:', setupInstructions);
    console.log('[编译器] loop指令:', loopInstructions);
    
    // 保存编译后的指令（保留if/else结构，供高级执行引擎使用）
    this._compiledSetup = setupInstructions;
    this._compiledLoop = loopInstructions;
    
    // 生成完整的HEX数据
    return this._generateCompleteHex(setupInstructions, loopInstructions);
  }
  
  // 提取函数体（处理嵌套花括号）
  _extractFunctionBody(code, funcName) {
    // 找到函数定义的起始位置
    const funcRegex = new RegExp(`void\\s+${funcName}\\s*\\(\\)\\s*\\{`);
    const funcMatch = code.match(funcRegex);
    if (!funcMatch) {
      console.warn(`[编译器] 未找到函数: ${funcName}()`);
      return null;
    }
    
    // 从函数体开始位置（第一个{之后）计算括号深度
    const startIndex = code.indexOf('{', funcMatch.index + funcMatch[0].length - 1);
    if (startIndex === -1) return null;
    
    let braceDepth = 0;
    let inString = false;
    let stringChar = '';
    
    for (let i = startIndex; i < code.length; i++) {
      const ch = code[i];
      
      // 字符串内处理
      if (inString) {
        if (ch === stringChar && code[i-1] !== '\\') {
          inString = false;
        }
        continue;
      }
      
      if (ch === '"' || ch === "'") {
        inString = true;
        stringChar = ch;
        continue;
      }
      
      if (ch === '{') {
        braceDepth++;
      } else if (ch === '}') {
        braceDepth--;
        if (braceDepth === 0) {
          // 找到函数体结束位置
          return code.substring(startIndex + 1, i);
        }
      }
    }
    
    console.warn(`[编译器] 函数 ${funcName}() 花括号不匹配`);
    return null;
  }
  
  // 移除代码注释（跳过字符串内的内容）
  _removeComments(code) {
    let result = '';
    let inString = false;
    let stringChar = '';
    let inLineComment = false;
    let inBlockComment = false;
    
    for (let i = 0; i < code.length; i++) {
      const ch = code[i];
      const next = code[i + 1];
      
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i++; // 跳过 '/'
        }
        continue;
      }
      
      if (inLineComment) {
        if (ch === '\n') {
          inLineComment = false;
          result += ch;
        }
        continue;
      }
      
      if (inString) {
        result += ch;
        if (ch === stringChar && code[i - 1] !== '\\') {
          inString = false;
        }
        continue;
      }
      
      // 检测字符串开始
      if (ch === '"' || ch === "'") {
        inString = true;
        stringChar = ch;
        result += ch;
        continue;
      }
      
      // 检测注释开始
      if (ch === '/' && next === '/') {
        inLineComment = true;
        i++; // 跳过第二个 '/'
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++; // 跳过 '*'
        continue;
      }
      
      result += ch;
    }
    
    return result;
  }

  // 解析代码生成指令 - 支持变量声明、赋值、表达式、函数调用、if/else
  _parseCodeToInstructions(code, pinDefines) {
    const instructions = [];
    const types = ['int', 'float', 'byte', 'bool', 'unsigned', 'long', 'short', 'double', 'char'];
    
    console.log('[编译器] pinDefines:', pinDefines);
    
    // 预处理：移除注释（跳过字符串内的内容）
    const cleanCode = this._removeComments(code);
    
    // 按语句分割
    const statements = this._splitStatements(cleanCode);
    
    for (const stmt of statements) {
      const trimmed = stmt.trim();
      if (!trimmed) continue;
      
      // if/else 控制结构
      if (/^if\s*\(/.test(trimmed)) {
        const ifInst = this._parseIfBlock(trimmed, pinDefines);
        if (ifInst) {
          instructions.push(ifInst);
          console.log(`[编译器] if语句: 条件=${ifInst.condition}`);
        }
        continue;
      }
      
      // while 循环
      if (/^while\s*\(/.test(trimmed)) {
        const whileInst = this._parseWhileBlock(trimmed, pinDefines);
        if (whileInst) {
          instructions.push(whileInst);
          console.log(`[编译器] while语句: 条件=${whileInst.condition}`);
        }
        continue;
      }
      
      // for 循环
      if (/^for\s*\(/.test(trimmed)) {
        const forInst = this._parseForBlock(trimmed, pinDefines);
        if (forInst) {
          instructions.push(forInst);
          console.log(`[编译器] for语句: init=${forInst.init} 条件=${forInst.condition} update=${forInst.update}`);
        }
        continue;
      }
      
      // 1. 变量声明
      const typeRegex = new RegExp(`^(${types.join('|')})\\s+(\\w+)(?:\\s*=\\s*(.+))?$`);
      const declMatch = trimmed.match(typeRegex);
      if (declMatch) {
        const varType = declMatch[1];
        const varName = declMatch[2];
        let initExpr = declMatch[3] ? declMatch[3].trim() : null;
        // 替换 #define 常量（如 BUTTON_PIN -> 2）
        if (initExpr) {
          for (const [name, val] of Object.entries(pinDefines)) {
            initExpr = initExpr.replace(new RegExp(`\\b${name}\\b`, 'g'), val);
          }
        }
        instructions.push({ type: 'varDeclare', varType, varName, initExpr });
        console.log(`[编译器] 声明变量: ${varType} ${varName}${initExpr ? ' = ' + initExpr : ''}`);
        continue;
      }
      
      // 2. 复合赋值
      const compoundMatch = trimmed.match(/^(\w+)\s*(\+=|-=|\*=|\/=|%=)\s*(.+)$/);
      if (compoundMatch) {
        const varName = compoundMatch[1];
        const op = compoundMatch[2].charAt(0);
        let expr = compoundMatch[3].trim();
        // 替换 #define 常量
        for (const [name, val] of Object.entries(pinDefines)) {
          expr = expr.replace(new RegExp(`\\b${name}\\b`, 'g'), val);
        }
        instructions.push({ type: 'varCompoundAssign', varName, op, expr });
        console.log(`[编译器] 复合赋值: ${varName} ${op}= ${expr}`);
        continue;
      }
      
      // 3. 自增自减
      const incDecMatch = trimmed.match(/^(?:(\w+)\s*(\+\+|--)|(\+\+|--)\s*(\w+))$/);
      if (incDecMatch) {
        const varName = incDecMatch[1] || incDecMatch[4];
        const op = (incDecMatch[2] || incDecMatch[3]) === '++' ? '+' : '-';
        instructions.push({ type: 'varCompoundAssign', varName, op, expr: '1' });
        console.log(`[编译器] 自增/自减: ${varName}${incDecMatch[2] || incDecMatch[3]}`);
        continue;
      }
      
      // 4. 简单赋值
      const assignMatch = trimmed.match(/^(\w+)\s*=\s*(.+)$/);
      if (assignMatch && !trimmed.match(/^\w+\s*==/)) {
        const varName = assignMatch[1];
        let expr = assignMatch[2].trim();
        // 替换 #define 常量
        for (const [name, val] of Object.entries(pinDefines)) {
          expr = expr.replace(new RegExp(`\\b${name}\\b`, 'g'), val);
        }
        instructions.push({ type: 'varAssign', varName, expr });
        console.log(`[编译器] 赋值: ${varName} = ${expr}`);
        continue;
      }
      
      // 5. 函数调用
      const funcMatch = trimmed.match(/^(\w+(?:\.\w+)?)\s*\(([^)]*)\)\s*;?\s*$/);
      if (funcMatch) {
        const funcName = funcMatch[1];
        const args = funcMatch[2].trim();
        this._parseFunctionCall(funcName, args, pinDefines, instructions);
        continue;
      }
      
      // 6. 表达式语句
      const funcCalls = trimmed.match(/(\w+(?:\.\w+)?)\s*\(([^)]*)\)/g);
      if (funcCalls) {
        for (const call of funcCalls) {
          const callMatch = call.match(/^(\w+(?:\.\w+)?)\s*\(([^)]*)\)$/);
          if (callMatch) {
            this._parseFunctionCall(callMatch[1], callMatch[2].trim(), pinDefines, instructions);
          }
        }
      }
    }
    
    return instructions;
  }
  
  // 解析if/else块 - 使用括号深度正确分离if体和else体
  _parseIfBlock(stmt, pinDefines) {
    // 提取if条件（使用括号深度计数，支持嵌套括号）
    const ifMatch = stmt.match(/^if\s*\(/);
    if (!ifMatch) {
      console.warn('[编译器] 无法解析if语句:', stmt.substring(0, 50));
      return null;
    }
    
    // 从第一个 ( 开始，用括号深度找到匹配的 )
    let depth = 0;
    let condEnd = -1;
    for (let i = ifMatch[0].length - 1; i < stmt.length; i++) {
      if (stmt[i] === '(') depth++;
      else if (stmt[i] === ')') {
        depth--;
        if (depth === 0) { condEnd = i; break; }
      }
    }
    if (condEnd === -1) {
      console.warn('[编译器] if条件括号不匹配:', stmt.substring(0, 50));
      return null;
    }
    
    let condition = stmt.substring(ifMatch[0].length, condEnd).trim();
    // 替换 #define 常量
    for (const [name, val] of Object.entries(pinDefines)) {
      condition = condition.replace(new RegExp(`\\b${name}\\b`, 'g'), val);
    }
    
    // 找到if条件后的第一个{
    const afterCond = stmt.substring(condEnd + 1).trim();
    if (!afterCond.startsWith('{')) {
      // 单行if（无花括号）
      const bodyCode = afterCond.replace(/^else\b.*/, '').trim();
      const bodyInstructions = this._parseCodeToInstructions(bodyCode, pinDefines);
      return {
        type: 'if',
        condition: condition,
        body: bodyInstructions,
        elseBody: null
      };
    }
    
    // 使用括号深度提取if体和else体
    let ifBodyCode = '';
    let elseBodyCode = null;
    let ifDepth = 0;
    let inIfBody = false;
    let ifStart = -1;
    let ifEnd = -1;
    
    // 找到if体的起始位置
    const ifBraceStart = stmt.indexOf('{', condEnd);
    
    for (let i = ifBraceStart; i < stmt.length; i++) {
      if (stmt[i] === '{') {
        ifDepth++;
        if (!inIfBody) {
          inIfBody = true;
          ifStart = i + 1;
        }
      } else if (stmt[i] === '}') {
        ifDepth--;
        if (ifDepth === 0) {
          ifEnd = i;
          // 检查后面是否有else
          const rest = stmt.substring(i + 1).trim();
          if (rest.startsWith('else')) {
            // 找到else体的起始位置
            const elseBraceStart = stmt.indexOf('{', i + 1);
            if (elseBraceStart !== -1) {
              let elseStart = elseBraceStart + 1;
              // 继续找else体的结束位置
              let elseDepth = 1;
              for (let j = elseStart; j < stmt.length; j++) {
                if (stmt[j] === '{') elseDepth++;
                if (stmt[j] === '}') {
                  elseDepth--;
                  if (elseDepth === 0) {
                    elseBodyCode = stmt.substring(elseStart, j);
                    break;
                  }
                }
              }
            }
          }
          break;
        }
      }
    }
    
    if (ifStart >= 0 && ifEnd >= 0) {
      ifBodyCode = stmt.substring(ifStart, ifEnd);
    }
    
    const ifBody = this._parseCodeToInstructions(ifBodyCode, pinDefines);
    const elseBody = elseBodyCode ? this._parseCodeToInstructions(elseBodyCode, pinDefines) : null;
    
    return {
      type: 'if',
      condition: condition,
      body: ifBody,
      elseBody: elseBody
    };
  }
  
  // 解析while循环块
  _parseWhileBlock(stmt, pinDefines) {
    const condMatch = stmt.match(/^while\s*\(([^)]+)\)/);
    if (!condMatch) {
      console.warn('[编译器] 无法解析while语句:', stmt.substring(0, 50));
      return null;
    }
    
    let condition = condMatch[1].trim();
    // 替换 #define 常量
    for (const [name, val] of Object.entries(pinDefines)) {
      condition = condition.replace(new RegExp(`\\b${name}\\b`, 'g'), val);
    }
    
    // 提取while体（使用括号深度）
    let bodyCode = '';
    const afterCond = stmt.substring(condMatch.index + condMatch[0].length).trim();
    if (!afterCond.startsWith('{')) {
      // 单行while
      bodyCode = afterCond.replace(/;$/, '');
    } else {
      const braceStart = stmt.indexOf('{', condMatch.index + condMatch[0].length);
      let depth = 0;
      for (let i = braceStart; i < stmt.length; i++) {
        if (stmt[i] === '{') depth++;
        if (stmt[i] === '}') {
          depth--;
          if (depth === 0) {
            bodyCode = stmt.substring(braceStart + 1, i);
            break;
          }
        }
      }
    }
    
    const body = this._parseCodeToInstructions(bodyCode, pinDefines);
    
    console.log(`[编译器] while解析: 条件=${condition}, 循环体=${body.length}条指令`);
    
    return {
      type: 'while',
      condition: condition,
      body: body,
      maxIterations: 10000 // 防止无限循环
    };
  }
  
  // 解析for循环语句
  _parseForBlock(stmt, pinDefines) {
    // 提取 for(...) 中的三部分：init; condition; update
    const forMatch = stmt.match(/^for\s*\(([^;]*);([^;]*);([^)]*)\)\s*\{?/);
    if (!forMatch) {
      console.warn('[编译器] for语法不匹配:', stmt);
      return null;
    }
    
    const init = forMatch[1].trim();
    const condition = forMatch[2].trim();
    const update = forMatch[3].trim();
    
    // 提取循环体
    let bodyCode = '';
    const braceStart = stmt.indexOf('{');
    if (braceStart !== -1) {
      let depth = 0;
      for (let i = braceStart; i < stmt.length; i++) {
        if (stmt[i] === '{') depth++;
        else if (stmt[i] === '}') {
          depth--;
          if (depth === 0) {
            bodyCode = stmt.substring(braceStart + 1, i);
            break;
          }
        }
      }
    }
    
    const body = this._parseCodeToInstructions(bodyCode, pinDefines);
    
    console.log(`[编译器] for解析: init=${init}, 条件=${condition}, update=${update}, 循环体=${body.length}条指令`);
    
    return {
      type: 'for',
      init: init,
      condition: condition,
      update: update,
      body: body,
      maxIterations: 10000
    };
  }
  
  // 分割语句（处理分号、花括号嵌套、if/else块）
  _splitStatements(code) {
    const statements = [];
    let current = '';
    let braceDepth = 0;
    let inString = false;
    let stringChar = '';
    let inIfBlock = false;  // 标记是否在if/else块内
    
    for (let i = 0; i < code.length; i++) {
      const ch = code[i];
      
      // 字符串内处理
      if (inString) {
        current += ch;
        if (ch === stringChar && code[i-1] !== '\\') {
          inString = false;
        }
        continue;
      }
      
      if (ch === '"' || ch === "'") {
        inString = true;
        stringChar = ch;
        current += ch;
        continue;
      }
      
      // 检测控制结构关键字（if/else/while/for）
      if (braceDepth === 0 && !inIfBlock) {
        const rest = code.substring(i);
        if (rest.match(/^if\s*\(/) || rest.match(/^else\s*[\{]/) || rest.match(/^else\s+if\s*\(/) || rest.match(/^while\s*\(/) || rest.match(/^for\s*\(/)) {
          inIfBlock = true;
        }
      }
      
      if (ch === '{') {
        braceDepth++;
        current += ch;
        continue;
      }
      
      if (ch === '}') {
        braceDepth--;
        current += ch;
        // if/else块结束
        if (braceDepth === 0 && inIfBlock) {
          // 检查后面是否还有else
          const rest = code.substring(i + 1).trim();
          if (rest.startsWith('else')) {
            // 还有else部分，继续收集
            continue;
          }
          // if/else块完整了
          statements.push(current.trim());
          current = '';
          inIfBlock = false;
        }
        continue;
      }
      
      // 普通语句（不在if/else块内）
      if (ch === ';' && braceDepth === 0 && !inIfBlock) {
        if (current.trim()) {
          statements.push(current.trim());
        }
        current = '';
        continue;
      }
      
      // 换行符作为语句分隔符（当没有分号时，且不在if/else块内）
      if (ch === '\n' && braceDepth === 0 && !inIfBlock) {
        const trimmed = current.trim();
        // 检查是否是完整的语句
        if (trimmed && !trimmed.endsWith(',') && 
            (trimmed.match(/^(int|float|byte|bool|unsigned|long|short|double|char)\s+\w+/) ||
             trimmed.match(/^\w+\s*=\s*.+/) ||
             trimmed.match(/^\w+\s*(\+\+|--)/) ||
             trimmed.match(/^\w+\s*(\+=|-=|\*=|\/=|%=)/) ||
             trimmed.match(/^\w+\s*\([^)]*\)\s*;?\s*$/))) {
          statements.push(trimmed);
          current = '';
        }
        current += ch;
        continue;
      }
      
      current += ch;
    }
    
    // 处理最后一个语句
    if (current.trim()) {
      statements.push(current.trim());
    }
    
    return statements;
  }
  
  // 解析单个函数调用
  _parseFunctionCall(funcName, args, pinDefines, instructions) {
    if (funcName === 'pinMode') {
      const [pinStr, mode] = args.split(',').map(s => s.trim());
      const pin = pinDefines[pinStr] !== undefined ? pinDefines[pinStr] : parseInt(pinStr);
      instructions.push({ type: 'pinMode', pin, mode });
      console.log(`[编译器] pinMode(${pinStr}=${pin}, ${mode})`);
    }
    else if (funcName === 'digitalWrite') {
      const parts = args.split(',').map(s => s.trim());
      const pinStr = parts[0];
      const valueStr = parts[1];
      const pin = pinDefines[pinStr] !== undefined ? pinDefines[pinStr] : parseInt(pinStr);
      // 支持表达式作为值（如变量引用）
      instructions.push({ type: 'digitalWrite', pin, valueExpr: valueStr, pinStr });
      console.log(`[编译器] digitalWrite(${pinStr}=${pin}, ${valueStr})`);
    }
    else if (funcName === 'digitalRead') {
      const pinStr = args.trim();
      const pin = pinDefines[pinStr] !== undefined ? pinDefines[pinStr] : parseInt(pinStr);
      instructions.push({ type: 'digitalRead', pin, pinStr });
      console.log(`[编译器] digitalRead(${pinStr}=${pin})`);
    }
    else if (funcName === 'analogRead') {
      const pinStr = args.trim();
      const pin = pinDefines[pinStr] !== undefined ? pinDefines[pinStr] : parseInt(pinStr);
      instructions.push({ type: 'analogRead', pin, pinStr });
    }
    else if (funcName === 'analogWrite') {
      const [pinStr, valueStr] = args.split(',').map(s => s.trim());
      const pin = pinDefines[pinStr] !== undefined ? pinDefines[pinStr] : parseInt(pinStr);
      instructions.push({ type: 'analogWrite', pin, valueExpr: valueStr });
    }
    else if (funcName === 'Serial.begin') {
      instructions.push({ type: 'serialBegin', baudExpr: args.trim() });
    }
    else if (funcName === 'Serial.print' || funcName === 'Serial.println') {
      const isLn = funcName === 'Serial.println';
      let content = args.trim();
      // 保留原始表达式，运行时求值
      instructions.push({ type: 'serialPrint', content, newLine: isLn, isExpr: !content.startsWith('"') });
    }
    else if (funcName === 'delay') {
      instructions.push({ type: 'delay', msExpr: args.trim() });
      console.log(`[编译器] delay(${args}ms)`);
    }
    else if (funcName === 'tone') {
      const parts = args.split(',').map(s => s.trim());
      const pinStr = parts[0];
      const pin = pinDefines[pinStr] !== undefined ? pinDefines[pinStr] : parseInt(pinStr);
      instructions.push({ type: 'tone', pin, freqExpr: parts[1], durExpr: parts[2] || '0' });
    }
    else if (funcName === 'noTone') {
      const pinStr = args.trim();
      const pin = pinDefines[pinStr] !== undefined ? pinDefines[pinStr] : parseInt(pinStr);
      instructions.push({ type: 'noTone', pin });
    }
  }

  // 生成完整的HEX程序（包含setup和loop）
  _generateCompleteHex(setupInstructions, loopInstructions) {
    let hex = '';
    let address = 0;
    
    // 生成setup部分的指令
    setupInstructions.forEach(inst => {
      const data = this._generateInstructionHex(inst);
      if (data && data.length > 0) {
        const byteCount = data.length / 2;
        const hexLine = this._formatHexLine(byteCount, address, 0x00, data);
        hex += hexLine + '\n';
        address += byteCount;
      }
    });
    
    // 记录loop开始地址
    this.loopStartAddress = address;
    
    // 生成loop部分的指令
    loopInstructions.forEach(inst => {
      const data = this._generateInstructionHex(inst);
      if (data && data.length > 0) {
        const byteCount = data.length / 2;
        const hexLine = this._formatHexLine(byteCount, address, 0x00, data);
        hex += hexLine + '\n';
        address += byteCount;
      }
    });
    
    // 添加RJMP指令跳回loop开始
    // RJMP offset: 1100 kkkk kkkk kkkk
    // offset = (target - current - 2) / 2
    const rjmpOffset = ((this.loopStartAddress - address - 2) / 2) & 0x0FFF;
    const rjmpOpcode = 0xC000 | rjmpOffset;
    const rjmpHex = rjmpOpcode.toString(16).padStart(4, '0').match(/.{2}/g).reverse().join('');
    hex += this._formatHexLine(2, address, 0x00, rjmpHex) + '\n';
    
    hex += ':00000001FF\n';  // EOF
    
    return hex;
  }

  // 格式化Intel HEX行（包含校验和）
  _formatHexLine(byteCount, address, recordType, data) {
    // 格式: :BBAAAATT[DD...]CC
    const line = byteCount.toString(16).padStart(2, '0') +
                 address.toString(16).padStart(4, '0') +
                 recordType.toString(16).padStart(2, '0') +
                 data;
    
    // 计算校验和
    let checksum = 0;
    for (let i = 0; i < line.length; i += 2) {
      checksum += parseInt(line.substr(i, 2), 16);
    }
    checksum = (~checksum + 1) & 0xFF;
    
    return ':' + line + checksum.toString(16).padStart(2, '0').toUpperCase();
  }

  // 生成单条指令的HEX
  _generateInstructionHex(inst) {
    // 存储指令供执行时使用
    if (!this._instructionList) this._instructionList = [];
    this._instructionList.push(inst);
    
    let hex = '';
    switch (inst.type) {
      case 'pinMode':
        hex = this._generatePinModeHex(inst.pin, inst.mode);
        console.log(`[HEX生成] pinMode(${inst.pin}, ${inst.mode}) -> ${hex}`);
        return hex;
      case 'digitalWrite':
        // 支持新的valueExpr格式
        if (inst.valueExpr) {
          // 值是表达式，生成NOP（运行时由执行引擎处理）
          return '0000';
        }
        hex = this._generateDigitalWriteHex(inst.pin, inst.value);
        console.log(`[HEX生成] digitalWrite(${inst.pin}, ${inst.value}V) -> ${hex}`);
        return hex;
      case 'digitalRead':
        return this._generateDigitalReadHex(inst.pin);
      case 'analogRead':
        return this._generateAnalogReadHex(inst.pin);
      case 'analogWrite':
        return this._generateAnalogWriteHex(inst.pin, inst.valueExpr || inst.value);
      case 'serialBegin':
        return '0000'; // NOP - 串口初始化在外部处理
      case 'serialPrint':
        return '0000'; // NOP - 串口输出在外部处理
      case 'delay':
        return this._generateDelayHex(inst.msExpr || inst.ms);
      case 'tone':
        return this._generateToneHex(inst.pin, inst.freqExpr || inst.frequency);
      case 'noTone':
        return this._generateNoToneHex(inst.pin);
      // 新增：变量操作指令（运行时处理，生成NOP）
      case 'varDeclare':
      case 'varAssign':
      case 'varCompoundAssign':
        return '0000'; // NOP - 变量操作在运行时处理
      // if/else控制结构（运行时处理，生成NOP）
      case 'if':
        // 确保body指令也被添加到instructionList
        if (inst.body) {
          inst.body.forEach(bodyInst => {
            if (!this._instructionList.includes(bodyInst)) {
              this._instructionList.push(bodyInst);
            }
          });
        }
        if (inst.elseBody) {
          inst.elseBody.forEach(bodyInst => {
            if (!this._instructionList.includes(bodyInst)) {
              this._instructionList.push(bodyInst);
            }
          });
        }
        return '0000'; // NOP - if/else在运行时处理
      // while循环（运行时处理，生成NOP）
      case 'while':
        // 确保body指令也被添加到instructionList
        if (inst.body) {
          inst.body.forEach(bodyInst => {
            if (!this._instructionList.includes(bodyInst)) {
              this._instructionList.push(bodyInst);
            }
          });
        }
        return '0000'; // NOP - while在运行时处理
      default:
        return '0000';
    }
  }

  // 生成analogRead HEX
  _generateAnalogReadHex(pin) {
    // ADC引脚映射
    const adcMap = { 'A0': 0, 'A1': 1, 'A2': 2, 'A3': 3, 'A4': 4, 'A5': 5 };
    const adcChannel = adcMap[pin] !== undefined ? adcMap[pin] : (typeof pin === 'string' ? 0 : pin);
    
    // ADMUX = adcChannel (选择ADC通道)
    // ADCSRA |= (1 << ADSC) (开始转换)
    // 返回NOP指令，实际ADC在外部处理
    return '00000000';
  }

  // 生成analogWrite HEX (PWM)
  _generateAnalogWriteHex(pin, value) {
    // PWM引脚: 3, 5, 6, 9, 10, 11
    const portInfo = this._getPortAndBit(pin);
    if (!portInfo) return '00000000';
    
    // 设置DDRx为输出
    // 设置OCR值 (PWM占空比)
    return '00000000';
  }

  // 生成tone HEX
  _generateToneHex(pin, frequency) {
    // 设置定时器产生指定频率的方波
    return '00000000';
  }

  // 生成noTone HEX
  _generateNoToneHex(pin) {
    // 停止定时器输出
    return '00000000';
  }

  // 生成digitalRead HEX - 读取PINx寄存器
  _generateDigitalReadHex(pin) {
    const portInfo = this._getPortAndBit(pin);
    if (!portInfo) return '00000000';
    
    // PINx地址 = PORTx - 1
    const pinAddr = portInfo.portAddr - 1 - 0x20;
    
    // IN Rd, pinAddr: 1011 0RRd dddd AAAA
    const opcode = 0xB000 | (0x18 << 4) | pinAddr;  // 读取到R24
    return opcode.toString(16).padStart(4, '0').match(/.{2}/g).reverse().join('');
  }

  // Arduino引脚到AVR端口的映射
  _getPortAndBit(pin) {
    // Arduino Uno引脚映射
    const pinMap = {
      0:  { port: 'D', bit: 0, ddrAddr: 0x2A, portAddr: 0x2B },
      1:  { port: 'D', bit: 1, ddrAddr: 0x2A, portAddr: 0x2B },
      2:  { port: 'D', bit: 2, ddrAddr: 0x2A, portAddr: 0x2B },
      3:  { port: 'D', bit: 3, ddrAddr: 0x2A, portAddr: 0x2B },
      4:  { port: 'D', bit: 4, ddrAddr: 0x2A, portAddr: 0x2B },
      5:  { port: 'D', bit: 5, ddrAddr: 0x2A, portAddr: 0x2B },
      6:  { port: 'D', bit: 6, ddrAddr: 0x2A, portAddr: 0x2B },
      7:  { port: 'D', bit: 7, ddrAddr: 0x2A, portAddr: 0x2B },
      8:  { port: 'B', bit: 0, ddrAddr: 0x24, portAddr: 0x25 },
      9:  { port: 'B', bit: 1, ddrAddr: 0x24, portAddr: 0x25 },
      10: { port: 'B', bit: 2, ddrAddr: 0x24, portAddr: 0x25 },
      11: { port: 'B', bit: 3, ddrAddr: 0x24, portAddr: 0x25 },
      12: { port: 'B', bit: 4, ddrAddr: 0x24, portAddr: 0x25 },
      13: { port: 'B', bit: 5, ddrAddr: 0x24, portAddr: 0x25 },
      'A0': { port: 'C', bit: 0, ddrAddr: 0x27, portAddr: 0x28 },
      'A1': { port: 'C', bit: 1, ddrAddr: 0x27, portAddr: 0x28 },
      'A2': { port: 'C', bit: 2, ddrAddr: 0x27, portAddr: 0x28 },
      'A3': { port: 'C', bit: 3, ddrAddr: 0x27, portAddr: 0x28 },
      'A4': { port: 'C', bit: 4, ddrAddr: 0x27, portAddr: 0x28 },
      'A5': { port: 'C', bit: 5, ddrAddr: 0x27, portAddr: 0x28 }
    };
    return pinMap[pin] || null;
  }

  // 生成pinMode HEX - 设置DDRx寄存器
  _generatePinModeHex(pin, mode) {
    const portInfo = this._getPortAndBit(pin);
    if (!portInfo) return '00000000';  // NOP x2
    
    // 生成SBI/CBI指令设置DDRx
    // SBI ddrAddr, bit = 设置为输出 (OUTPUT)
    // CBI ddrAddr, bit = 设置为输入 (INPUT/INPUT_PULLUP)
    const ioAddr = portInfo.ddrAddr - 0x20;  // 转换为I/O地址
    const bit = portInfo.bit;
    
    if (mode === 'OUTPUT') {
      // SBI addr, bit: 1001 1010 AAAA Abbb
      const opcode = 0x9A00 | (ioAddr << 3) | bit;
      return opcode.toString(16).padStart(4, '0').match(/.{2}/g).reverse().join('');
    } else {
      // CBI addr, bit: 1001 1000 AAAA Abbb
      const opcode = 0x9800 | (ioAddr << 3) | bit;
      return opcode.toString(16).padStart(4, '0').match(/.{2}/g).reverse().join('');
    }
  }

  // 生成digitalWrite HEX - 设置PORTx寄存器
  _generateDigitalWriteHex(pin, value) {
    const portInfo = this._getPortAndBit(pin);
    if (!portInfo) return '00000000';
    
    const ioAddr = portInfo.portAddr - 0x20;
    const bit = portInfo.bit;
    
    if (value === 5) {  // HIGH
      // SBI portAddr, bit
      const opcode = 0x9A00 | (ioAddr << 3) | bit;
      return opcode.toString(16).padStart(4, '0').match(/.{2}/g).reverse().join('');
    } else {  // LOW
      // CBI portAddr, bit
      const opcode = 0x9800 | (ioAddr << 3) | bit;
      return opcode.toString(16).padStart(4, '0').match(/.{2}/g).reverse().join('');
    }
  }

  // 生成delay HEX - 创建一个简单的循环延时
  _generateDelayHex(ms) {
    // 支持字符串表达式（如变量引用）
    if (typeof ms === 'string') {
      ms = parseInt(ms) || 1000;  // 默认1000ms
    }
    // 优化：使用较少的指令实现延时
    // 对于仿真，我们使用简化的延时循环
    // 16MHz下，1ms约需要16000个周期，但为了仿真效率，我们使用更少的循环
    
    // 根据延时时间调整循环次数
    // 100ms以下：使用较少循环
    // 100ms以上：使用更多循环
    let cycles;
    if (ms <= 100) {
      cycles = ms * 10;  // 约1000次循环
    } else if (ms <= 500) {
      cycles = ms * 5;   // 约2500次循环
    } else {
      cycles = Math.min(ms * 2, 65535);  // 限制最大循环次数
    }
    
    // 生成 LDI R24, low(cycles)
    const lowK = cycles & 0xFF;
    const highK = (cycles >> 8) & 0xF;
    
    let hex = '';
    
    // LDI R24, low(cycles)
    let opcode = 0xE000 | (highK << 4) | 0x8 | (lowK & 0x0F);
    hex += opcode.toString(16).padStart(4, '0').match(/.{2}/g).reverse().join('');
    
    // LDI R25, high(cycles)
    opcode = 0xE000 | ((lowK >> 4) << 4) | 0x9 | ((cycles >> 12) & 0x0F);
    hex += opcode.toString(16).padStart(4, '0').match(/.{2}/g).reverse().join('');
    
    // DEC R24
    opcode = 0x940A | (0x18 << 4);
    hex += opcode.toString(16).padStart(4, '0').match(/.{2}/g).reverse().join('');
    
    // BRNE -2 (branch if not equal, jump back to DEC)
    opcode = 0xF4FE;
    hex += opcode.toString(16).padStart(4, '0').match(/.{2}/g).reverse().join('');
    
    return hex;
  }

  // 处理引脚变化
  _handlePinChange(pinName, voltage) {
    // 遍历所有连线，找到连接到该引脚的元件
    this.app.connTool.wires.forEach(wire => {
      const fromObj = this.app.engine.findObj(wire.from.objId);
      const toObj = this.app.engine.findObj(wire.to.objId);
      
      if (!fromObj || !toObj) return;
      
      const fromPin = fromObj.pins.find(p => p.id === wire.from.pinId);
      const toPin = toObj.pins.find(p => p.id === wire.to.pinId);
      
      if (!fromPin || !toPin) return;
      
      // 检查是否是开发板引脚
      const board = this.app.engine.boards[0];
      if (fromObj.id === board.id && fromPin.name === pinName) {
        // 更新元件引脚状态
        this._updateComponentPin(toObj, toPin, voltage);
      } else if (toObj.id === board.id && toPin.name === pinName) {
        this._updateComponentPin(fromObj, fromPin, voltage);
      }
    });
  }

  // 更新元件引脚状态
  _updateComponentPin(component, pin, voltage) {
    const stateKey = component.id;
    if (!this.componentStates.has(stateKey)) {
      this.componentStates.set(stateKey, {});
    }
    
    const state = this.componentStates.get(stateKey);
    state[pin.id] = voltage;
  }

  // 评估所有元件状态（带脏刷新优化）
  _evaluateComponents() {
    const board = this.app.engine.boards[0];
    if (!board) return;
    
    this.app.engine.components.forEach(comp => {
      const model = this.behaviorModels.getModel(comp.type);
      if (!model) return;
      
      // 收集元件引脚状态
      const pinStates = {};
      comp.pins.forEach(pin => {
        // 查找连接的开发板引脚
        const wire = this.app.connTool.wires.find(w => {
          const fromObj = this.app.engine.findObj(w.from.objId);
          const toObj = this.app.engine.findObj(w.to.objId);
          return (fromObj?.id === comp.id && w.from.pinId === pin.id) ||
                 (toObj?.id === comp.id && w.to.pinId === pin.id);
        });
        
        if (wire) {
          const boardPin = wire.from.objId === board.id ? 
            board.pins.find(p => p.id === wire.from.pinId) :
            board.pins.find(p => p.id === wire.to.pinId);
          
          if (boardPin) {
            const pinState = this.simulator.getPinState(boardPin.name);
            pinStates[pin.id] = pinState !== undefined ? pinState : 0;
          }
        } else {
          pinStates[pin.id] = this.componentStates.get(comp.id)?.[pin.id] || 0;
        }
      });
      
      // 评估元件状态
      const state = model.evaluate(pinStates);
      
      // 脏刷新优化：只在状态变化时更新UI
      const lastState = this.componentStates.get(comp.id + '_lastState');
      const stateStr = JSON.stringify(state);
      
      if (lastState !== stateStr) {
        // 状态发生变化，更新视觉
        const element = comp._dom;
        model.updateVisual(element, state);
        
        // 更新simStatusManager中的状态显示
        this.app.simStatusManager.updateComponentStatus(comp.id, state);
        
        // 缓存状态
        this.componentStates.set(comp.id + '_lastState', stateStr);
      }
    });
  }

  // 清除元件视觉状态
  _clearComponentVisuals() {
    this.app.engine.components.forEach(comp => {
      const element = comp._dom;
      if (!element) return;
      
      element.classList.remove('sim-led-on', 'sim-buzzer-active', 'sim-motor-running', 'sim-on');
      
      const body = element.querySelector('.hw-comp-body');
      if (body) {
        body.style.fill = '';
        body.style.stroke = '';
      }
    });
  }
  
  // 设置按钮交互
  _setupButtonInteraction() {
    // 保存原来的回调
    this._originalOnButtonPress = this.app.simStatusManager.onButtonPress;
    
    // 设置新的回调，通过SimStatusManager统一处理
    this.app.simStatusManager.onButtonPress = (compId, pressed) => {
      if (!this.isRunning) return;
      
      // 找到按钮元件
      const comp = this.app.engine.findObj(compId);
      if (!comp || (comp.type !== 'button' && comp.type !== 'switch')) return;
      
      // 找到按钮连接的开发板引脚
      const board = this.app.engine.boards[0];
      if (!board) return;
      
      let targetPin = null;
      
      comp.pins.forEach(pin => {
        const wire = this.app.connTool.wires.find(w => {
          const fromObj = this.app.engine.findObj(w.from.objId);
          const toObj = this.app.engine.findObj(w.to.objId);
          return (fromObj?.id === compId && w.from.pinId === pin.id) ||
                 (toObj?.id === compId && w.to.pinId === pin.id);
        });
        
        if (wire) {
          const boardPin = wire.from.objId === board.id ? 
            board.pins.find(p => p.id === wire.from.pinId) :
            board.pins.find(p => p.id === wire.to.pinId);
          
          if (boardPin) {
            targetPin = boardPin;
          }
        }
      });
      
      if (!targetPin) return;
      
      const pinName = targetPin.name;
      
      // pressed=true → HIGH(5V)，pressed=false → LOW(0V)
      this.simulator.setExternalPinState(pinName, pressed ? 5 : 0);
      
      console.log(`[按钮] ${compId} ${pressed ? '按下' : '释放'} -> ${pinName} = ${pressed ? '5V' : '0V'}`);
      
      // 调用原来的回调（如果有）
      if (this._originalOnButtonPress) {
        this._originalOnButtonPress(compId, pressed);
      }
    };
    
    console.log('[按钮交互] 已设置按钮交互回调');
  }
  
  // 清除按钮交互
  _cleanupButtonInteraction() {
    // 恢复原来的回调
    if (this._originalOnButtonPress) {
      this.app.simStatusManager.onButtonPress = this._originalOnButtonPress;
      this._originalOnButtonPress = null;
    }
  }
  
  /**
   * 设置仿真运行状态，禁用/启用编辑按钮
   * @param {boolean} running - 是否正在运行
   */
  _setSimRunning(running) {
    const disabled = running;
    
    // 禁用/启用AI生成按钮
    const btnGenAI = document.getElementById('btn-gen-ai');
    if (btnGenAI) btnGenAI.disabled = disabled;
    
    // 禁用/启用清空画布按钮
    const btnClearAll = document.getElementById('btn-clear-all');
    if (btnClearAll) btnClearAll.disabled = disabled;
    
    // 禁用/启用其他编辑相关按钮
    const editButtons = ['btn-undo', 'btn-redo', 'btn-delete'];
    editButtons.forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = disabled;
    });
    
    // 添加/移除禁用样式
    document.querySelectorAll('.btn-ghost, .btn-primary').forEach(btn => {
      if (btn.disabled) {
        btn.style.opacity = '0.5';
        btn.style.cursor = 'not-allowed';
      } else {
        btn.style.opacity = '';
        btn.style.cursor = '';
      }
    });
  }

  // 更新时间显示
  _updateTimeDisplay() {
    const now = performance.now();
    if (now - this._lastTimeUpdate < 100) return; // 100ms频率限制
    this._lastTimeUpdate = now;
    
    // simulationTime 单位是毫秒
    const totalMs = Math.floor(this.simulationTime);
    const us = Math.floor((this.simulationTime % 1) * 1000);  // 微秒
    const ms = totalMs % 1000;  // 毫秒
    const totalSeconds = Math.floor(totalMs / 1000);
    const secs = totalSeconds % 60;
    const minutes = Math.floor(totalSeconds / 60);
    
    // 格式: MM:SS:mmm.μμμ (分:秒:毫秒.微秒)
    this.elements.simTime.textContent = 
      `${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}:${ms.toString().padStart(3, '0')}.${us.toString().padStart(3, '0')}`;
  }

  // 更新指示器
  _updateIndicators() {
    const now = performance.now();
    if (now - this._lastIndicatorUpdate < 100) return; // 100ms频率限制
    this._lastIndicatorUpdate = now;
    
    this.elements.simPC.textContent = '0x' + this.simulator.pc.toString(16).padStart(4, '0').toUpperCase();
  }

  // 更新UI状态
  _updateUIState() {
    const stateEl = this.elements.simState;
    const stateDot = stateEl.querySelector('.dot');
    const stateText = stateEl.querySelector('.state-text');
    
    stateEl.className = 'sim-state';
    
    if (!this.isRunning) {
      stateEl.classList.add('stopped');
      stateText.textContent = '已停止';
    } else if (this.isPaused) {
      stateEl.classList.add('paused');
      stateText.textContent = '已暂停';
    } else {
      stateEl.classList.add('running');
      stateText.textContent = '运行中';
    }
  }
}

/* ============================================================
 * 仿真模块初始化 - 扩展AppController
 * ============================================================ */
// 在AppController初始化时创建仿真控制器
const originalInit = AppController.prototype._init;
AppController.prototype._init = function() {
  // 调用原始初始化
  originalInit.call(this);
  
  // 创建仿真控制器
  this.simulationController = new SimulationController(this);
};

/* ============================================================
 * 启动
 * ============================================================ */
window.addEventListener('DOMContentLoaded', () => {
  window.app = new AppController();
  // 恢复上次保存的代码
  try {
    const savedCode = localStorage.getItem('hw_saved_code');
    const savedTime = localStorage.getItem('hw_saved_code_time');
    if (savedCode && savedCode.trim()) {
      const codeEl = document.getElementById('code-output');
      if (codeEl && !codeEl.value.trim()) {
        codeEl.value = savedCode;
        codeEl.className = 'code-box';
        window.app._savedCodeSnapshot = savedCode;
        window.app._codeDirty = false;
        if (savedTime) console.log(`[代码恢复] 已恢复上次保存的代码（${savedTime}）`);
      }
    }
  } catch (e) { /* 忽略恢复失败 */ }
});
