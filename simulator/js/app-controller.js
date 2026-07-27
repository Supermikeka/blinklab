/* ============================================================
 * 应用主入口：AppController
 * ============================================================
 * 负责：
 *   1. 实例化底层模块（画布引擎、连线工具、硬件库、题库）
 *   2. 注入 code_gen.html 风格元件库
 *   3. 模式切换（学习者 / 讲师）实时显隐面板
 *   4. AI 配置弹窗 + 所有按钮事件绑定
 *   5. AI 业务调用（接线 / 代码 / NL / 批改）全部走 AIAdapter
 * ============================================================ */
class AppController {
  constructor() {
    /* ---- 底层模块（保留原架构） ---- */
    this.storage  = window.hardwareStorage;
    this.hwLib    = new HardwareLibrary(this.storage);
    this.engine   = new CanvasEngine(document.getElementById('main-canvas'), { snapEnabled: true });
    this.connTool = new ConnectionTool(this.engine, this.storage);

    /* ---- AI 适配层（新增，唯一智能入口） ---- */
    this.aiConfig  = new AIConfig();
    this.aiAdapter = new AIAdapter(this.aiConfig);
    this.aiStatus  = new AIStatusUI(this.aiConfig);

    /* ---- 仿真状态管理（新增） ---- */
    this.simStatusManager = new SimulationStatusManager();
    this.simStatusManager.onButtonPress = (compId, pressed) => {
      this._handleButtonPress(compId, pressed);
    };

    /* ---- 串口监视器（新增） ---- */
    this.serialMonitor = new SerialMonitor();

    /* ---- 状态 ---- */
    this.currentPlatform = 'arduino_uno';  // 当前开发板类型

    /* ---- code_gen.html 风格元件库（直接内置，离线可用） ---- */
    this.componentLib = this._builtinComponentLib();

    this._init();
  }

  /* ============ 初始化元件仿真状态 ============ */
  _initComponentSimStatus() {
    // 延迟执行，确保DOM已完全渲染
    setTimeout(() => {
      this.engine.components.forEach(comp => {
        this.simStatusManager.initComponentStatus(comp);
      });
    }, 100);
  }

  /* ============ 处理按钮按下事件 ============ */
  _handleButtonPress(componentId, pressed) {
    // 更新仿真器中的按钮状态
    if (this.simulationController && this.simulationController.isRunning) {
      const comp = this.engine.findObj(componentId);
      if (comp) {
        // 查找按钮连接的引脚
        const wires = this.connTool.wires;
        wires.forEach(wire => {
          const fromObj = this.engine.findObj(wire.from.objId);
          const toObj = this.engine.findObj(wire.to.objId);
          
          if (fromObj && fromObj.id === componentId) {
            // 按钮连接到开发板
            const boardPin = toObj.pins.find(p => p.id === wire.to.pinId);
            if (boardPin) {
              this.simulationController.simulator.setExternalPinState(
                boardPin.name, 
                pressed ? 5 : 0  // 按钮按下时HIGH(5V)，释放时LOW(0V)
              );
            }
          } else if (toObj && toObj.id === componentId) {
            const boardPin = fromObj.pins.find(p => p.id === wire.from.pinId);
            if (boardPin) {
              this.simulationController.simulator.setExternalPinState(
                boardPin.name, 
                pressed ? 5 : 0
              );
            }
          }
        });
      }
    }
  }

  /* ============ 初始化 ============ */
  _init() {
    this._renderComponentGrid();
    // 初始化时自动添加默认开发板（Arduino Uno）
    this._switchBoard('arduino_uno');
    this._bindCanvasTools();
    this._bindAITools();
    this._bindAIConfigModal();
    this._bindRightTabs();
    this._bindCanvasInteraction();
    this._initContextMenuActions();
    this._bindKeyboard();
    this._bindPanelDividers();
    this._bindThemeToggle();       // 主题切换
    this._bindNotes();             // 笔记自动保存
    this._bindProjectHistory();    // 保存工程 / 历史工程
    // 触发首次视口刷新
    this.engine.render();
    // 应用已保存的主题
    this._applyTheme(this._loadTheme());
    // 初始化元件仿真状态显示
    this._initComponentSimStatus();
  }

  /* ============ 真实硬件引脚元件库（按实物引脚定义） ============ */
  _builtinComponentLib() {
    const comps = [];
    const PIN_OUT = 4;

    // 引脚生成器：返回函数可适配不同元件尺寸
    const makePins = (W, H) => ({
      left:  (id, label, type, idx, total) => ({
        id, name: label, type, side: 'left',
        x: -PIN_OUT, y: Math.round(H * (idx + 1) / (total + 1))
      }),
      right: (id, label, type, idx, total) => ({
        id, name: label, type, side: 'right',
        x: W + PIN_OUT, y: Math.round(H * (idx + 1) / (total + 1))
      })
    });

    // LED: Anode(信号左) / Cathode(GND左)
    { const W=80, H=55, P=makePins(W,H);
    comps.push({ type:'led', name:'LED', icon:'💡', width:W, height:H, alias:['发光二极管','灯'], pins:[
      P.left('anode','Anode','digital',0,2), P.left('cathode','Cathode','ground',1,2)
    ]}); }

    // 按钮: VCC/Signal/GND (右侧)
    { const W=80, H=55, P=makePins(W,H);
    comps.push({ type:'button', name:'按钮', icon:'🔘', width:W, height:H, alias:['按键','button'], pins:[
      P.right('gnd','GND','ground',0,3), P.right('signal','Signal','digital',1,3), P.right('vcc','VCC','power',2,3)
    ]}); }

    // 开关: VCC/Signal/GND (右侧)
    { const W=80, H=55, P=makePins(W,H);
    comps.push({ type:'switch', name:'开关', icon:'⏻', width:W, height:H, alias:['拨动开关','toggle','switch'], pins:[
      P.right('gnd','GND','ground',0,3), P.right('signal','Signal','digital',1,3), P.right('vcc','VCC','power',2,3)
    ]}); }

    // 蜂鸣器: VCC/SIG/GND (左侧)
    { const W=80, H=55, P=makePins(W,H);
    comps.push({ type:'buzzer', name:'蜂鸣器', icon:'🔊', width:W, height:H, alias:['蜂鸣','声响','buzzer'], pins:[
      P.left('vcc','VCC','power',0,3), P.left('sig','SIG','digital',1,3), P.left('gnd','GND','ground',2,3)
    ]}); }

    // 直流电机: IN1/IN2 (左侧)
    { const W=80, H=55, P=makePins(W,H);
    comps.push({ type:'motor', name:'直流电机', icon:'🔄', width:W, height:H, alias:['电机','马达','motor'], pins:[
      P.left('in1','IN1','digital',0,2), P.left('in2','IN2','digital',1,2)
    ]}); }

    return comps;
  }

  /* 渲染左侧元件库网格（code_gen.html 风格） */
  _renderComponentGrid() {
    const grid = document.getElementById('component-grid');
    if (!grid) return;
    grid.innerHTML = '';
    this.componentLib.forEach(c => {
      const item = document.createElement('div');
      item.className = 'component-item';
      item.draggable = true;
      item.dataset.type = 'component';
      item.dataset.compType = c.type;
      item.innerHTML = `<span class="ci-icon">${this._compIcon(c.type)}</span><span>${c.name}</span>`;
      item.addEventListener('click', () => this._addComponentToCanvas(c.type));
      item.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'component', type: c.type }));
      });
      grid.appendChild(item);
    });
  }

  /* 元件图标（emoji 简易占位，避免依赖外部图标库） */
  _compIcon(type) {
    const map = {
      led:'💡', button:'🔘', switch:'⏻', buzzer:'🔊', motor:'🔄'
    };
    return map[type] || '🔧';
  }

  /* 添加元件到画布 */
  _addComponentToCanvas(type) {
    const def = this.componentLib.find(c => c.type === type);
    if (!def) return;
    const offset = this.engine.components.length * 30;
    const comp = this.engine.addComponent({
      type: def.type,
      name: def.name,
      icon: def.icon,
      width: def.width,
      height: def.height,
      pins: def.pins.map(p => ({ ...p })),
      x: 240 + offset,
      y: 80 + (offset % 120)
    });
    
    // 初始化元件仿真状态显示
    if (comp) {
      this.simStatusManager.initComponentStatus(comp);
    }
    
    globalUtils.success(`已添加 ${def.name}`);
  }

  /* 根据类型生成默认开发板（内置引脚定义，离线可用） */
  _genDefaultBoard(type) {
    const map = {
      arduino_uno:  { name:'Arduino Uno R3', sub:'单片机', w:280, h:200, pins:this._arduinoPins() },
      arduino_nano: { name:'Arduino Nano',    sub:'单片机', w:200, h:140, pins:this._nanoPins() },
      esp32:        { name:'ESP32 DevKit',    sub:'WiFi MCU', w:280, h:200, pins:this._esp32Pins() },
    };
    const m = map[type] || map.arduino_uno;
    const OFFSET = 4;
    return {
      type, name: m.name, subtitle: m.sub, width: m.w, height: m.h,
      x: 60, y: 60,
      info: { model: m.name },
      peripherals: {},
      pins: m.pins.map(p => ({
        ...p,
        x: p.side === 'left' ? -OFFSET : (p.side === 'right' ? m.w + OFFSET : p.x)
      }))
    };
  }

  /* Arduino Uno R3 引脚排布（参考实物：左侧数字IO+电源，右侧模拟+电源） */
  _arduinoPins() {
    const pins = [];
    const W = 280, H = 200;
    // 左侧引脚：D0~D13 + 电源，从上到下排列
    const leftPins = [
      { id:'d13', name:'D13', type:'digital' },
      { id:'d12', name:'D12', type:'digital' },
      { id:'d11', name:'D11', type:'digital' },
      { id:'d10', name:'D10', type:'digital' },
      { id:'d9',  name:'D9',  type:'digital' },
      { id:'d8',  name:'D8',  type:'digital' },
      { id:'d7',  name:'D7',  type:'digital' },
      { id:'d6',  name:'D6',  type:'digital' },
      { id:'d5',  name:'D5',  type:'digital' },
      { id:'d4',  name:'D4',  type:'digital' },
      { id:'d3',  name:'D3',  type:'digital' },
      { id:'d2',  name:'D2',  type:'digital' },
      { id:'gnd1',name:'GND', type:'ground' },
      { id:'5v',  name:'5V',  type:'power' },
    ];
    leftPins.forEach((p, i) => {
      pins.push({ id:p.id, name:p.name, type:p.type, side:'left', x:0, y: 20 + i * 12 });
    });
    // 右侧引脚：A0~A5 + 电源
    const rightPins = [
      { id:'a5', name:'A5', type:'analog' },
      { id:'a4', name:'A4', type:'analog' },
      { id:'a3', name:'A3', type:'analog' },
      { id:'a2', name:'A2', type:'analog' },
      { id:'a1', name:'A1', type:'analog' },
      { id:'a0', name:'A0', type:'analog' },
      { id:'33v',name:'3.3V', type:'power' },
      { id:'gnd2',name:'GND', type:'ground' },
    ];
    rightPins.forEach((p, i) => {
      pins.push({ id:p.id, name:p.name, type:p.type, side:'right', x:W, y: 20 + i * 12 });
    });
    return pins;
  }

  _nanoPins() {
    const pins = [];
    const W = 200, H = 140;
    const leftPins = [
      { id:'d13', name:'D13', type:'digital' },
      { id:'d12', name:'D12', type:'digital' },
      { id:'d11', name:'D11', type:'digital' },
      { id:'d10', name:'D10', type:'digital' },
      { id:'d9',  name:'D9',  type:'digital' },
      { id:'d8',  name:'D8',  type:'digital' },
      { id:'d7',  name:'D7',  type:'digital' },
      { id:'d6',  name:'D6',  type:'digital' },
      { id:'gnd', name:'GND', type:'ground' },
      { id:'5v',  name:'5V',  type:'power' },
    ];
    leftPins.forEach((p, i) => pins.push({ id:p.id, name:p.name, type:p.type, side:'left', x:0, y:15+i*11 }));
    const rightPins = [
      { id:'a7', name:'A7', type:'analog' },
      { id:'a6', name:'A6', type:'analog' },
      { id:'a5', name:'A5', type:'analog' },
      { id:'a4', name:'A4', type:'analog' },
      { id:'a3', name:'A3', type:'analog' },
      { id:'a2', name:'A2', type:'analog' },
      { id:'a1', name:'A1', type:'analog' },
      { id:'a0', name:'A0', type:'analog' },
    ];
    rightPins.forEach((p, i) => pins.push({ id:p.id, name:p.name, type:p.type, side:'right', x:W, y:15+i*11 }));
    return pins;
  }

  _esp32Pins() {
    const pins = [];
    const W = 280, H = 200;
    const leftPins = [
      { id:'33v',name:'3.3V',type:'power'},
      { id:'en', name:'EN',  type:'digital'},
      { id:'gp34',name:'34', type:'analog'},
      { id:'gp35',name:'35', type:'analog'},
      { id:'gp36',name:'36', type:'analog'},
      { id:'gp39',name:'39', type:'analog'},
      { id:'gp26',name:'26', type:'digital'},
      { id:'gp25',name:'25', type:'digital'},
      { id:'gp33',name:'33', type:'digital'},
      { id:'gp32',name:'32', type:'digital'},
      { id:'gp27',name:'27', type:'digital'},
      { id:'gp14',name:'14', type:'digital'},
      { id:'gnd1',name:'GND',type:'ground'},
    ];
    leftPins.forEach((p, i) => pins.push({ id:p.id, name:p.name, type:p.type, side:'left', x:0, y:18+i*12 }));
    const rightPins = [
      { id:'vin', name:'VIN',type:'power'},
      { id:'gnd2',name:'GND',type:'ground'},
      { id:'gp23',name:'23', type:'digital'},
      { id:'gp22',name:'22', type:'digital'},
      { id:'gp1', name:'1',  type:'digital'},
      { id:'gp3', name:'3',  type:'digital'},
      { id:'gp21',name:'21', type:'i2c'},
      { id:'gp19',name:'19', type:'digital'},
      { id:'gp18',name:'18', type:'digital'},
      { id:'gp5', name:'5',  type:'digital'},
      { id:'gp17',name:'17', type:'digital'},
      { id:'gp16',name:'16', type:'digital'},
      { id:'gp4', name:'4',  type:'digital'},
    ];
    rightPins.forEach((p, i) => pins.push({ id:p.id, name:p.name, type:p.type, side:'right', x:W, y:18+i*12 }));
    return pins;
  }

  /* ============ 画布工具按钮 ============ */
  _bindCanvasTools() {
    document.getElementById('btn-undo').addEventListener('click', () => this.engine.undo());
    document.getElementById('btn-redo').addEventListener('click', () => this.engine.redo());
    document.getElementById('btn-delete').addEventListener('click', () => {
      if (this.engine.selected) {
        const name = this.engine.selected.name || '对象';
        this.engine.deleteObject(this.engine.selected);
        globalUtils.success(`已删除 ${name}`);
      } else if (this.connTool.selectedWire) {
        this.connTool.removeWire(this.connTool.selectedWire.id);
        globalUtils.success('已删除连线');
      } else {
        globalUtils.warning('请先选中要删除的元件或连线');
      }
    });
    // 一键清除所有元件和连线（含确认对话框）
    document.getElementById('btn-clear-all').addEventListener('click', () => {
      const hasContent = this.engine.boards.length || this.engine.components.length || this.connTool.wires.length;
      if (!hasContent) {
        return globalUtils.info('画布已为空');
      }
      const parts = [];
      if (this.engine.boards.length) parts.push(`${this.engine.boards.length} 个开发板`);
      if (this.engine.components.length) parts.push(`${this.engine.components.length} 个元件`);
      if (this.connTool.wires.length) parts.push(`${this.connTool.wires.length} 条连线`);
      if (confirm(`将清除画布上的：\n${parts.map(p => '  • ' + p).join('\n')}\n\n确定继续？`)) {
        this._clearAll();
      }
    });
    document.getElementById('btn-snap').addEventListener('click', (e) => {
      this.engine.snapEnabled = !this.engine.snapEnabled;
      e.currentTarget.classList.toggle('active', this.engine.snapEnabled);
      globalUtils.info(`网格吸附 ${this.engine.snapEnabled ? '开启' : '关闭'}`);
    });
    document.getElementById('btn-fit').addEventListener('click', () => {
      this.engine.resetView();
      globalUtils.info('已重置视图');
    });
    document.getElementById('btn-validate').addEventListener('click', () => this._runValidation());
    document.getElementById('btn-export').addEventListener('click', () => this._exportProject());
  }

  /* ============ AI 工具按钮 ============ */
  _bindAITools() {
    document.getElementById('btn-gen-ai').addEventListener('click', () => this._actionAIGenerate());
    document.getElementById('agent-cancel').addEventListener('click', () => {
      if (this._activeRunner) {
        this._activeRunner.cancel();
        this._addChatMsg('warning', '🛑', '正在取消 Agent...');
      }
    });
    // 新建对话按钮
    document.getElementById('btn-new-chat').addEventListener('click', () => this._startNewChat());
    // 输入框回车发送（Shift+Enter换行）
    const inputEl = document.getElementById('requirement-input');
    if (inputEl) {
      inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          this._actionAIGenerate();
        }
      });
    }
    document.getElementById('btn-copy-code').addEventListener('click', () => {
      const el = document.getElementById('code-output');
      if (el.className.includes('empty') || !el.value.trim()) return globalUtils.warning('暂无代码可复制');
      navigator.clipboard.writeText(el.value).then(() => globalUtils.success('代码已复制'));
    });
    // 清空代码按钮
    document.getElementById('btn-clear-code').addEventListener('click', () => {
      const el = document.getElementById('code-output');
      el.value = '';
      el.className = 'code-box empty';
      el.focus();
      // 同时清除 localStorage 中保存的代码，防止刷新页面后恢复
      try {
        localStorage.removeItem('hw_saved_code');
        localStorage.removeItem('hw_saved_code_time');
        this._savedCodeSnapshot = '';
        this._codeDirty = false;
      } catch (e) { /* 忽略清除失败 */ }
    });
    // 代码输入框：输入时移除empty样式
    document.getElementById('code-output').addEventListener('input', (e) => {
      if (e.target.value.trim()) {
        e.target.className = 'code-box';
      } else {
        e.target.className = 'code-box empty';
      }
    });
    // 支持Tab键缩进
    document.getElementById('code-output').addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = e.target.selectionStart;
        const end = e.target.selectionEnd;
        e.target.value = e.target.value.substring(0, start) + '  ' + e.target.value.substring(end);
        e.target.selectionStart = e.target.selectionEnd = start + 2;
      }
    });

    // === 代码保存功能 ===
    // 已保存的代码快照（用于修改检测）
    this._savedCodeSnapshot = '';
    this._codeDirty = false;
    const codeOutput = document.getElementById('code-output');
    const dirtyBadge = document.getElementById('code-modified-badge');

    // 输入时检测修改
    codeOutput.addEventListener('input', () => {
      const currentCode = codeOutput.value;
      this._codeDirty = currentCode !== this._savedCodeSnapshot;
      dirtyBadge.style.display = this._codeDirty ? '' : 'none';
    });

    // 保存按钮
    document.getElementById('btn-save-code').addEventListener('click', () => {
      this._saveCode();
    });

    // Ctrl+S 快捷键保存
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        this._saveCode();
      }
    });

    // 开发板型号切换：使用 click 而非 change，确保重复选择同一型号也能触发
    const mcuSelect = document.getElementById('mcu-select');
    mcuSelect.addEventListener('change', (e) => {
      this._switchBoard(e.target.value);
    });
    // 当画布上无板子时，重置下拉框为空，使重复选择同一型号也能触发 change
    mcuSelect.addEventListener('mousedown', () => {
      if (this.engine.boards.length === 0) {
        mcuSelect.value = '';
      }
    });
  }

  /* 切换开发板：移除旧板子 + 旧连线，保留元件，添加新板子 */
  _switchBoard(type) {
    // 清除所有现有板子
    [...this.engine.boards].forEach(b => this.engine.deleteObject(b));
    // 清除所有连线（板子没了，线也无意义）
    this.connTool.clearAll();
    this.engine.wireLayer.innerHTML = '';
    // 选择"无"时只清除，不添加新板子
    if (!type) {
      this.currentPlatform = '';
      document.getElementById('status-platform').textContent = '未选择';
      globalUtils.info('已移除开发板');
      return;
    }
    // 添加新板子
    this.currentPlatform = type;
    const board = this._genDefaultBoard(type);
    this.engine.addBoard(board);
    document.getElementById('status-platform').textContent = board.name;
    // 同步下拉框（防止程序化切换时不同步）
    document.getElementById('mcu-select').value = type;
    globalUtils.success(`已切换到 ${board.name}`);
  }

  /* ============ AI 配置弹窗 ============ */
  _bindAIConfigModal() {
    document.getElementById('btn-ai-config').addEventListener('click', () => this._openAIConfig());
    document.getElementById('ai-status-tag').addEventListener('click', () => this._openAIConfig());
    document.querySelectorAll('[data-close]').forEach(el => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-close');
        document.getElementById(id).classList.remove('show');
      });
    });
    document.getElementById('cfg-save').addEventListener('click', () => this._saveAIConfig());
    document.getElementById('cfg-test').addEventListener('click', () => this._testAIConfig());
    document.getElementById('cfg-clear').addEventListener('click', () => this._clearAIConfigForm());
    document.getElementById('cfg-add-model').addEventListener('click', () => this._addCfgModelInput(''));
    document.getElementById('cfg-provider').addEventListener('change', (e) => this._onCfgProviderChange(e));
    // 模型输入实时更新结果区
    document.getElementById('cfg-model-list').addEventListener('input', (e) => {
      if (e.target.classList.contains('cfg-model-input')) this._renderCfgModelResults();
    });
    // Header Key/Model 选择器
    document.getElementById('header-key-select').addEventListener('change', (e) => {
      if (this._aiBusy) return;
      this.aiConfig.activateConfig(e.target.value);
    });
    document.getElementById('header-model-select').addEventListener('change', (e) => {
      if (this._aiBusy) return;
      const cfg = this.aiConfig.getConfig();
      if (cfg) this.aiConfig.setActiveModel(cfg.id, e.target.value);
    });
    // 默认填表
    this._loadAIConfigForm();
    this._renderCfgList();
  }
  _openAIConfig() {
    this._loadAIConfigForm();
    this._renderCfgList();
    document.getElementById('ai-config-modal').classList.add('show');
  }
  _onCfgProviderChange(e) {
    const defaults = {
      openai:    { baseUrl: 'https://api.openai.com/v1',    defaultModel: 'gpt-3.5-turbo' },
      deepseek:  { baseUrl: 'https://api.deepseek.com/v1',  defaultModel: 'deepseek-chat' },
      anthropic: { baseUrl: 'https://api.anthropic.com/v1', defaultModel: 'claude-3-5-sonnet-20241022' },
      mimo:      { baseUrl: 'https://token-plan-cn.xiaomimimo.com/v1', defaultModel: 'mimo-v2.5' },
      custom:    { baseUrl: '', defaultModel: '' }
    };
    const d = defaults[e.target.value] || defaults.custom;
    document.getElementById('cfg-baseurl').value = d.baseUrl;
    const models = this._getCfgModels();
    if (models.length === 0 && d.defaultModel) this._setCfgModels([d.defaultModel]);
  }

  /* 模型输入管理 */
  _addCfgModelInput(value) {
    const list = document.getElementById('cfg-model-list');
    const row = document.createElement('div');
    row.className = 'model-row';
    row.innerHTML = `<input type="text" class="cfg-model-input" placeholder="例如：gpt-3.5-turbo" value="${this._escAttr(value || '')}" /><button type="button" class="btn-del-model">×</button>`;
    row.querySelector('.btn-del-model').addEventListener('click', () => {
      const rows = list.querySelectorAll('.model-row');
      if (rows.length <= 1) { row.querySelector('input').value = ''; }
      else row.remove();
      this._renderCfgModelResults();
    });
    list.appendChild(row);
  }
  _getCfgModels() {
    return Array.from(document.querySelectorAll('#cfg-model-list .cfg-model-input'))
      .map(i => i.value.trim()).filter(v => v);
  }
  _setCfgModels(models) {
    const list = document.getElementById('cfg-model-list');
    list.innerHTML = '';
    if (!models || models.length === 0) this._addCfgModelInput('');
    else models.forEach(m => this._addCfgModelInput(m));
  }
  _renderCfgModelResults() {
    const models = this._getCfgModels();
    const el = document.getElementById('cfg-model-results');
    if (models.length === 0 || Object.keys(this._cfgModelResults || {}).length === 0) {
      el.classList.remove('show');
      el.innerHTML = '';
      return;
    }
    el.classList.add('show');
    el.innerHTML = models.map(m => {
      const r = (this._cfgModelResults || {})[m];
      let icon, cls, status;
      if (r === undefined) { icon = '○'; cls = ''; status = '未测试'; }
      else if (r === 'testing') { icon = '⟳'; cls = 'testing'; status = '测试中...'; }
      else if (r === true) { icon = '✓'; cls = 'pass'; status = '通过'; }
      else { icon = '✗'; cls = 'fail'; status = '失败'; }
      return `<div class="model-result-item ${cls}"><span class="icon">${icon}</span><span class="mr-name">${this._escHtml(m)}</span><span class="mr-status">${status}</span></div>`;
    }).join('');
  }

  /* 加载激活配置到表单 */
  _loadAIConfigForm() {
    const cfg = this.aiConfig.getConfig();
    this._cfgEditingId = cfg ? cfg.id : null;
    this._cfgModelResults = {};
    if (cfg) {
      // 编辑模式：填入已保存的配置（模型标记为已测试通过）
      document.getElementById('cfg-name').value = cfg.name || '';
      document.getElementById('cfg-provider').value = cfg.provider || 'openai';
      document.getElementById('cfg-apikey').value = cfg.apiKey || '';
      document.getElementById('cfg-baseurl').value = cfg.baseUrl || '';
      this._setCfgModels(cfg.models || []);
      (cfg.models || []).forEach(m => { this._cfgModelResults[m] = true; });
    } else {
      // 空表单
      document.getElementById('cfg-name').value = '';
      document.getElementById('cfg-provider').value = 'openai';
      document.getElementById('cfg-apikey').value = '';
      document.getElementById('cfg-baseurl').value = 'https://api.openai.com/v1';
      this._setCfgModels(['gpt-3.5-turbo']);
      this._cfgModelResults = {};
    }
    this._renderCfgModelResults();
    this._setCfgStatus('', '');
  }
  _clearAIConfigForm() {
    this._cfgEditingId = null;
    this._cfgModelResults = {};
    document.getElementById('cfg-name').value = '';
    document.getElementById('cfg-provider').value = 'openai';
    document.getElementById('cfg-apikey').value = '';
    document.getElementById('cfg-baseurl').value = 'https://api.openai.com/v1';
    this._setCfgModels(['gpt-3.5-turbo']);
    this._renderCfgModelResults();
    this._setCfgStatus('', '');
  }
  _setCfgStatus(type, msg) {
    const el = document.getElementById('cfg-status');
    if (!type) { el.style.display = 'none'; el.textContent = ''; el.className = 'status'; return; }
    el.style.display = 'block';
    el.className = 'status ' + type;
    el.textContent = msg;
  }

  /* 测试模型 */
  async _testAIConfig() {
    const apiKey = document.getElementById('cfg-apikey').value.trim();
    const baseUrl = document.getElementById('cfg-baseurl').value.trim().replace(/\/$/, '');
    const provider = document.getElementById('cfg-provider').value;
    const models = this._getCfgModels();
    const btn = document.getElementById('cfg-test');
    if (!apiKey) return this._setCfgStatus('error', '请先填入 API Key');
    if (!baseUrl) return this._setCfgStatus('error', '请输入 Base URL');
    if (models.length === 0) return this._setCfgStatus('error', '请至少输入一个模型名称');
    // 表单内重名检查
    const seen = {}; const dups = [];
    models.forEach(m => { if (seen[m]) { if (!dups.includes(m)) dups.push(m); } else seen[m] = true; });
    if (dups.length) return this._setCfgStatus('error', '模型名称重复：' + dups.join('、'));

    btn.disabled = true;
    this._cfgModelResults = {};
    models.forEach(m => { this._cfgModelResults[m] = undefined; });
    this._renderCfgModelResults();
    this._setCfgStatus('loading', '正在依次测试 ' + models.length + ' 个模型...');

    const TEST_PROMPT = '请回复"Key有效，测试通过"这八个字，不要回复其他内容。';
    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      this._cfgModelResults[model] = 'testing';
      this._renderCfgModelResults();
      this._setCfgStatus('loading', `测试 ${i+1}/${models.length}：${model}...`);
      try {
        let res;
        if (provider === 'anthropic') {
          res = await fetch(baseUrl + '/messages', {
            method: 'POST',
            headers: { 'Content-Type':'application/json', 'x-api-key':apiKey, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true' },
            body: JSON.stringify({ model, max_tokens: 50, messages: [{ role:'user', content: TEST_PROMPT }] })
          });
        } else {
          res = await fetch(baseUrl + '/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type':'application/json', 'Authorization':'Bearer '+apiKey },
            body: JSON.stringify({ model, messages: [{ role:'user', content: TEST_PROMPT }], max_tokens: 50 })
          });
        }
        if (!res.ok) {
          let msg = `HTTP ${res.status}`;
          try { const j = await res.json(); msg = j.error?.message || j.error?.type || msg; } catch(e){}
          this._cfgModelResults[model] = false;
        } else {
          this._cfgModelResults[model] = true;
        }
      } catch (err) {
        this._cfgModelResults[model] = false;
      }
      this._renderCfgModelResults();
    }
    const passed = models.filter(m => this._cfgModelResults[m] === true).length;
    const failed = models.length - passed;
    if (failed === 0) this._setCfgStatus('success', `全部 ${passed} 个模型测试通过！`);
    else this._setCfgStatus('error', `${passed} 个通过，${failed} 个失败，请删除失败的模型后再保存`);
    btn.disabled = false;
  }

  /* 保存配置 */
  _saveAIConfig() {
    let name = document.getElementById('cfg-name').value.trim();
    const provider = document.getElementById('cfg-provider').value;
    const apiKey = document.getElementById('cfg-apikey').value.trim();
    const baseUrl = document.getElementById('cfg-baseurl').value.trim();
    const models = this._getCfgModels();
    if (!apiKey) return this._setCfgStatus('error', '请先填入 API Key');
    if (!baseUrl) return this._setCfgStatus('error', '请输入 Base URL');
    if (models.length === 0) return this._setCfgStatus('error', '请至少输入一个模型名称');
    if (!name) { name = this._providerName(provider); document.getElementById('cfg-name').value = name; }
    // 表单内重名
    const seen = {}; const localDups = [];
    models.forEach(m => { if (seen[m]) { if (!localDups.includes(m)) localDups.push(m); } else seen[m] = true; });
    if (localDups.length) return this._setCfgStatus('error', '模型名称重复：' + localDups.join('、'));
    // 必须测试通过
    const untested = models.filter(m => this._cfgModelResults[m] === undefined);
    const failed = models.filter(m => this._cfgModelResults[m] === false);
    if (untested.length || failed.length) {
      const bad = [...untested.map(m => m + '（未测试）'), ...failed.map(m => m + '（未通过）')];
      return this._setCfgStatus('error', '以下模型未通过测试：' + bad.join('、'));
    }
    // 跨配置重复检查（Key+model 唯一）
    const configs = this.aiConfig.getAll();
    const dupModels = [];
    models.forEach(m => {
      const dup = configs.find(c => c.apiKey === apiKey && c.id !== this._cfgEditingId && (c.models || []).includes(m));
      if (dup) dupModels.push(m + '（已存在于「' + dup.name + '」）');
    });
    if (dupModels.length) return this._setCfgStatus('error', '模型已存在：' + dupModels.join('、'));

    const isNew = !this._cfgEditingId;
    const cfg = { id: this._cfgEditingId || undefined, name, provider, apiKey, baseUrl, models };
    const savedId = this.aiConfig.saveConfig(cfg);
    // 若是新增且无激活配置，激活它
    if (!this.aiConfig.getActiveId()) this.aiConfig.activateConfig(savedId);
    this._cfgEditingId = savedId;
    this._setCfgStatus('success', '配置已保存到本地');
    this._renderCfgList();
    globalUtils.success('AI 配置已保存');
    // 新增后清空表单（编辑保留）
    if (isNew) this._clearAIConfigForm();
  }
  _providerName(p) {
    const map = { openai: 'OpenAI', deepseek: 'DeepSeek', anthropic: 'Anthropic', mimo: '小米 MiMo', ollama: 'Ollama', custom: '自定义' };
    return map[p] || p || '自定义';
  }
  _keyLast4(k) { return AIConfig.keyLast4(k); }

  /* 渲染已保存配置列表 */
  _renderCfgList() {
    const wrap = document.getElementById('cfg-list');
    const configs = this.aiConfig.getAll();
    const activeId = this.aiConfig.getActiveId();
    if (configs.length === 0) {
      wrap.innerHTML = '<div class="cfg-empty">暂无保存的配置</div>';
      return;
    }
    wrap.innerHTML = configs.map(c => {
      const isActive = c.id === activeId;
      const pn = this._providerName(c.provider);
      const detail = `${pn} · ${this._keyLast4(c.apiKey)} · ${(c.models || []).length}个模型`;
      return `<div class="cfg-item${isActive ? ' active' : ''}" data-id="${c.id}">
        <div class="cfg-item-info" data-act="edit" data-id="${c.id}">
          <div class="cfg-item-name">${this._escHtml(c.name)}${isActive ? ' <span style="font-size:10px;color:var(--primary-1);">（使用中）</span>' : ''}</div>
          <div class="cfg-item-detail">${this._escHtml(detail)}</div>
        </div>
        <div class="cfg-item-actions">
          <button class="btn-use" data-act="use" data-id="${c.id}">${isActive ? '使用中' : '切换'}</button>
          <button class="btn-edit" data-act="edit" data-id="${c.id}">编辑</button>
          <button class="btn-del" data-act="del" data-id="${c.id}">删除</button>
        </div>
      </div>`;
    }).join('');
    // 绑定操作
    wrap.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = btn.dataset.act;
        const id = btn.dataset.id;
        if (act === 'use') this._activateCfg(id);
        else if (act === 'edit') this._editCfg(id);
        else if (act === 'del') this._deleteCfg(id);
      });
    });
  }
  _activateCfg(id) {
    this.aiConfig.activateConfig(id);
    this._renderCfgList();
    globalUtils.success('已切换为当前配置');
  }
  _editCfg(id) {
    const cfg = this.aiConfig.getAll().find(c => c.id === id);
    if (!cfg) return;
    this._cfgEditingId = id;
    this._cfgModelResults = {};
    (cfg.models || []).forEach(m => { this._cfgModelResults[m] = true; });
    document.getElementById('cfg-name').value = cfg.name || '';
    document.getElementById('cfg-provider').value = cfg.provider || 'openai';
    document.getElementById('cfg-apikey').value = cfg.apiKey || '';
    document.getElementById('cfg-baseurl').value = cfg.baseUrl || '';
    this._setCfgModels(cfg.models || []);
    this._renderCfgModelResults();
    this._setCfgStatus('', '');
  }
  _deleteCfg(id) {
    const cfg = this.aiConfig.getAll().find(c => c.id === id);
    if (!cfg) return;
    if (!confirm('确定删除配置 "' + cfg.name + '" 吗？')) return;
    this.aiConfig.deleteConfig(id);
    if (this._cfgEditingId === id) this._clearAIConfigForm();
    this._renderCfgList();
    globalUtils.success('配置已删除');
  }
  _escHtml(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
  _escAttr(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  /* ============ 右侧 Tab 切换 ============ */
  _bindRightTabs() {
    document.querySelectorAll('#right-tabs button').forEach(btn => {
      btn.addEventListener('click', () => this._switchTab(btn.dataset.tab));
    });
  }
  _switchTab(tab) {
    document.querySelectorAll('#right-tabs button').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    document.querySelectorAll('.tab-pane').forEach(p => {
      p.classList.toggle('active', p.dataset.pane === tab);
    });
  }

  /* ============ 画布交互（拖拽放置 / 选中回调 / 视口刷新） ============ */
  _bindCanvasInteraction() {
    const svg = document.getElementById('main-canvas');
    svg.addEventListener('dragover', (e) => e.preventDefault());
    svg.addEventListener('drop', (e) => {
      e.preventDefault();
      try {
        const data = JSON.parse(e.dataTransfer.getData('text/plain'));
        const rect = svg.getBoundingClientRect();
        const pt = this.engine.screenToCanvas(e.clientX - rect.left, e.clientY - rect.top);
        const sp = this.engine.snap(pt.x, pt.y);
        if (data.kind === 'component') {
          const def = this.componentLib.find(c => c.type === data.type);
          if (!def) return;
          const comp = this.engine.addComponent({
            type: def.type, name: def.name, icon: def.icon,
            width: def.width, height: def.height,
            pins: def.pins.map(p => ({ ...p })), x: sp.x, y: sp.y
          });
          
          // 初始化元件仿真状态显示
          if (comp) {
            this.simStatusManager.initComponentStatus(comp);
          }
        }
        // 开发板不再支持拖拽放置，统一通过左侧下拉框切换
      } catch(err) { console.error(err); }
    });

    // 选中元件 → 知识库
    this.engine.onSelectCallback = (obj) => this._showKnowledge(obj);
    // 右键元件 → 上下文菜单
    this.engine.onContextMenuCallback = (obj, x, y) => this._showComponentContextMenu(obj, x, y);
    // 元件移动 → 连线刷新
    this.engine.onComponentMoveCallback = () => this.connTool.refreshAllWires();
    // 元件删除 → 级联删除连线 + 移除仿真状态
    this.engine.onDeleteObjectCallback = (obj) => {
      this.connTool.removeWiresForObject(obj.id);
      // 移除元件仿真状态
      this.simStatusManager.removeComponent(obj.id);
    };
    // 提供连线快照（用于撤销时恢复连线）
    this.engine._wireSnapshotFn = (objId) => {
      return this.connTool.wires
        .filter(w => w.from.objId === objId || w.to.objId === objId)
        .map(w => ({ ...w, _dom: undefined }));
    };
    // 恢复连线快照（用于撤销删除时重建连线）
    this.engine.onRestoreWiresCallback = (wireSnapshots) => {
      wireSnapshots.forEach(ws => {
        const fromObj = this.engine.findObj(ws.from.objId);
        const toObj   = this.engine.findObj(ws.to.objId);
        if (fromObj && toObj) {
          this.connTool.addWireFromSnapshot(fromObj, ws.from.pinId, toObj, ws.to.pinId, ws.type, ws.valid);
        }
      });
    };
    // 视口变化 → 状态栏
    this.engine.onViewportChangeCallback = (vp) => {
      document.getElementById('status-scale').textContent = Math.round(vp.scale * 100) + '%';
    };
    // 鼠标移动 → 坐标显示
    svg.addEventListener('mousemove', (e) => {
      const rect = svg.getBoundingClientRect();
      const pt = this.engine.screenToCanvas(e.clientX - rect.left, e.clientY - rect.top);
      document.getElementById('status-coord').textContent = `${Math.round(pt.x)}, ${Math.round(pt.y)}`;
    });
    // 选中元件时同步知识库
    this.engine.onDeselectAllCallback = () => {
      this.connTool.selectedWire = null;
    };
    
    // 点击任意位置时取消元件选中状态（除了点击选中的元件本身）
    document.addEventListener('mousedown', (e) => {
      const ctxMenu = document.getElementById('comp-context-menu');
      // 如果点击在右键菜单内，不取消选中
      if (ctxMenu && ctxMenu.contains(e.target)) return;
      
      // 检查是否点击在选中的元件上
      const selected = this.engine.selected;
      if (selected && selected._dom) {
        // 如果点击的是选中元件或其子元素，不取消选中
        if (selected._dom.contains(e.target)) return;
      }
      
      // 点击其他任何位置，取消选中
      this.engine.select(null);
      // 隐藏右键菜单
      if (ctxMenu) ctxMenu.classList.remove('show');
    });
  }

  /* 键盘快捷键 */
  _bindKeyboard() {
    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      // AI 生成期间禁用编辑快捷键
      if (this._aiBusy) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.engine.redo(); else this.engine.undo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (this.engine.selected) {
          this.engine.deleteObject(this.engine.selected);
        } else if (this.connTool.selectedWire) {
          this.connTool.removeWire(this.connTool.selectedWire.id);
        }
      }
    });
  }

  /* ============ 面板分隔线拖拽 ============ */
  _bindPanelDividers() {
    const leftPanel = document.querySelector('.panel-left');
    const rightPanel = document.querySelector('.panel-right');
    const dividerLeft = document.getElementById('divider-left');
    const dividerRight = document.getElementById('divider-right');

    const initDrag = (divider, panel, isLeft) => {
      let dragging = false;
      let startX = 0, startW = 0;
      divider.addEventListener('mousedown', (e) => {
        e.preventDefault();
        dragging = true;
        startX = e.clientX;
        startW = panel.offsetWidth;
        divider.classList.add('dragging');
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
      });
      document.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        const delta = e.clientX - startX;
        let newW = isLeft ? startW + delta : startW - delta;
        newW = Math.max(220, Math.min(560, newW));
        panel.style.width = newW + 'px';
        panel.style.flexShrink = '0';
      });
      document.addEventListener('mouseup', () => {
        if (dragging) {
          dragging = false;
          divider.classList.remove('dragging');
          document.body.style.cursor = '';
          document.body.style.userSelect = '';
        }
      });
    };

    if (dividerLeft)  initDrag(dividerLeft,  leftPanel,  true);
    if (dividerRight) initDrag(dividerRight, rightPanel, false);
  }

  /* ============ AI 业务：Agent 多轮生成入口 ============ */
  async _actionAIGenerate() {
    if (!this._checkAIConfigured()) return;
    const wantWire = document.getElementById('opt-wire').checked;
    const wantCode = document.getElementById('opt-code').checked;
    if (!wantWire && !wantCode) {
      return globalUtils.warning('请至少勾选「接线图」或「代码」中的一项');
    }
    const requirement = this._getInputText();
    if (!requirement && (!this._chatChipComponents || this._chatChipComponents.length === 0)) {
      return globalUtils.warning('请在左侧填写功能需求描述');
    }
    if (this._activeRunner) {
      return globalUtils.warning('Agent 正在运行中，请先取消或等待完成');
    }
    // 拼接芯片元件上下文
    const chipContext = this._getChipContext();
    const fullRequirement = requirement + chipContext;
    // 清空输入框和芯片
    this._clearInput();
    this._clearChips();
    // 注意：不在这里 push 到 _conversationHistory，而是在 agent 完成后一起保存
    // 这样可以避免首次对话被误判为 continuation，也避免消息重复
    this._conversationHistory = this._conversationHistory || [];
    return this._runAgent(fullRequirement, wantWire, wantCode);
  }

  /* ============ Agent 多轮模式：启动与收尾 ============ */
  async _runAgent(requirement, wantWire, wantCode) {
    const mode = wantWire && wantCode ? 'code+wiring' : (wantWire ? 'wiring' : 'code');
    const tag = mode === 'code+wiring' ? '接线+代码' : (mode === 'wiring' ? '接线' : '代码');
    if (wantWire && !this.engine.boards.length) {
      return globalUtils.warning('请先在左侧选择开发板型号再生成接线');
    }

    const btn = document.getElementById('btn-gen-ai');
    const codeEl = document.getElementById('code-output');
    const prevEmpty = codeEl.className.includes('empty');

    // 全部锁定（接线+代码）- 代码区保持原内容，只设置为只读
    this._setAIBusy(true, 'all');
    btn.disabled = true;
    this._agentPanelReset(tag, requirement);
    this._addChatMsg('info', '📋', `Agent 启动（${tag} 模式）`);

    const runner = new window.AgentRunner({
      app: this,
      onEvent: (ev) => this._agentPanelEvent(ev),
      conversationHistory: this._conversationHistory || []
    });
    this._activeRunner = runner;

    let result;
    try {
      result = await runner.run(requirement, mode, this._conversationHistory || []);
    } catch (e) {
      result = { status: 'error', message: e.message };
    } finally {
      this._activeRunner = null;
      this._setAIBusy(false);
      btn.disabled = false;
    }

    // 代码区兜底：未生成代码则恢复占位
    if (wantCode && !runner.codeGenerated && prevEmpty) {
      codeEl.className = 'code-box empty';
      codeEl.value = '';
    }

    const STATUS_LABEL = {
      completed:    ['✅ 完成', 'ok', 'success'],
      infeasible:   ['❌ 不可行', 'err', 'error'],
      cancelled:    ['🛑 已取消', 'warn', 'warning'],
      timeout:      ['⏰ 超时', 'warn', 'warning'],
      max_steps:    ['⚠ 达到步数上限', 'warn', 'warning'],
      loop_detected:['🔁 检测到循环', 'err', 'error'],
      error:        ['❌ 出错', 'err', 'error']
    };
    const [label, msgType, toastType] = STATUS_LABEL[result.status] || STATUS_LABEL.error;
    const chatIcon = { ok: '✅', err: '❌', warn: '⚠️', info: 'ℹ️' }[msgType] || 'ℹ️';
    this._addChatMsg(msgType === 'ok' ? 'success' : msgType === 'err' ? 'error' : msgType === 'warn' ? 'warning' : 'info', chatIcon, `Agent ${label}：${result.message}`);
    if (globalUtils[toastType]) globalUtils[toastType](`Agent ${label}（${tag}）`);
    // 保存用户消息和AI回复到对话历史（用于多轮上下文）
    if (this._conversationHistory) {
      // 保存用户消息
      this._conversationHistory.push({ role: 'user', content: requirement });
      
      // 构建详细执行摘要
      const stepSummary = (runner.stepLog || []).map(s => {
        if (s.type === 'tool') return `调用${s.name}(${s.argSummary || ''})`;
        if (s.type === 'log') return s.text;
        return '';
      }).filter(Boolean).join('；');
      
      const canvasState = this.engine ? 
        `画布现有${this.engine.components.length}个元件，${this.connTool ? this.connTool.wires.length : 0}条连线` : '';
      
      this._conversationHistory.push({
        role: 'assistant',
        content: result.message || label,
        summary: `状态：${label}，${stepSummary || '无操作'}。${canvasState}`
      });
    }
    this._agentPanelFinish(label);
  }

  /* ============ AI Agent 聊天面板 ============ */
  _agentPanelReset(tag, userMessage) {
    const messages = document.getElementById('agent-steps');
    const title = document.getElementById('agent-panel-title');
    const cancelBtn = document.getElementById('agent-cancel');
    const sendBtn = document.getElementById('btn-gen-ai');
    const aiIcon = document.querySelector('.ai-icon');
    
    if (!messages) return;
    
    // 移除欢迎消息（如果存在）
    const welcome = messages.querySelector('.ai-welcome');
    if (welcome) welcome.remove();
    
    // 移除之前的分隔线（如果存在）
    const lastDivider = messages.querySelector('div:last-child');
    if (lastDivider && lastDivider.style.height === '1px') {
      lastDivider.remove();
    }
    
    this._lastToolMsg = null;
    this._currentThinking = null;
    
    if (title) title.textContent = `AI Agent · ${tag}`;
    if (cancelBtn) cancelBtn.style.display = '';
    if (sendBtn) sendBtn.disabled = true;
    const newChatBtn = document.getElementById('btn-new-chat');
    if (newChatBtn) newChatBtn.disabled = true;
    if (aiIcon) aiIcon.classList.add('ai-spinning');
    
    // 添加用户消息（显示用户实际输入的内容）
    const displayMsg = userMessage || tag;
    this._addChatMsg('user', '👤', displayMsg);
  }

  _addChatMsg(type, icon, content) {
    const messages = document.getElementById('agent-steps');
    if (!messages) return null;
    
    const msg = document.createElement('div');
    msg.className = `ai-msg ai-msg-${type}`;
    
    const iconEl = document.createElement('span');
    iconEl.className = 'ai-msg-icon';
    iconEl.textContent = icon;
    
    const contentEl = document.createElement('span');
    contentEl.className = 'ai-msg-content';
    contentEl.innerHTML = content;
    
    msg.appendChild(iconEl);
    msg.appendChild(contentEl);
    messages.appendChild(msg);
    messages.scrollTop = messages.scrollHeight;
    
    return msg;
  }

  _agentPanelEvent(ev) {
    const title = document.getElementById('agent-panel-title');
    
    switch (ev.type) {
      case 'start':
        this._addChatMsg('info', '📋', `最大步数 ${ev.maxSteps}`);
        break;
      case 'step':
        if (title) title.textContent = `AI Agent · 步骤 ${ev.step}/${ev.maxSteps}`;
        // 移除思考中的动画
        if (this._currentThinking) {
          this._currentThinking.remove();
          this._currentThinking = null;
        }
        if (this._thinkingTimer) {
          clearInterval(this._thinkingTimer);
          this._thinkingTimer = null;
        }
        break;
      case 'llm_start':
        // 显示思考中动画和计时
        this._thinkingStartTime = Date.now();
        this._currentThinking = this._addChatMsg('thinking', '🧠', '');
        if (this._currentThinking) {
          const content = this._currentThinking.querySelector('.ai-msg-content');
          if (content) {
            content.innerHTML = '正在思考中... <span class="ai-thinking-time">0s</span><div class="ai-thinking-dots"><span></span><span></span><span></span></div>';
            // 启动计时器
            this._thinkingTimer = setInterval(() => {
              const elapsed = Math.floor((Date.now() - this._thinkingStartTime) / 1000);
              const timeEl = content.querySelector('.ai-thinking-time');
              if (timeEl) timeEl.textContent = `${elapsed}s`;
            }, 1000);
          }
        }
        this._lastToolMsg = null;
        break;
      case 'llm_end':
        // 移除思考动画，显示思考完成
        if (this._thinkingTimer) {
          clearInterval(this._thinkingTimer);
          this._thinkingTimer = null;
        }
        if (this._currentThinking) {
          this._currentThinking.remove();
          this._currentThinking = null;
        }
        const emulated = ev.emulated ? ' [模拟模式]' : '';
        const latencySec = ev.latencyMs ? (ev.latencyMs / 1000).toFixed(1) : '0';
        this._addChatMsg('info', '🧠', `思考完成（${latencySec}s）${emulated}`);
        break;
      case 'thought':
        this._addChatMsg('thought', '💭', ev.text);
        break;
      case 'tool_call':
        this._lastToolMsg = this._addChatMsg('tool', '🔧', `调用 ${ev.name}(${this._agentTruncateArgs(ev.args)})`);
        // 重型操作专用提示
        if (ev.name === 'generateCode') {
          this._addChatMsg('thinking', '⌨️', '正在生成代码...<div class="ai-thinking-dots"><span></span><span></span><span></span></div>');
        } else if (ev.name === 'wireComponents') {
          this._addChatMsg('thinking', '🔌', '正在创建连线...<div class="ai-thinking-dots"><span></span><span></span><span></span></div>');
        }
        break;
      case 'tool_result':
        if (this._lastToolMsg) {
          const icon = ev.result?.success === false ? '❌' : '✅';
          const detail = ev.result?.error || '';
          const content = this._lastToolMsg.querySelector('.ai-msg-content');
          if (content) {
            content.textContent += detail ? ` → ${detail}` : ' → 完成';
          }
          this._lastToolMsg.querySelector('.ai-msg-icon').textContent = icon;
          this._lastToolMsg = null;
        }
        break;
      case 'nudge':
        this._addChatMsg('warn', '📢', `追问：${ev.missing}`);
        break;
      case 'log':
        this._addChatMsg('info', '📝', ev.summary);
        break;
      case 'done':
        this._addChatMsg('success', '🏁', `${ev.status}（${ev.stats?.耗时 || ''}）`);
        break;
    }
  }

  _agentTruncateArgs(args) {
    if (!args) return '';
    const s = JSON.stringify(args);
    return s.length > 100 ? s.slice(0, 97) + '...' : s;
  }

  _agentPanelFinish(label) {
    const title = document.getElementById('agent-panel-title');
    const cancelBtn = document.getElementById('agent-cancel');
    const sendBtn = document.getElementById('btn-gen-ai');
    const aiIcon = document.querySelector('.ai-icon');
    
    // 移除思考动画
    if (this._currentThinking) {
      this._currentThinking.remove();
      this._currentThinking = null;
    }
    if (this._thinkingTimer) {
      clearInterval(this._thinkingTimer);
      this._thinkingTimer = null;
    }
    
    if (title) title.textContent = `AI Agent · ${label}`;
    if (cancelBtn) cancelBtn.style.display = 'none';
    if (aiIcon) aiIcon.classList.remove('ai-spinning');
    const newChatBtn = document.getElementById('btn-new-chat');
    if (newChatBtn) newChatBtn.disabled = false;
    if (sendBtn) sendBtn.disabled = false;
    
    // 添加分隔线
    const messages = document.getElementById('agent-steps');
    if (messages) {
      const divider = document.createElement('div');
      divider.style.cssText = 'height:1px;background:var(--border);margin:8px 0;';
      messages.appendChild(divider);
    }
    
    this._lastToolMsg = null;
  }

  /* 新建对话 */
  _startNewChat() {
    // 如果有正在运行的Agent，先取消
    if (this._activeRunner) {
      this._activeRunner.cancel();
      this._activeRunner = null;
    }
    
    // 清除定时器
    if (this._thinkingTimer) {
      clearInterval(this._thinkingTimer);
      this._thinkingTimer = null;
    }
    
    // 重置状态
    this._conversationHistory = [];
    this._currentThinking = null;
    this._lastToolMsg = null;
    this._clearChips();
    
    // 重置消息区域为欢迎界面
    const messages = document.getElementById('agent-steps');
    if (messages) {
      messages.innerHTML = `
        <div class="ai-welcome">
          <div class="ai-welcome-icon">🤖</div>
          <div class="ai-welcome-text">你好！我是你的硬件仿真助手</div>
          <div class="ai-welcome-hint">描述你想要的功能，我会帮你生成接线图和代码</div>
        </div>
      `;
    }
    
    // 重置标题
    const title = document.getElementById('agent-panel-title');
    if (title) title.textContent = 'AI Agent';
    
    // 隐藏取消按钮
    const cancelBtn = document.getElementById('agent-cancel');
    if (cancelBtn) cancelBtn.style.display = 'none';
    
    // 停止旋转动画
    const aiIcon = document.querySelector('.ai-icon');
    if (aiIcon) aiIcon.classList.remove('ai-spinning');
    
    // 启用发送按钮
    const sendBtn = document.getElementById('btn-gen-ai');
    if (sendBtn) sendBtn.disabled = false;
    
    // 清空输入框
    this._clearInput();
    
    globalUtils.success('已开始新对话');
  }

  /* 根据需求文本自动添加缺失元件（关键词匹配元件库）
   * 返回新增的元件数量。已存在于画布的同类型元件不重复添加。
   */
  _autoAddComponentsFromRequirement(requirement) {
    const text = (requirement || '').toLowerCase();
    const existingTypes = new Set(this.engine.components.map(c => c.type));
    let added = 0;
    this.componentLib.forEach(def => {
      // 匹配规则：元件 type 或 name 或 alias 出现在需求中
      const keywords = [def.type, def.name, ...(def.alias || [])].map(s => (s || '').toLowerCase());
      const hit = keywords.some(kw => kw && text.includes(kw));
      if (hit && !existingTypes.has(def.type)) {
        this._addComponentToCanvas(def.type);
        existingTypes.add(def.type);
        added++;
      }
    });
    return added;
  }

  /* 应用 AI 接线结果到画布（智能匹配 component id 和 pin id） */
  _applyAIWireResult(data) {
    if (!Array.isArray(data.wires) || data.wires.length === 0) {
      // 提供详细的失败原因描述
      let failReason = 'AI 未返回有效的连线数据';
      if (data.error) {
        failReason = `AI 报告错误：${typeof data.error === 'string' ? data.error : JSON.stringify(data.error)}`;
      } else if (data.reason) {
        failReason = `AI 无法生成接线：${data.reason}`;
      } else if (data.message) {
        failReason = `AI 反馈：${data.message}`;
      } else if (data.explanation && !data.wires) {
        failReason = `AI 说明：${data.explanation}`;
      }
      this._appendAIMsg(failReason, 'err');
      if (data.notes) this._appendAIMsg('接线说明：' + data.notes, 'ok');
      if (data.suggestion) this._appendAIMsg('建议：' + data.suggestion, 'ok');
      // 检查是否有 components 字段但无 wires（可能元件不足）
      if (data.components && Array.isArray(data.components) && data.components.length > 0) {
        this._appendAIMsg(`AI 识别了 ${data.components.length} 个元件但未能生成连线，请检查元件是否已添加到画布`, 'warn');
      }
      return;
    }

    // 收集画布上所有元件和开发板（用于智能匹配）
    const allObjs = [...this.engine.boards, ...this.engine.components];
    const board = this.engine.boards[0];
    const components = this.engine.components;

    // 建立 AI 返回的 component 标识 → 画布真实 objId 的映射
    // AI 可能返回: "mcu"（指板子）, 或元件的真实 id, 或元件 type, 或 "comp0" 这种序号
    const compIdMap = new Map();
    if (board) {
      compIdMap.set('mcu', board.id);
      compIdMap.set('MCU', board.id);
      compIdMap.set(board.type, board.id);
    }
    components.forEach((c, idx) => {
      compIdMap.set(c.id, c.id);            // 真实 id（最佳情况）
      compIdMap.set(c.type, c.id);          // 元件类型
      compIdMap.set(c.name, c.id);          // 元件名称
      compIdMap.set('comp' + idx, c.id);    // code_gen 风格序号 comp0/comp1
    });

    // 智能匹配 pin：AI 可能返回 pin id 或 pin name，都不区分大小写匹配
    const matchPin = (obj, aiPin) => {
      if (!obj || !aiPin) return null;
      const aiPinStr = String(aiPin).trim();
      // 1. 精确匹配 pin id
      let pin = obj.pins.find(p => p.id === aiPinStr);
      if (pin) return pin.id;
      // 2. 精确匹配 pin name
      pin = obj.pins.find(p => p.name === aiPinStr);
      if (pin) return pin.id;
      // 3. 不区分大小写匹配 id
      const lower = aiPinStr.toLowerCase();
      pin = obj.pins.find(p => p.id.toLowerCase() === lower);
      if (pin) return pin.id;
      // 4. 不区分大小写匹配 name
      pin = obj.pins.find(p => (p.name || '').toLowerCase() === lower);
      if (pin) return pin.id;
      // 5. 去除空格/连字符后匹配（如 "GPIO 14" vs "GPIO14"）
      const normalize = s => String(s || '').toLowerCase().replace(/[\s\-_]/g, '');
      const aiNorm = normalize(aiPinStr);
      pin = obj.pins.find(p => normalize(p.id) === aiNorm || normalize(p.name) === aiNorm);
      if (pin) return pin.id;
      return null;
    };

    // 转换 AI 返回的 wires 为画布可用的 wireSpecs
    const wireSpecs = [];
    const failedWires = [];
    data.wires.forEach((w, idx) => {
      // 兼容两种格式
      let aiFrom, aiTo;
      if (w.from && w.from.component) {
        // code_gen 风格：{from:{component, pin}, to:{component, pin}}
        aiFrom = { comp: w.from.component, pin: w.from.pin };
        aiTo   = { comp: w.to.component,   pin: w.to.pin };
      } else if (typeof w.from === 'string') {
        // 标准格式：{from:"objId.pinId", to:"objId.pinId"}
        const [fc, fp] = w.from.split('.');
        const [tc, tp] = w.to.split('.');
        aiFrom = { comp: fc, pin: fp };
        aiTo   = { comp: tc, pin: tp };
      } else {
        failedWires.push({ idx, reason: '格式无法识别' });
        return;
      }

      // 映射 component id
      const fromObjId = compIdMap.get(aiFrom.comp) || aiFrom.comp;
      const toObjId   = compIdMap.get(aiTo.comp)   || aiTo.comp;
      const fromObj = this.engine.findObj(fromObjId);
      const toObj   = this.engine.findObj(toObjId);

      if (!fromObj) {
        failedWires.push({ idx, reason: `找不到元件 "${aiFrom.comp}"` });
        return;
      }
      if (!toObj) {
        failedWires.push({ idx, reason: `找不到元件 "${aiTo.comp}"` });
        return;
      }

      // 映射 pin id
      const fromPinId = matchPin(fromObj, aiFrom.pin);
      const toPinId   = matchPin(toObj,   aiTo.pin);
      if (!fromPinId) {
        failedWires.push({ idx, reason: `在 ${fromObj.name} 上找不到引脚 "${aiFrom.pin}"` });
        return;
      }
      if (!toPinId) {
        failedWires.push({ idx, reason: `在 ${toObj.name} 上找不到引脚 "${aiTo.pin}"` });
        return;
      }

      wireSpecs.push({
        from: fromObjId + '.' + fromPinId,
        to: toObjId + '.' + toPinId,
        type: 'ai',
        valid: w.valid !== false
      });
    });

    if (wireSpecs.length) {
      this.connTool.addAIWires(wireSpecs);
      this._appendAIMsg(`AI 生成 ${wireSpecs.length} 条连线`, 'ok');
    } else {
      this._appendAIMsg('AI 返回的连线无法匹配到画布元件', 'warn');
    }
    if (failedWires.length) {
      this._appendAIMsg(`${failedWires.length} 条连线匹配失败：` + failedWires.map(f => `[${f.idx+1}] ${f.reason}`).join('；'), 'warn');
    }
    if (data.notes) this._appendAIMsg('接线说明：' + data.notes, 'ok');
    if (data.explanation) this._appendAIMsg('AI 说明：' + data.explanation, 'ok');
  }

  /* AI 忙状态：锁定编辑操作，仅允许移动元件
   * lockMode: 'all'=全部锁定, 'wiring'=只锁定接线, 'code'=只锁定代码, false/null=解锁
   */
  _setAIBusy(busy, lockMode) {
    this._aiBusy = busy;
    this._aiLockMode = busy ? (lockMode || 'all') : null;
    const mode = this._aiLockMode;
    const lockAll = mode === 'all';
    const lockWiring = lockAll || mode === 'wiring';
    const lockCode = lockAll || mode === 'code';

    // AI 启动时，停止正在运行的仿真
    if (busy && this.simulationController && this.simulationController.isRunning) {
      this.simulationController.stopSimulation();
    }

    const keySel = document.getElementById('header-key-select');
    const modelSel = document.getElementById('header-model-select');
    if (keySel) keySel.disabled = busy;
    if (modelSel) modelSel.disabled = busy;

    // 禁用画布编辑按钮（撤销/重做/删除/清空）- 只在锁定接线时禁用
    const editBtns = ['btn-undo', 'btn-redo', 'btn-delete', 'btn-clear-all'];
    editBtns.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = lockWiring;
    });

    // 禁用仿真按钮 - AI 运行时禁用
    const simBtns = ['btn-simulate', 'btn-sim-stop'];
    simBtns.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = busy;
    });

    // 禁用工程操作按钮 - AI 运行时禁用
    const projectBtns = ['btn-export', 'btn-save-project', 'btn-history'];
    projectBtns.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = busy;
    });

    // 禁用开发板选择 - AI 运行时禁用
    const mcuSelect = document.getElementById('mcu-select');
    if (mcuSelect) mcuSelect.disabled = busy;

    // 禁用组件库拖拽/点击添加 - 只在锁定接线时禁用
    const compList = document.getElementById('comp-list');
    if (compList) {
      compList.style.pointerEvents = lockWiring ? 'none' : '';
      compList.style.opacity = lockWiring ? '0.5' : '';
    }

    // 禁用代码编辑区 - 只在锁定代码时禁用
    const codeOutput = document.getElementById('code-output');
    if (codeOutput) codeOutput.readOnly = lockCode;

    // 禁用代码区按钮 - 只在锁定代码时禁用
    const codeBtns = ['btn-clear-code', 'btn-copy-code', 'btn-save-code'];
    codeBtns.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.disabled = lockCode;
        if (lockCode) {
          el.style.opacity = '0.5';
          el.style.cursor = 'not-allowed';
        } else {
          el.style.opacity = '';
          el.style.cursor = '';
        }
      }
    });

    // 禁用右键菜单删除选项 - 只在锁定接线时禁用
    this._contextDeleteDisabled = lockWiring;

    // 禁用校验按钮 - AI 运行时禁用
    const validateBtn = document.getElementById('btn-validate');
    if (validateBtn) validateBtn.disabled = busy;
  }

  /* ============ AI 业务：自然语言指令 ============ */
  async _actionNL(text) {
    if (!this._checkAIConfigured()) return;
    this._appendAIMsg(`NL 指令：${text}`, 'info');
    const res = await this.aiAdapter.parseNL({
      boards: this.engine.boards,
      components: this.engine.components,
      platform: this.currentPlatform,
      text
    });
    if (!res.success) {
      this._appendAIMsg('NL 解析失败：' + res.error, 'err');
      return globalUtils.error('NL 解析失败：' + res.error);
    }
    const data = res.data || {};
    if (data.message) this._appendAIMsg('AI 反馈：' + data.message, 'ok');
    // 根据 AI 返回的 action 派发到对应业务
    switch (data.action) {
      case 'wire':
        // NL 解析后单独触发接线
        document.getElementById('opt-wire').checked = true;
        document.getElementById('opt-code').checked = false;
        await this._actionAIGenerate();
        break;
      case 'code':
        // NL 解析后单独触发代码
        document.getElementById('opt-wire').checked = false;
        document.getElementById('opt-code').checked = true;
        await this._actionAIGenerate();
        break;

      case 'clear':
        this._clearCanvas();
        break;
      case 'export':
        this._exportProject();
        break;
      default:
        this._appendAIMsg('未识别到可执行动作', 'warn');
    }
  }

  /* ============ 电气校验（基于 storage 规则，非 AI） ============ */
  _runValidation() {
    const wires = this.connTool.wires;
    if (!wires.length) return globalUtils.info('当前无连线');
    let violations = 0;
    wires.forEach(w => {
      const fromObj = this.engine.findObj(w.from.objId);
      const toObj = this.engine.findObj(w.to.objId);
      const p1 = fromObj?.pins.find(p => p.id === w.from.pinId);
      const p2 = toObj?.pins.find(p => p.id === w.to.pinId);
      if (!p1 || !p2) return;
      const r = this.storage.validateConnection(p1, p2);
      w.valid = r.allowed;
      if (!r.allowed) violations++;
    });
    // 重新渲染所有连线以更新颜色
    this.connTool.wires.forEach(w => {
      if (w._dom) {
        w._dom.classList.toggle('violation', !w.valid);
        w._dom.setAttribute('stroke', !w.valid ? '#ff4444' : (w.type === 'ai' ? '#87ceeb' : '#ffffff'));
      }
    });
    const vEl = document.getElementById('status-violation');
    vEl.style.display = violations ? 'inline' : 'none';
    if (violations) globalUtils.warning(`发现 ${violations} 条违规连线`);
    else globalUtils.success('全部连线合规');
  }

  /* ============ 知识库 ============ */
  _showKnowledge(obj) {
    const el = document.getElementById('knowledge-content');
    if (!obj) {
      el.innerHTML = '<div style="color:#aaa;">选中画布上的元件查看知识库</div>';
      return;
    }
    const def = this.componentLib.find(c => c.type === obj.type);
    const pins = obj.pins || [];
    el.innerHTML = `
      <h3 style="font-size:14px;color:var(--primary);margin-bottom:6px;">${obj.name||obj.type}</h3>
      <div style="color:#666;margin-bottom:8px;">类型：${obj.type}</div>
      <div style="margin-bottom:6px;"><strong>引脚定义：</strong></div>
      ${pins.map(p => `<div style="padding:3px 0;border-bottom:1px dashed #eee;">${p.name} <span style="color:#888;font-size:11px;">[${p.type}${p.voltage?' · '+p.voltage:''}]</span></div>`).join('')}
      ${def ? `<div style="margin-top:10px;color:#888;font-size:11px;">共 ${pins.length} 个引脚</div>` : ''}
      <div style="margin-top:10px;padding:8px;background:#eff6ff;border-radius:6px;font-size:11px;color:#1e40af;">
        💡 详细知识库由外部 AI 提供，可在 NL 输入框提问
      </div>
    `;
  }

  /* ============ 元件右键上下文菜单 ============ */
  _showComponentContextMenu(obj, x, y) {
    const menu = document.getElementById('comp-context-menu');
    if (!menu) return;
    // 记录当前右键的元件
    this._contextMenuTarget = obj;
    // 定位
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
    menu.classList.add('show');
    // 点击其他地方关闭菜单
    const closeMenu = (e) => {
      if (!menu.contains(e.target)) {
        menu.classList.remove('show');
        document.removeEventListener('mousedown', closeMenu);
      }
    };
    setTimeout(() => document.addEventListener('mousedown', closeMenu), 0);
  }

  _getInputText() {
    const el = document.getElementById('requirement-input');
    if (!el) return '';
    // 获取纯文本内容（排除芯片元素）
    let text = '';
    el.childNodes.forEach(node => {
      if (node.nodeType === Node.TEXT_NODE) {
        text += node.textContent;
      } else if (node.classList && node.classList.contains('ai-chip')) {
        // 芯片不计入文本
      } else {
        text += node.textContent || '';
      }
    });
    return text.trim();
  }

  _clearInput() {
    const el = document.getElementById('requirement-input');
    if (el) {
      el.innerHTML = '';
      // 确保空时仍可输入
      el.focus();
    }
  }

  _initContextMenuActions() {
    // 初始化对话芯片组件列表
    this._chatChipComponents = [];
    
    const menu = document.getElementById('comp-context-menu');
    if (!menu) return;
    menu.querySelectorAll('.context-menu-item').forEach(item => {
      item.addEventListener('click', () => {
        const action = item.dataset.action;
        const obj = this._contextMenuTarget;
        menu.classList.remove('show');
        if (!obj) return;
        // AI 生成期间禁用删除操作
        if (action === 'delete' && this._aiBusy) {
          return globalUtils.warning('AI 生成期间无法删除元件');
        }
        if (action === 'add-to-chat') {
          this._addComponentChip(obj);
        } else if (action === 'detail') {
          this._openComponentDetail(obj);
        } else if (action === 'select') {
          this.engine.select(obj);
        } else if (action === 'delete') {
          this.engine.deleteObject(obj);
        }
      });
    });
  }

  /* ============ 元件对话芯片 ============ */
  _addComponentChip(obj) {
    if (!obj || !obj.id) return;
    if (this._chatChipComponents.some(c => c.id === obj.id)) {
      return globalUtils.warning('该元件已在对话中');
    }
    this._chatChipComponents.push(obj);
    
    const inputEl = document.getElementById('requirement-input');
    if (!inputEl) return;
    
    const iconMap = { led: '💡', button: '🔘', switch: '⏻', buzzer: '🔊', motor: '🔄' };
    const chip = document.createElement('span');
    chip.className = 'ai-chip';
    chip.contentEditable = 'false';
    chip.dataset.compId = obj.id;
    chip.innerHTML = `<span class="ai-chip-icon">${iconMap[obj.type] || '🔧'}</span><span class="ai-chip-label">${obj.name || obj.type}</span><span class="ai-chip-remove" onclick="this.closest('.ai-chip').remove()">×</span>`;
    
    // 将光标移到末尾并插入芯片
    inputEl.focus();
    const sel = window.getSelection();
    // 在末尾插入
    const range = document.createRange();
    range.selectNodeContents(inputEl);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    
    // 插入芯片和空格
    document.execCommand('insertHTML', false, chip.outerHTML + '&nbsp;');
    
    globalUtils.success(`已添加 ${obj.name || obj.type} 到对话`);
  }

  _removeComponentChip(objId) {
    this._chatChipComponents = this._chatChipComponents.filter(c => c.id !== objId);
    const inputEl = document.getElementById('requirement-input');
    if (inputEl) {
      const chip = inputEl.querySelector(`.ai-chip[data-comp-id="${objId}"]`);
      if (chip) chip.remove();
      // 确保空时仍可输入
      if (!inputEl.innerHTML.trim() || inputEl.innerHTML === '<br>') {
        inputEl.innerHTML = '';
      }
    }
  }

  _getChipContext() {
    const inputEl = document.getElementById('requirement-input');
    if (!inputEl) return '';
    const chips = inputEl.querySelectorAll('.ai-chip');
    if (chips.length === 0) return '';
    
    const parts = [];
    chips.forEach(chip => {
      const compId = chip.dataset.compId;
      const obj = this.engine.components.find(c => c.id === compId) || 
                  this.engine.boards.find(b => b.id === compId);
      if (obj) {
        const pins = (obj.pins || []).map(p => `${p.id}(${p.name}/${p.type})`).join('、');
        parts.push(`- ${obj.name || obj.type}（ID: ${obj.id}，类型: ${obj.type}，引脚: ${pins}）`);
      }
    });
    
    if (parts.length === 0) return '';
    return `\n\n【用户指定的元件】用户在画布上选择了以下元件，请优先使用这些元件：\n${parts.join('\n')}`;
  }

  _clearChips() {
    this._chatChipComponents = [];
    const inputEl = document.getElementById('requirement-input');
    if (inputEl) {
      inputEl.querySelectorAll('.ai-chip').forEach(c => c.remove());
      // 确保空时仍可输入
      if (!inputEl.innerHTML.trim() || inputEl.innerHTML === '<br>') {
        inputEl.innerHTML = '';
      }
    }
  }

  /* ============ 元件详情弹窗 ============ */
  _openComponentDetail(obj) {
    if (!obj) return;
    const modal = document.getElementById('comp-detail-modal');
    if (!modal) return;

    // 填充头部信息
    document.getElementById('comp-detail-icon').textContent = obj.icon || '?';
    document.getElementById('comp-detail-name').textContent = obj.name || obj.type;
    document.getElementById('comp-detail-type').textContent = obj.type;
    document.getElementById('comp-detail-id').textContent = obj.id;

    // 仿真状态指示
    const simBadge = document.getElementById('comp-detail-sim-badge');
    const simText = document.getElementById('comp-detail-sim-text');
    if (this.simulationController && this.simulationController.isRunning) {
      simBadge.className = 'sim-state-badge running';
      simText.textContent = '运行中';
    } else {
      simBadge.className = 'sim-state-badge stopped';
      simText.textContent = '未运行';
    }

    // 填充引脚信息
    this._renderComponentDetailPins(obj);

    // 填充状态/交互区域
    this._renderComponentDetailState(obj);

    modal.classList.add('show');
  }

  _renderComponentDetailPins(obj) {
    const tbody = document.getElementById('comp-detail-pins');
    if (!tbody) return;
    const pins = obj.pins || [];
    const isSimulating = this.simulationController && this.simulationController.isRunning;

    tbody.innerHTML = pins.map(pin => {
      // 查找连线
      const wire = this.connTool ? this.connTool.wires.find(w => {
        const fromObj = this.engine.findObj(w.from.objId);
        const toObj = this.engine.findObj(w.to.objId);
        return (fromObj?.id === obj.id && w.from.pinId === pin.id) ||
               (toObj?.id === obj.id && w.to.pinId === pin.id);
      }) : null;

      let connectedInfo = '未连接';
      let statusDotClass = 'nc';
      if (wire) {
        const board = this.engine.boards[0];
        const boardPin = wire.from.objId === board?.id ?
          board.pins.find(p => p.id === wire.from.pinId) :
          (wire.to.objId === board?.id ? board.pins.find(p => p.id === wire.to.pinId) : null);
        if (boardPin) {
          connectedInfo = boardPin.name;
          if (isSimulating && this.simulationController.simulator) {
            const voltage = this.simulationController.simulator.getPinState(boardPin.name);
            statusDotClass = voltage > 2.5 ? 'high' : 'low';
            connectedInfo += ` (${voltage.toFixed(1)}V)`;
          }
        }
      }

      return `<tr>
        <td><strong>${pin.name}</strong></td>
        <td><span class="pin-type-badge ${pin.type}">${pin.type}</span></td>
        <td>${pin.voltage || connectedInfo}</td>
        <td><span class="pin-status-dot ${statusDotClass}"></span>${wire ? '已连接' : '未连接'}</td>
      </tr>`;
    }).join('');
  }

  _renderComponentDetailState(obj) {
    const container = document.getElementById('comp-state-content');
    const section = document.getElementById('comp-state-section');
    if (!container || !section) return;

    const isSimulating = this.simulationController && this.simulationController.isRunning;
    const simState = this.simStatusManager.componentStates.get(obj.id);
    const template = simState ? simState.template : null;

    // 根据元件类型渲染不同的交互控件
    if (template && (template.type === 'interactive' || obj.type === 'button' || obj.type === 'switch')) {
      // 按钮/开关 - 切换控件
      const isSwitch = obj.type === 'switch';
      const isPressed = simState ? simState.pressed : false;
      container.innerHTML = `
        <div class="comp-state-value ${isPressed ? 'on' : 'off'}">${isPressed ? (isSwitch ? '开' : '按下') : (isSwitch ? '关' : '未按下')}</div>
        <div class="toggle-switch">
          <span class="toggle-label">${isSwitch ? '关' : '释放'}</span>
          <div class="toggle-track ${isPressed ? 'active' : ''}" id="detail-toggle-track">
            <div class="toggle-thumb"></div>
          </div>
          <span class="toggle-label">${isSwitch ? '开' : '按下'}</span>
        </div>
        ${!isSimulating ? '<div style="text-align:center;margin-top:8px;font-size:11px;color:var(--text-dim);">启动仿真后可交互</div>' : ''}
      `;
      if (isSimulating) {
        const track = document.getElementById('detail-toggle-track');
        if (track) {
          let reboundTimer = null;
          track.addEventListener('click', () => {
            const state = this.simStatusManager.componentStates.get(obj.id);
            if (!state) return;
            
            if (isSwitch) {
              // 开关：点击切换，保持状态
              state.pressed = !state.pressed;
              this._renderComponentDetailState(obj);
              this._syncButtonState(obj, state.pressed);
            } else {
              // 按钮：按下，200ms后自动回弹
              if (reboundTimer) { clearTimeout(reboundTimer); reboundTimer = null; }
              state.pressed = true;
              this._renderComponentDetailState(obj);
              this._syncButtonState(obj, true);
              
              reboundTimer = setTimeout(() => {
                state.pressed = false;
                this._renderComponentDetailState(obj);
                this._syncButtonState(obj, false);
                reboundTimer = null;
              }, 200);
            }
          });
        }
      }
    } else if (template && template.type === 'boolean') {
      // 布尔输出元件（LED、蜂鸣器、继电器）
      const isOn = simState ? simState.value : false;
      const onText = template.onText || 'ON';
      const offText = template.offText || 'OFF';
      container.innerHTML = `
        <div class="comp-state-value ${isOn ? 'on' : 'off'}">${isOn ? onText : offText}</div>
        <div style="text-align:center;margin-top:6px;font-size:12px;color:var(--text-dim);">
          ${isSimulating ? '由仿真程序自动控制' : '启动仿真后查看状态'}
        </div>
      `;
    } else if (template && template.type === 'angle') {
      // 舵机
      const angle = simState ? simState.value : 0;
      container.innerHTML = `
        <div class="comp-state-value val">${angle}°</div>
        <div style="text-align:center;margin-top:6px;font-size:12px;color:var(--text-dim);">
          ${isSimulating ? '由仿真程序自动控制' : '启动仿真后查看状态'}
        </div>
      `;
    } else {
      // 其他元件
      container.innerHTML = `
        <div style="text-align:center;padding:10px;font-size:12px;color:var(--text-dim);">
          暂无状态信息
        </div>
      `;
    }
  }

  _syncButtonState(obj, pressed) {
    // 同步按钮/开关状态到仿真器和画布上的状态显示
    if (!this.simulationController || !this.simulationController.isRunning) return;
    const board = this.engine.boards[0];
    if (!board) return;

    const isSwitch = obj.type === 'switch';

    // 只处理数字/信号引脚（不处理GND和VCC）
    obj.pins.forEach(pin => {
      if (pin.type !== 'digital' && pin.type !== 'signal') return;
      
      const wire = this.connTool.wires.find(w => {
        const fromObj = this.engine.findObj(w.from.objId);
        const toObj = this.engine.findObj(w.to.objId);
        return (fromObj?.id === obj.id && w.from.pinId === pin.id) ||
               (toObj?.id === obj.id && w.to.pinId === pin.id);
      });
      if (wire) {
        const boardPin = wire.from.objId === board.id ?
          board.pins.find(p => p.id === wire.from.pinId) :
          board.pins.find(p => p.id === wire.to.pinId);
        if (boardPin) {
          // pressed=true → HIGH(5V), pressed=false → LOW(0V)
          this.simulationController.simulator.setExternalPinState(boardPin.name, pressed ? 5 : 0);
          console.log(`[元件详情] ${isSwitch ? '开关' : '按钮'} ${obj.id} ${pressed ? '按下' : '释放'} -> ${boardPin.name} = ${pressed ? 5 : 0}V`);
        }
      }
    });

    // 同步画布上的状态显示
    this.simStatusManager.updateComponentStatus(obj.id, pressed);
    const element = obj._dom;
    if (element) {
      const statusText = element.querySelector('[data-status-text]');
      if (statusText) {
        if (isSwitch) {
          statusText.textContent = pressed ? '开' : '关';
        } else {
          statusText.textContent = pressed ? '按下' : '未按下';
        }
        statusText.setAttribute('class', `sim-status-text ${pressed ? 'sim-status-on' : 'sim-status-off'}`);
      }
      if (pressed) {
        element.classList.add('btn-pressed');
      } else {
        element.classList.remove('btn-pressed');
      }
    }
  }

  _syncSliderValue(obj, value, min, max) {
    // 同步滑块值到仿真器引脚
    if (!this.simulationController || !this.simulationController.isRunning) return;
    const board = this.engine.boards[0];
    if (!board) return;

    obj.pins.forEach(pin => {
      const wire = this.connTool.wires.find(w => {
        const fromObj = this.engine.findObj(w.from.objId);
        const toObj = this.engine.findObj(w.to.objId);
        return (fromObj?.id === obj.id && w.from.pinId === pin.id) ||
               (toObj?.id === obj.id && w.to.pinId === pin.id);
      });
      if (wire) {
        const boardPin = wire.from.objId === board.id ?
          board.pins.find(p => p.id === wire.from.pinId) :
          board.pins.find(p => p.id === wire.to.pinId);
        if (boardPin && boardPin.type === 'analog') {
          // 将值映射到0-5V电压
          const voltage = ((value - min) / (max - min)) * 5;
          this.simulationController.simulator.setExternalPinState(boardPin.name, voltage);
          console.log(`[元件详情] ${obj.type} ${obj.id} = ${value} -> ${boardPin.name} = ${voltage.toFixed(2)}V`);
        }
      }
    });

    // 同步画布上的状态显示
    this.simStatusManager.updateComponentStatus(obj.id, value);
  }

  /* ============ 辅助：AI 配置检查 / 代码显示 / AI 消息 ============ */
  _checkAIConfigured() {
    if (!this.aiConfig.isConfigured()) {
      globalUtils.warning('请先配置 AI 服务');
      this._openAIConfig();
      return false;
    }
    return true;
  }

  _showCode(code, language) {
    // 如果用户手动修改过代码，覆盖前需确认（Agent 运行时跳过弹窗，避免阻塞自动流程）
    if (this._codeDirty && !this._activeRunner) {
      const proceed = confirm('当前代码已手动修改，AI 生成的代码将覆盖这些修改。\n\n点击「确定」覆盖，点击「取消」保留手动修改的代码。');
      if (!proceed) return false; // 用户取消，保留现有代码
    }
    const el = document.getElementById('code-output');
    el.className = 'code-box';
    el.value = code;
    // AI 生成的代码自动标记为已保存状态
    this._savedCodeSnapshot = code;
    this._codeDirty = false;
    const badge = document.getElementById('code-modified-badge');
    if (badge) badge.style.display = 'none';
    return true;
  }

  /* 保存当前代码到快照 */
  _saveCode() {
    const el = document.getElementById('code-output');
    const code = el.value;
    if (!code.trim()) {
      return globalUtils.warning('暂无代码可保存');
    }
    this._savedCodeSnapshot = code;
    this._codeDirty = false;
    const badge = document.getElementById('code-modified-badge');
    if (badge) badge.style.display = 'none';
    // 同步保存到 localStorage（版本管理）
    try {
      localStorage.setItem('hw_saved_code', code);
      localStorage.setItem('hw_saved_code_time', new Date().toLocaleString());
    } catch (e) { /* 忽略存储失败 */ }
    globalUtils.success('代码已保存');
  }

  _appendAIMsg(msg, type = 'info') {
    const wrap = document.getElementById('ai-output');
    // 清除"暂无 AI 消息"占位
    if (wrap.querySelector('.ai-msg')?.textContent === '暂无 AI 消息') wrap.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'ai-msg ' + (type === 'err' ? 'err' : type === 'ok' ? 'ok' : type === 'warn' ? 'warn' : '');
    el.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    wrap.appendChild(el);
    wrap.scrollTop = wrap.scrollHeight;
  }

  _currentMCUName() {
    const b = this.engine.boards[0];
    return b ? b.name : this.currentPlatform;
  }

  /* 收集画布连线作为 pinConfig（传给 AI 生成代码）
   * 返回格式：{ "LED1": { "sig": "D13", "gnd": "GND" }, "按钮1": { "signal": "D2", "vcc": "5V", "gnd": "GND" } }
   */
  _collectPinConfig() {
    const cfg = {};
    this.connTool.wires.forEach(w => {
      const fromObj = this.engine.findObj(w.from.objId);
      const toObj   = this.engine.findObj(w.to.objId);
      const fromPin = fromObj?.pins.find(p => p.id === w.from.pinId);
      const toPin   = toObj?.pins.find(p => p.id === w.to.pinId);
      if (!fromObj || !toObj || !fromPin || !toPin) return;

      // 确定哪一端是开发板，哪一端是元件
      const board = this.engine.boards[0];
      let compObj, compPin, boardPinName;
      if (board && fromObj.id === board.id) {
        compObj = toObj; compPin = toPin; boardPinName = fromPin.name;
      } else if (board && toObj.id === board.id) {
        compObj = fromObj; compPin = fromPin; boardPinName = toPin.name;
      } else {
        // 元件间连线，记录双方
        const fromName = fromObj.name || fromObj.type;
        const toName   = toObj.name   || toObj.type;
        cfg[fromName] = cfg[fromName] || {};
        cfg[fromName][fromPin.name] = `${toName}.${toPin.name}`;
        cfg[toName] = cfg[toName] || {};
        cfg[toName][toPin.name] = `${fromName}.${fromPin.name}`;
        return;
      }

      // 以元件名称为 key（支持同类型多个元件）
      const compName = compObj.name || compObj.type;
      cfg[compName] = cfg[compName] || {};
      cfg[compName][compPin.name] = boardPinName;
    });
    return cfg;
  }

  _clearCanvas() {
    // 清空画布（保留开发板）
    [...this.engine.components].forEach(c => this.engine.deleteObject(c));
    this.connTool.clearAll();
    // 清除连线 DOM
    this.engine.wireLayer.innerHTML = '';
    globalUtils.info('画布已清空');
  }

  /* 一键清除所有元件、开发板和连线（含仿真状态清理） */
  _clearAll() {
    // 停止仿真（如果正在运行）
    if (this.simulationController && this.simulationController.isRunning) {
      this.simulationController.stopSimulation();
    }
    // 逐个删除元件（触发撤销历史和级联连线清理）
    [...this.engine.components].forEach(c => this.engine.deleteObject(c));
    [...this.engine.boards].forEach(b => this.engine.deleteObject(b));
    // 清理残留连线 DOM
    this.connTool.clearAll();
    this.engine.wireLayer.innerHTML = '';
    // 清理仿真状态
    if (this.simStatusManager) this.simStatusManager.stopSimulation();
    // 重置 MCU 选择器
    const mcuSel = document.getElementById('mcu-select');
    if (mcuSel) mcuSel.value = '';
    globalUtils.success('画布已清空');
  }

  /* ============================================================
   * 主题切换（深/浅色），网格画布颜色同步变化
   * ============================================================ */
  _bindThemeToggle() {
    const btn = document.getElementById('btn-theme');
    btn.addEventListener('click', () => {
      const cur = document.body.classList.contains('theme-light') ? 'light' : 'dark';
      const next = cur === 'light' ? 'dark' : 'light';
      this._applyTheme(next);
      this._saveTheme(next);
      btn.title = next === 'light' ? '切换到深色主题' : '切换到浅色主题';
      globalUtils.info(`已切换到${next === 'light' ? '浅色' : '深色'}主题`);
    });
  }
  _loadTheme() {
    try { return localStorage.getItem('hw_integrated_theme') || 'dark'; }
    catch (e) { return 'dark'; }
  }
  _saveTheme(t) {
    try { localStorage.setItem('hw_integrated_theme', t); } catch (e) {}
  }
  _applyTheme(t) {
    if (t === 'light') {
      document.body.classList.add('theme-light');
    } else {
      document.body.classList.remove('theme-light');
    }
    requestAnimationFrame(() => {
      if (this.engine && typeof this.engine.render === 'function') {
        this.engine.render();
      }
    });
  }

  /* ============================================================
   * 笔记模块：自动保存到 LocalStorage
   * ============================================================ */
  _bindNotes() {
    const titleEl = document.getElementById('notes-title');
    const ta = document.getElementById('notes-content');
    const status = document.getElementById('notes-save-status');
    // 载入已存笔记
    try {
      const saved = JSON.parse(localStorage.getItem('hw_integrated_notes') || 'null');
      if (saved) {
        if (titleEl) titleEl.value = saved.title || '';
        if (ta) ta.value = saved.content || '';
      }
    } catch (e) {}
    let timer = null;
    const save = () => {
      try {
        localStorage.setItem('hw_integrated_notes', JSON.stringify({
          title: titleEl ? titleEl.value : '',
          content: ta ? ta.value : '',
          ts: Date.now()
        }));
        if (status) {
          status.textContent = '已自动保存 ' + new Date().toLocaleTimeString();
          status.style.color = 'var(--success)';
        }
      } catch (e) {
        if (status) { status.textContent = '保存失败'; status.style.color = 'var(--danger)'; }
      }
    };
    [titleEl, ta].forEach(el => {
      if (!el) return;
      el.addEventListener('input', () => {
        if (status) status.textContent = '编辑中...';
        if (timer) clearTimeout(timer);
        timer = setTimeout(save, 600);
      });
    });
  }
  _getNotesSnapshot() {
    const titleEl = document.getElementById('notes-title');
    const ta = document.getElementById('notes-content');
    return {
      title: titleEl ? titleEl.value : '',
      content: ta ? ta.value : ''
    };
  }

  /* ============================================================
   * 保存当前工程 / 历史工程管理
   * ============================================================ */
  _bindProjectHistory() {
    document.getElementById('btn-save-project').addEventListener('click', () => this._saveCurrentProject());
    document.getElementById('btn-history').addEventListener('click', () => this._openHistoryModal());
    document.getElementById('btn-exit-project').addEventListener('click', () => this._exitCurrentProject());
    // 历史弹窗内列表事件委托
    const listEl = document.getElementById('history-list');
    listEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const id = btn.dataset.id;
      const act = btn.dataset.act;
      if (act === 'open') this._loadProjectById(id);
      else if (act === 'export') this._exportProjectById(id);
      else if (act === 'del') this._deleteProjectById(id);
    });
  }
  _getProjects() {
    try { return JSON.parse(localStorage.getItem('hw_integrated_projects') || '[]'); }
    catch (e) { return []; }
  }
  _setProjects(arr) {
    localStorage.setItem('hw_integrated_projects', JSON.stringify(arr));
  }
  _snapshotCurrentProject() {
    return {
      platform: this.currentPlatform,
      boards: this.engine.boards.map(b => ({ ...b, _dom: undefined })),
      components: this.engine.components.map(c => ({ ...c, _dom: undefined })),
      wires: this.connTool.wires.map(w => ({
        from: `${w.from.objId}.${w.from.pinId}`,
        to:   `${w.to.objId}.${w.to.pinId}`,
        type: w.type, valid: w.valid
      })),
      code: (() => {
        const el = document.getElementById('code-output');
        return el ? el.value.trim() : '';
      })(),
      notes: this._getNotesSnapshot()
    };
  }
  _saveCurrentProject() {
    const name = prompt('请输入工程名称：', '工程_' + new Date().toLocaleString('zh-CN').replace(/[\/\s:]/g, '-'));
    if (!name) return;
    const proj = {
      id: 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      name,
      timestamp: new Date().toISOString(),
      data: this._snapshotCurrentProject()
    };
    const arr = this._getProjects();
    arr.unshift(proj);
    // 限制最多 50 条，避免 LocalStorage 溢出
    if (arr.length > 50) arr.length = 50;
    this._setProjects(arr);
    globalUtils.success(`工程 "${name}" 已保存`);
  }
  _openHistoryModal() {
    this._renderHistoryList();
    document.getElementById('history-modal').classList.add('show');
  }
  _renderHistoryList() {
    const listEl = document.getElementById('history-list');
    const arr = this._getProjects();
    if (!arr.length) {
      listEl.innerHTML = '<div class="history-empty">暂无历史工程，点击「💾 保存工程」存档当前画布</div>';
      return;
    }
    listEl.innerHTML = arr.map(p => {
      const d = p.data || {};
      const compCount = (d.components || []).length;
      const wireCount = (d.wires || []).length;
      const ts = p.timestamp ? new Date(p.timestamp).toLocaleString('zh-CN') : '';
      return `<div class="history-item">
        <div class="hi-main">
          <div class="hi-name">${this._esc(p.name)}</div>
          <div class="hi-meta">${this._esc(d.platform || '')} · ${compCount} 元件 · ${wireCount} 连线 · ${ts}</div>
        </div>
        <div class="hi-actions">
          <button class="hi-open" data-act="open" data-id="${p.id}">打开</button>
          <button class="hi-export" data-act="export" data-id="${p.id}">导出</button>
          <button class="hi-del" data-act="del" data-id="${p.id}">删除</button>
        </div>
      </div>`;
    }).join('');
  }
  _esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  _findProject(id) {
    return this._getProjects().find(p => p.id === id);
  }
  _loadProjectById(id) {
    const proj = this._findProject(id);
    if (!proj) return globalUtils.warning('工程不存在');
    const d = proj.data;
    // 清空画布
    [...this.engine.boards].forEach(b => this.engine.deleteObject(b));
    [...this.engine.components].forEach(c => this.engine.deleteObject(c));
    this.connTool.clearAll();
    this.engine.wireLayer.innerHTML = '';
    // 还原开发板
    this.currentPlatform = d.platform || 'arduino_uno';
    if (d.boards && d.boards.length) {
      d.boards.forEach(b => this.engine.addBoard({ ...b }));
    } else {
      this._switchBoard(this.currentPlatform);
    }
    // 还原元件
    (d.components || []).forEach(c => this.engine.addComponent({ ...c }));
    // 初始化元件仿真状态
    this._initComponentSimStatus();
    // 还原连线
    (d.wires || []).forEach(w => {
      const fromObj = this.engine.findObj(w.from.split('.')[0]);
      const toObj   = this.engine.findObj(w.to.split('.')[0]);
      if (fromObj && toObj) this.connTool.addWireFromSnapshot(fromObj, w.from.split('.')[1], toObj, w.to.split('.')[1], w.type, w.valid);
    });
    // 还原代码
    const codeEl = document.getElementById('code-output');
    if (d.code) {
      codeEl.className = 'code-box';
      codeEl.value = d.code;
    } else {
      codeEl.className = 'code-box empty';
      codeEl.value = '';
    }
    // 还原笔记
    if (d.notes) {
      const titleEl = document.getElementById('notes-title');
      const ta = document.getElementById('notes-content');
      if (titleEl) titleEl.value = d.notes.title || '';
      if (ta) ta.value = d.notes.content || '';
      try { localStorage.setItem('hw_integrated_notes', JSON.stringify({ ...d.notes, ts: Date.now() })); } catch (e) {}
    }
    document.getElementById('mcu-select').value = this.currentPlatform;
    document.getElementById('status-platform').textContent = (d.boards && d.boards[0] && d.boards[0].name) || this.currentPlatform;
    this.engine.resetView();
    document.getElementById('history-modal').classList.remove('show');
    document.getElementById('btn-exit-project').style.display = 'inline-flex';
    this.currentProjectId = id;
    globalUtils.success(`已打开工程 "${proj.name}"`);
  }
  _exitCurrentProject() {
    if (!confirm('确定要退出当前工程吗？所有未保存的更改将丢失。')) return;
    [...this.engine.boards].forEach(b => this.engine.deleteObject(b));
    [...this.engine.components].forEach(c => this.engine.deleteObject(c));
    this.connTool.clearAll();
    this.engine.wireLayer.innerHTML = '';
    this.currentPlatform = 'arduino_uno';
    this._switchBoard(this.currentPlatform);
    const codeEl = document.getElementById('code-output');
    codeEl.className = 'code-box empty';
    codeEl.value = '';
    const titleEl = document.getElementById('notes-title');
    const ta = document.getElementById('notes-content');
    if (titleEl) titleEl.value = '';
    if (ta) ta.value = '';
    document.getElementById('mcu-select').value = this.currentPlatform;
    document.getElementById('status-platform').textContent = this.currentPlatform;
    document.getElementById('btn-exit-project').style.display = 'none';
    this.currentProjectId = null;
    this.engine.resetView();
    globalUtils.info('已退出当前工程，恢复默认状态');
  }
  _exportProjectById(id) {
    const proj = this._findProject(id);
    if (!proj) return globalUtils.warning('工程不存在');
    const data = {
      type: 'integrated_project',
      version: '1.0',
      timestamp: new Date().toISOString(),
      data: proj.data
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${proj.name}_${Date.now()}.json`;
    a.click();
    globalUtils.success('工程已导出');
  }
  _deleteProjectById(id) {
    if (!confirm('确认删除此工程？删除后不可恢复。')) return;
    const arr = this._getProjects().filter(p => p.id !== id);
    this._setProjects(arr);
    this._renderHistoryList();
    globalUtils.info('已删除工程');
  }

  _exportProject() {
    const data = {
      type: 'integrated_project',
      version: '1.0',
      timestamp: new Date().toISOString(),
      data: {
        platform: this.currentPlatform,
        boards: this.engine.boards.map(b => ({ ...b, _dom: undefined })),
        components: this.engine.components.map(c => ({ ...c, _dom: undefined })),
        // 连线序列化为 AI 标准格式 {from:"objId.pinId", to:"objId.pinId"}
        wires: this.connTool.wires.map(w => ({
          from: `${w.from.objId}.${w.from.pinId}`,
          to:   `${w.to.objId}.${w.to.pinId}`,
          type: w.type, valid: w.valid
        })),
        code: document.getElementById('code-output').value
      }
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `project_${Date.now()}.json`;
    a.click();
    globalUtils.success('工程已导出');
  }
}