/* ==========================================================
 * 实训模板导入/作业导出模块 - training-io.js
 * 负责：导入教师下发的实训JSON、导出完整工程文件
 * ==========================================================
 * 实训模板JSON结构（教师下发）：
 *   {
 *     "type": "training_template",
 *     "title": "LED频闪实训",
 *     "board": { ...开发板结构体 },
 *     "constraints": { "requiredComponents": ["led"], "forbiddenPins": [...] },
 *     "description": "实训要求描述"
 *   }
 *
 * 作业导出JSON结构（学生提交）：
 *   {
 *     "type": "student_homework",
 *     "student": "学号/姓名",
 *     "templateTitle": "对应实训标题",
 *     "boards": [...], "components": [...],
 *     "wires": [...],
 *     "code": "生成的代码",
 *     "platform": "arduino",
 *     "timestamp": "提交时间"
 *   }
 * ========================================================== */

class TrainingIO {
  /**
   * @param {HardwareStorage} storage 存储实例
   * @param {CanvasEngine} engine 画布引擎
   * @param {ConnectionTool} connTool 连线工具
   */
  constructor(storage, engine, connTool) {
    this.storage = storage;
    this.engine = engine;
    this.connTool = connTool;

    // 当前加载的实训模板
    this.currentTemplate = null;
    // 学生信息（可后续扩展为输入框）
    this.studentInfo = { id: '', name: '' };
  }

  /* ============ 实训模板导入 ============ */
  /**
   * 从文件导入实训模板
   */
  async importTemplate() {
    try {
      const data = await this.storage.pickJSONFile();
      if (data.type !== 'training_template') {
        alert('JSON格式错误：不是实训模板（缺少 type: "training_template"）');
        return false;
      }
      this.currentTemplate = data;
      this._applyTemplate(data);
      alert(`实训模板已加载：${data.title || '未命名'}\n${data.description || ''}`);
      return true;
    } catch (e) {
      alert('导入失败：' + e.message);
      return false;
    }
  }

  /** 将实训模板应用到画布 */
  _applyTemplate(template) {
    // 清空当前画布
    this._clearCanvas();

    // 加载指定开发板
    if (template.board) {
      this.engine.addBoard({
        ...template.board,
        x: template.board.x || 100,
        y: template.board.y || 100
      });
    }

    // 应用硬件约束（标记禁止引脚为锁定）
    if (template.constraints && template.constraints.forbiddenPins) {
      const board = this.engine.boards[0];
      if (board) {
        template.constraints.forbiddenPins.forEach(pinName => {
          const pin = board.pins.find(p => p.name === pinName);
          if (pin) pin.locked = true;
        });
      }
    }
  }

  /** 清空画布 */
  _clearCanvas() {
    // 删除所有元件和开发板
    [...this.engine.components].forEach(c => this.engine.deleteObject(c));
    [...this.engine.boards].forEach(b => this.engine.deleteObject(b));
    this.connTool.clearAll();
  }

  /* ============ 作业导出 ============ */
  /**
   * 导出完整工程文件
   * @param {string} code 当前生成的代码
   * @param {string} platform 目标平台
   */
  exportHomework(code, platform) {
    if (!this.studentInfo.id && !this.studentInfo.name) {
      // 弹窗输入学生信息
      this._promptStudentInfo(() => this.exportHomework(code, platform));
      return;
    }

    // 收集画布数据（去除 _dom 等运行时字段）
    const cleanBoards = this.engine.boards.map(b => this._sanitize(b));
    const cleanComps  = this.engine.components.map(c => this._sanitize(c));
    const cleanWires  = this.connTool.wires.map(w => ({
      id: w.id, from: w.from, to: w.to, valid: w.valid, reason: w.reason, type: w.type
    }));

    const homework = {
      type: 'student_homework',
      student: this.studentInfo,
      templateTitle: this.currentTemplate?.title || '自由练习',
      boards: cleanBoards,
      components: cleanComps,
      wires: cleanWires,
      code: code,
      platform: platform,
      canvasState: this.engine.viewport,
      timestamp: new Date().toISOString()
    };

    const filename = `作业_${this.studentInfo.id || 'anon'}_${this.currentTemplate?.title || 'practice'}_${Date.now()}.json`;
    this.storage.downloadJSON(homework, filename);
    alert('作业已导出：' + filename);
  }

  /** 去除运行时字段（_dom 等） */
  _sanitize(obj) {
    const copy = { ...obj };
    delete copy._dom;
    return copy;
  }

  /** 弹窗输入学生信息 */
  _promptStudentInfo(callback) {
    const modal = document.createElement('div');
    modal.className = 'calibration-modal';
    modal.innerHTML = `
      <div class="calibration-mask"></div>
      <div class="calibration-panel" style="max-width:380px;">
        <div class="calibration-header">
          <h3>学生信息</h3>
          <button class="calibration-close">×</button>
        </div>
        <div class="calibration-body">
          <div class="cal-form">
            <label>学号<input type="text" id="stu-id" value="${this.studentInfo.id}"/></label>
            <label>姓名<input type="text" id="stu-name" value="${this.studentInfo.name}"/></label>
          </div>
        </div>
        <div class="calibration-footer">
          <button class="cal-btn primary" id="stu-confirm">确认</button>
          <button class="cal-btn" id="stu-cancel">取消</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector('.calibration-close').onclick = close;
    modal.querySelector('.calibration-mask').onclick = close;
    modal.querySelector('#stu-cancel').onclick = close;
    modal.querySelector('#stu-confirm').onclick = () => {
      this.studentInfo.id = modal.querySelector('#stu-id').value.trim();
      this.studentInfo.name = modal.querySelector('#stu-name').value.trim();
      close();
      if (callback) callback();
    };
  }

  /* ============ 画布本地存档 ============ */
  /**
   * 保存当前画布到 LocalStorage
   */
  saveCanvasArchive() {
    const archive = {
      boards: this.engine.boards.map(b => this._sanitize(b)),
      components: this.engine.components.map(c => this._sanitize(c)),
      wires: this.connTool.wires.map(w => ({
        id: w.id, from: w.from, to: w.to, valid: w.valid, reason: w.reason, type: w.type
      })),
      viewport: this.engine.viewport,
      timestamp: new Date().toISOString()
    };
    this.storage.saveComponents(archive.components);
    this.storage.saveBoards(archive.boards);
    this.storage.saveCanvasState(archive);
    alert('画布已存档');
  }

  /**
   * 从 LocalStorage 恢复画布
   */
  loadCanvasArchive() {
    const archive = this.storage.getCanvasState();
    if (!archive) {
      alert('无本地存档');
      return;
    }
    this._clearCanvas();
    if (archive.boards) archive.boards.forEach(b => this.engine.addBoard(b));
    if (archive.components) archive.components.forEach(c => this.engine.addComponent(c));
    if (archive.wires) this.connTool.addAIWires(archive.wires);
    if (archive.viewport) {
      this.engine.viewport = archive.viewport;
      this.engine.render();
    }
    alert('画布已恢复');
  }

  /** 获取当前模板信息 */
  getCurrentTemplate() { return this.currentTemplate; }
}

// 暴露到全局
window.TrainingIO = TrainingIO;
