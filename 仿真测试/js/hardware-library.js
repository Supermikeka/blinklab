/* ==========================================================
 * 硬件库加载器 - hardware-library.js
 * 负责：硬件库加载优先级管理、内置库静态容器、外部JSON导入入口
 * ==========================================================
 * 加载优先级：
 *   1. LocalStorage 自定义校准参数（hw_calibration 中的自定义模板）
 *   2. LocalStorage 已导入的 board_lib / component_lib
 *   3. 内置静态硬件库（本文件内置，等待用户后续录入板卡参数）
 * ========================================================== */

class HardwareLibrary {
  /**
   * @param {HardwareStorage} storage 硬件存储实例
   */
  constructor(storage) {
    this.storage = storage;

    // 内置静态硬件库容器（等待用户录入板卡参数后填充）
    // 字段结构对齐 Board / Component 结构体
    this.builtinBoards = [
      // 示例占位（用户后续覆盖）：
      // {
      //   id: 'builtin_arduino_uno',
      //   type: 'arduino_uno',
      //   name: 'Arduino Uno',
      //   svgContent: '',  // 待录入SVG
      //   width: 240, height: 160,
      //   info: { model: 'Uno', vendor: 'Arduino' },
      //   peripherals: {},
      //   pins: [...]
      // }
    ];
    this.builtinComponents = [
      // 示例占位：
      // { id: 'builtin_led', type: 'led', name: 'LED', svgContent: '', width: 40, height: 40, pins: [...] }
    ];

    // LocalStorage键名
    this.KEYS = {
      BOARD_LIB: 'hw_board_lib',         // 导入的board_lib.json
      COMPONENT_LIB: 'hw_component_lib'  // 导入的component_lib.json
    };
  }

  /* ============ 开发板库读取（按优先级） ============ */
  /**
   * 读取开发板库（优先级：LocalStorage自定义 > LocalStorage导入库 > 内置库）
   * @returns {Array} 开发板列表
   */
  getBoards() {
    // 1. LocalStorage 自定义校准参数
    const calibration = this.storage.getCalibration();
    const customBoards = Object.values(calibration).filter(b => b && b.id);

    // 2. LocalStorage 已导入的 board_lib
    const importedLib = this.storage.read(this.KEYS.BOARD_LIB) || [];

    // 3. 内置静态库
    const builtin = this.builtinBoards;

    // 合并去重（按 type 优先取自定义 > 导入 > 内置）
    const merged = [];
    const seenTypes = new Set();
    [...customBoards, ...importedLib, ...builtin].forEach(b => {
      if (!seenTypes.has(b.type)) {
        merged.push(b);
        seenTypes.add(b.type);
      }
    });
    return merged;
  }

  /* ============ 元件库读取（按优先级） ============ */
  getComponents() {
    const importedLib = this.storage.read(this.KEYS.COMPONENT_LIB) || [];
    const builtin = this.builtinComponents;
    const merged = [];
    const seenTypes = new Set();
    [...importedLib, ...builtin].forEach(c => {
      if (!seenTypes.has(c.type)) {
        merged.push(c);
        seenTypes.add(c.type);
      }
    });
    return merged;
  }

  /* ============ 导入外部 JSON ============ */
  /**
   * 导入 board_lib.json
   * @param {Array} data 开发板库数组
   */
  importBoardLib(data) {
    if (!Array.isArray(data)) {
      console.error('[HardwareLibrary] board_lib 必须是数组');
      return false;
    }
    return this.storage.write(this.KEYS.BOARD_LIB, data);
  }

  /**
   * 导入 component_lib.json
   * @param {Array} data 元件库数组
   */
  importComponentLib(data) {
    if (!Array.isArray(data)) {
      console.error('[HardwareLibrary] component_lib 必须是数组');
      return false;
    }
    return this.storage.write(this.KEYS.COMPONENT_LIB, data);
  }

  /* ============ 通过文件选择器导入 ============ */
  async importBoardLibFromFile() {
    try {
      const data = await this.storage.pickJSONFile();
      this.importBoardLib(data);
      return true;
    } catch (e) {
      console.error('[HardwareLibrary] 导入board_lib失败:', e.message);
      return false;
    }
  }

  async importComponentLibFromFile() {
    try {
      const data = await this.storage.pickJSONFile();
      this.importComponentLib(data);
      return true;
    } catch (e) {
      console.error('[HardwareLibrary] 导入component_lib失败:', e.message);
      return false;
    }
  }

  /* ============ 按类型查找 ============ */
  findBoardByType(type) {
    return this.getBoards().find(b => b.type === type);
  }
  findComponentByType(type) {
    return this.getComponents().find(c => c.type === type);
  }

  /* ============ 内置库注册（供用户后续录入） ============ */
  /**
   * 注册内置开发板（用户后续可调用此方法录入内置板卡参数）
   * @param {Object|Array} board 开发板或数组
   */
  registerBuiltinBoard(board) {
    if (Array.isArray(board)) {
      this.builtinBoards.push(...board);
    } else {
      this.builtinBoards.push(board);
    }
  }

  /**
   * 注册内置元件
   * @param {Object|Array} comp 元件或数组
   */
  registerBuiltinComponent(comp) {
    if (Array.isArray(comp)) {
      this.builtinComponents.push(...comp);
    } else {
      this.builtinComponents.push(comp);
    }
  }

  /* ============ 渲染左侧库面板 ============ */
  /**
   * 将硬件库渲染到左侧面板
   * @param {HTMLElement} boardContainer 开发板列表容器
   * @param {HTMLElement} compContainer  元件列表容器
   */
  renderToPanel(boardContainer, compContainer) {
    if (boardContainer) {
      const boards = this.getBoards();
      boardContainer.innerHTML = '';
      if (!boards.length) {
        boardContainer.innerHTML = '<div class="panel-placeholder">等待导入 board_lib.json</div>';
      } else {
        boards.forEach(b => {
          const item = document.createElement('div');
          item.className = 'panel-item';
          item.draggable = true;
          item.dataset.type = 'board';
          item.dataset.boardType = b.type;
          item.textContent = b.name;
          boardContainer.appendChild(item);
        });
      }
    }
    if (compContainer) {
      const comps = this.getComponents();
      compContainer.innerHTML = '';
      if (!comps.length) {
        compContainer.innerHTML = '<div class="panel-placeholder">等待导入 component_lib.json</div>';
      } else {
        comps.forEach(c => {
          const item = document.createElement('div');
          item.className = 'panel-item';
          item.draggable = true;
          item.dataset.type = 'component';
          item.dataset.compType = c.type;
          item.textContent = c.name;
          compContainer.appendChild(item);
        });
      }
    }
  }
}

// 暴露到全局
window.HardwareLibrary = HardwareLibrary;
