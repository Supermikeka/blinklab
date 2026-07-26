/* ==========================================================
 * 题库管理模块 - question-bank.js
 * 负责：实训题目本地存储、新建/编辑/删除/导出
 * ==========================================================
 * 实训题目数据结构：
 *   {
 *     "id": "q_xxx",
 *     "type": "training_template",
 *     "title": "LED频闪实训",
 *     "description": "实训要求描述",
 *     "boardType": "arduino_uno",       // 限定开发板型号
 *     "allowedComponents": ["led","button","buzzer"],  // 可用元件范围
 *     "constraints": {
 *       "forbiddenPins": ["D0","D1"],   // 禁用引脚
 *       "maxPeripherals": 5,            // 外设数量上限
 *       "stepByStepGuide": true         // 分步引导开关
 *     },
 *     "scoringStandard": {
 *       "wiring": 40,        // 接线分
 *       "code": 40,          // 代码分
 *       "constraint": 20     // 约束分
 *     },
 *     "steps": ["步骤1", "步骤2"],       // 分步引导内容
 *     "referenceAnswer": {
 *       "wires": [...],      // 标准接线
 *       "code": "...",       // 标准代码
 *       "platform": "arduino"
 *     },
 *     "createdAt": "2026-07-20T...",
 *     "updatedAt": "..."
 *   }
 * ========================================================== */

class QuestionBank {
  /**
   * @param {HardwareStorage} storage 存储实例
   */
  constructor(storage) {
    this.storage = storage;
    // LocalStorage键名
    this.STORAGE_KEY = 'hw_question_bank';
    this.questions = this._load();
  }

  /* ============ 本地存储 ============ */
  _load() {
    return this.storage.read(this.STORAGE_KEY) || [];
  }
  _save() {
    return this.storage.write(this.STORAGE_KEY, this.questions);
  }

  /* ============ CRUD ============ */
  /** 获取全部题目 */
  getAll() { return this.questions; }

  /** 按ID查找 */
  getById(id) { return this.questions.find(q => q.id === id); }

  /**
   * 新建实训题目
   * @param {Object} data 题目数据
   * @returns {Object} 创建后的题目
   */
  create(data) {
    const question = {
      id: this.storage.uid('q'),
      type: 'training_template',
      title: data.title || '未命名实训',
      description: data.description || '',
      boardType: data.boardType || '',
      allowedComponents: data.allowedComponents || [],
      constraints: {
        forbiddenPins: data.constraints?.forbiddenPins || [],
        maxPeripherals: data.constraints?.maxPeripherals || 10,
        stepByStepGuide: data.constraints?.stepByStepGuide || false
      },
      scoringStandard: data.scoringStandard || { wiring: 40, code: 40, constraint: 20 },
      steps: data.steps || [],
      referenceAnswer: data.referenceAnswer || { wires: [], code: '', platform: 'arduino' },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.questions.push(question);
    this._save();
    return question;
  }

  /**
   * 更新题目
   * @param {string} id 题目ID
   * @param {Object} patch 更新字段
   */
  update(id, patch) {
    const q = this.getById(id);
    if (!q) return null;
    Object.assign(q, patch, { updatedAt: new Date().toISOString() });
    this._save();
    return q;
  }

  /**
   * 删除题目
   * @param {string} id 题目ID
   */
  remove(id) {
    this.questions = this.questions.filter(q => q.id !== id);
    return this._save();
  }

  /* ============ 导出 ============ */
  /**
   * 导出单个实训模板JSON（下发学生）
   * @param {string} id 题目ID
   */
  exportTemplate(id) {
    const q = this.getById(id);
    if (!q) return;
    // 转换为学生端可用的实训模板格式（去除参考答案）
    const template = {
      type: 'training_template',
      id: q.id,
      title: q.title,
      description: q.description,
      boardType: q.boardType,
      allowedComponents: q.allowedComponents,
      constraints: q.constraints,
      steps: q.steps,
      scoringStandard: q.scoringStandard,
      createdAt: q.createdAt
    };
    const filename = `实训_${q.title}_${Date.now()}.json`;
    this.storage.downloadJSON(template, filename);
  }

  /**
   * 导出全部题库为JSON
   */
  exportAll() {
    const filename = `题库备份_${new Date().toISOString().slice(0, 10)}.json`;
    this.storage.downloadJSON(this.questions, filename);
  }

  /**
   * 导入题库JSON
   * @param {Array} data 题目数组
   */
  importAll(data) {
    if (!Array.isArray(data)) return false;
    this.questions = data;
    return this._save();
  }

  /* ============ 题库列表渲染 ============ */
  /**
   * 渲染题目列表到指定容器
   * @param {HTMLElement} container 容器
   * @param {Function} onItemClick 点击回调 (question) => {}
   */
  renderList(container, onItemClick) {
    if (!container) return;
    container.innerHTML = '';
    if (!this.questions.length) {
      container.innerHTML = '<div class="side-placeholder">题库为空<br>点击下方按钮新建实训</div>';
    } else {
      this.questions.forEach(q => {
        const item = document.createElement('div');
        item.className = 'side-question-item';
        item.dataset.id = q.id;
        item.innerHTML = `
          <div class="side-item-title">${q.title}</div>
          <div class="side-item-meta">
            <span>${q.boardType || '未指定板卡'}</span>
            <span class="side-item-status pending">${q.allowedComponents.length}元件</span>
          </div>
        `;
        item.onclick = () => onItemClick && onItemClick(q);
        container.appendChild(item);
      });
    }
  }
}

// 暴露到全局
window.QuestionBank = QuestionBank;
