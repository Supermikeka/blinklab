/* ==========================================================
 * 硬件存储模块 - hardware-storage.js
 * 负责：本地数据结构定义、LocalStorage读写、JSON导入导出、电气约束规则容器
 * ==========================================================
 * 数据结构预定义（等待对接标准JSON）：
 *   - Pin          引脚结构体
 *   - Component    元件结构体
 *   - Board        开发板结构体
 *   - ElectricalRule 电气约束规则
 * ========================================================== */

/**
 * @typedef {Object} Pin 引脚结构体
 * @property {string}  id       引脚唯一ID
 * @property {string}  name     引脚名称（如 D13、GND、5V）
 * @property {string}  type     引脚类型：'power'|'signal'|'ground'|'input'|'output'|'analog'
 * @property {number}  x        引脚在元件本地坐标系X
 * @property {number}  y        引脚在元件本地坐标系Y
 * @property {boolean} locked   是否锁定（冲突引脚灰色不可接）
 * @property {string}  voltage  电压等级（如 '5V'、'3.3V'、'GND'）
 */

/**
 * @typedef {Object} Component 元件结构体
 * @property {string}  id          元件唯一ID
 * @property {string}  type        元件类型（如 'led'、'resistor'、'sensor'）
 * @property {string}  name        显示名称
 * @property {string}  svgContent  SVG字符串内容（预留对接用户库）
 * @property {number}  x           画布坐标X
 * @property {number}  y           画布坐标Y
 * @property {number}  width       元件宽度
 * @property {number}  height      元件高度
 * @property {Pin[]}   pins        引脚列表
 * @property {boolean} locked      是否锁定
 * @property {number}  layer       图层层级（数值越大越靠上）
 * @property {Object}  params      元件参数（阻值/电压等，预留扩展）
 */

/**
 * @typedef {Object} Board 开发板结构体
 * @property {string}  id           开发板唯一ID
 * @property {string}  type         开发板类型（如 'arduino_uno'、'esp32'）
 * @property {string}  name         显示名称
 * @property {string}  svgContent   SVG字符串内容（预留对接用户库）
 * @property {number}  x            画布坐标X
 * @property {number}  y            画布坐标Y
 * @property {number}  width        宽度
 * @property {number}  height       高度
 * @property {Pin[]}   pins         引脚列表
 * @property {Object}  info         基础信息（型号、厂商等）
 * @property {Object}  peripherals  外设参数配置
 * @property {boolean} locked       是否锁定
 * @property {number}  layer        图层层级
 */

/**
 * @typedef {Object} ElectricalRule 电气约束规则
 * @property {string}  id          规则ID
 * @property {string}  name        规则名称
 * @property {string}  fromType    源引脚类型
 * @property {string}  toType      目标引脚类型
 * @property {boolean} allowed     是否允许连接
 * @property {string}  description 规则描述
 */

class HardwareStorage {
  /**
   * @param {string} [scope='shared'] 存储命名空间：'student'|'teacher'|'shared'
   * 第五阶段：分端隔离，学生端工程、教师端题库互不干扰
   */
  constructor(scope = 'shared') {
    this.scope = scope;
    // 分端独立命名空间前缀（shared 与历史数据兼容）
    const prefix = scope === 'student' ? 'hw_student_'
                 : scope === 'teacher' ? 'hw_teacher_'
                 : 'hw_';
    // LocalStorage键名统一管理
    this.STORAGE_KEYS = {
      COMPONENTS:   prefix + 'components',    // 画布元件列表
      BOARDS:       prefix + 'boards',        // 画布开发板列表
      RULES:        'hw_rules',               // 规则全局共享（教师下发）
      CALIBRATION:  prefix + 'calibration',   // 校准参数库
      CANVAS_STATE: prefix + 'canvas_state'   // 画布视口状态
    };

    // 默认电气约束规则（底层规则，等待用户后续覆盖）
    this.defaultRules = [
      { id: 'rule_001', name: '电源禁接信号',  fromType: 'power',  toType: 'signal',  allowed: false, description: '电源引脚不可直接连接信号引脚' },
      { id: 'rule_002', name: '电源禁接输入',  fromType: 'power',  toType: 'input',   allowed: false, description: '电源引脚不可直接连接输入引脚' },
      { id: 'rule_003', name: '电源禁接输出',  fromType: 'power',  toType: 'output',  allowed: false, description: '电源引脚不可直接连接输出引脚' },
      { id: 'rule_004', name: '输入不可互连',  fromType: 'input',  toType: 'input',   allowed: false, description: '两个输入引脚不可直接相连' },
      { id: 'rule_005', name: '输出可接输入',  fromType: 'output', toType: 'input',   allowed: true,  description: '输出引脚可连接输入引脚' },
      { id: 'rule_006', name: '地线通用',     fromType: 'ground', toType: 'ground',  allowed: true,  description: 'GND引脚可互相连接形成公共地' },
      { id: 'rule_007', name: '电源禁短接GND', fromType: 'power',  toType: 'ground',  allowed: false, description: '电源直接接GND将造成短路' },
      { id: 'rule_008', name: '模拟可接模拟', fromType: 'analog',  toType: 'analog',  allowed: true,  description: '模拟引脚可互连进行信号传递' }
    ];

    this.initDefaultStorage();
  }

  /** 初始化默认存储（仅写入尚未存在的键） */
  initDefaultStorage() {
    if (!localStorage.getItem(this.STORAGE_KEYS.RULES)) {
      this.saveRules(this.defaultRules);
    }
  }

  /* ============ 通用读写 ============ */
  read(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      console.error('[HardwareStorage] 读取失败:', key, e);
      return null;
    }
  }
  write(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
      return true;
    } catch (e) {
      console.error('[HardwareStorage] 写入失败:', key, e);
      return false;
    }
  }

  /* ============ 元件管理 ============ */
  getComponents()         { return this.read(this.STORAGE_KEYS.COMPONENTS) || []; }
  saveComponents(list)    { return this.write(this.STORAGE_KEYS.COMPONENTS, list); }
  addComponent(comp)      { const l = this.getComponents(); l.push(comp); return this.saveComponents(l); }
  updateComponent(id, p)  {
    const l = this.getComponents();
    const i = l.findIndex(c => c.id === id);
    if (i >= 0) { l[i] = { ...l[i], ...p }; return this.saveComponents(l); }
    return false;
  }
  removeComponent(id)     { return this.saveComponents(this.getComponents().filter(c => c.id !== id)); }

  /* ============ 开发板管理 ============ */
  getBoards()             { return this.read(this.STORAGE_KEYS.BOARDS) || []; }
  saveBoards(list)        { return this.write(this.STORAGE_KEYS.BOARDS, list); }
  addBoard(board)         { const l = this.getBoards(); l.push(board); return this.saveBoards(l); }
  updateBoard(id, p)      {
    const l = this.getBoards();
    const i = l.findIndex(b => b.id === id);
    if (i >= 0) { l[i] = { ...l[i], ...p }; return this.saveBoards(l); }
    return false;
  }
  removeBoard(id)         { return this.saveBoards(this.getBoards().filter(b => b.id !== id)); }

  /* ============ 电气约束规则 ============ */
  getRules()              { return this.read(this.STORAGE_KEYS.RULES) || this.defaultRules; }
  saveRules(list)         { return this.write(this.STORAGE_KEYS.RULES, list); }

  /**
   * 校验两引脚是否允许连接
   * @param {Pin} pinA
   * @param {Pin} pinB
   * @returns {{allowed: boolean, reason: string}}
   */
  validateConnection(pinA, pinB) {
    if (!pinA || !pinB) return { allowed: false, reason: '引脚不存在' };
    if (pinA.locked || pinB.locked) return { allowed: false, reason: '引脚已锁定' };
    if (pinA.id === pinB.id) return { allowed: false, reason: '不可连接自身' };
    const rules = this.getRules();
    // 双向匹配规则
    const match = rules.find(r =>
      (r.fromType === pinA.type && r.toType === pinB.type) ||
      (r.fromType === pinB.type && r.toType === pinA.type)
    );
    if (match) return { allowed: match.allowed, reason: match.allowed ? '合规连接' : match.description };
    return { allowed: true, reason: '无明确约束，默认允许' };
  }

  /* ============ 校准参数 ============ */
  getCalibration()        { return this.read(this.STORAGE_KEYS.CALIBRATION) || {}; }
  saveCalibration(data)   { return this.write(this.STORAGE_KEYS.CALIBRATION, data); }

  /* ============ 画布状态 ============ */
  getCanvasState()        { return this.read(this.STORAGE_KEYS.CANVAS_STATE); }
  saveCanvasState(state)  { return this.write(this.STORAGE_KEYS.CANVAS_STATE, state); }

  /* ============ JSON 导入导出 ============ */
  /** 导出全部数据 */
  exportAllJSON() {
    return {
      version: '1.0',
      timestamp: new Date().toISOString(),
      components: this.getComponents(),
      boards: this.getBoards(),
      rules: this.getRules(),
      calibration: this.getCalibration()
    };
  }

  /** 仅导出校准相关数据 */
  exportCalibrationJSON() {
    return {
      version: '1.0',
      timestamp: new Date().toISOString(),
      boards: this.getBoards(),
      rules: this.getRules(),
      calibration: this.getCalibration()
    };
  }

  /** 导入数据覆盖本地 */
  importJSON(data) {
    try {
      if (!data || typeof data !== 'object') return false;
      if (data.components)  this.saveComponents(data.components);
      if (data.boards)      this.saveBoards(data.boards);
      if (data.rules)       this.saveRules(data.rules);
      if (data.calibration) this.saveCalibration(data.calibration);
      return true;
    } catch (e) {
      console.error('[HardwareStorage] 导入失败:', e);
      return false;
    }
  }

  /** 触发浏览器下载JSON文件 */
  downloadJSON(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || `hardware_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /** 弹出文件选择框读取JSON */
  pickJSONFile() {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) { reject(new Error('未选择文件')); return; }
        const reader = new FileReader();
        reader.onload = (ev) => {
          try { resolve(JSON.parse(ev.target.result)); }
          catch (err) { reject(new Error('JSON解析失败')); }
        };
        reader.onerror = () => reject(new Error('文件读取失败'));
        reader.readAsText(file);
      };
      input.click();
    });
  }

  /** 生成唯一ID（前缀+时间戳+随机） */
  uid(prefix = 'id') {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

// 暴露到全局供其他模块使用
window.HardwareStorage = HardwareStorage;
window.hardwareStorage = new HardwareStorage();
