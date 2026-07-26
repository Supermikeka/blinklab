/* ==========================================================
 * 硬件参数校准页面模块 - calibration-page.js
 * 负责：弹窗式校准页面、表单容器、LocalStorage读写、JSON导入导出
 * ==========================================================
 * 页面结构：
 *   1. 开发板基础信息（名称/型号/厂商/类型）
 *   2. 引脚编辑列表（增删改查：名称/类型/电压/坐标/锁定）
 *   3. 外设参数编辑区（JSON文本框）
 *   4. 底部操作：导入JSON、导出JSON、保存到本地
 * ========================================================== */

class CalibrationPage {
  /**
   * @param {HardwareStorage} storage 硬件存储实例
   */
  constructor(storage) {
    this.storage = storage;
    this.modal = null;
    this.currentBoard = null;  // 当前编辑的开发板
    this._ensureModal();
  }

  /** 创建弹窗DOM（仅创建一次） */
  _ensureModal() {
    if (document.getElementById('calibration-modal')) {
      this.modal = document.getElementById('calibration-modal');
      this._bindEvents();
      return;
    }
    const modal = document.createElement('div');
    modal.id = 'calibration-modal';
    modal.className = 'calibration-modal hidden';
    modal.innerHTML = `
      <div class="calibration-mask"></div>
      <div class="calibration-panel">
        <div class="calibration-header">
          <h3>硬件参数校准</h3>
          <button class="calibration-close" title="关闭">×</button>
        </div>
        <div class="calibration-body">

          <!-- 1. 开发板基础信息 -->
          <section class="cal-section">
            <h4>开发板基础信息</h4>
            <div class="cal-form" id="cal-board-info">
              <label>名称<input type="text" id="cal-name"/></label>
              <label>型号<input type="text" id="cal-model"/></label>
              <label>厂商<input type="text" id="cal-vendor"/></label>
              <label>类型<input type="text" id="cal-type"/></label>
              <label>宽度<input type="number" id="cal-width"/></label>
              <label>高度<input type="number" id="cal-height"/></label>
            </div>
          </section>

          <!-- 2. 引脚编辑列表 -->
          <section class="cal-section">
            <h4>
              <span>引脚编辑列表</span>
              <button id="cal-add-pin" class="cal-mini-btn">+ 新增引脚</button>
            </h4>
            <div class="cal-table-wrap">
              <table class="cal-table" id="cal-pin-table">
                <thead>
                  <tr>
                    <th>引脚名</th><th>类型</th><th>电压</th>
                    <th>X</th><th>Y</th><th>锁定</th><th>操作</th>
                  </tr>
                </thead>
                <tbody id="cal-pin-tbody"></tbody>
              </table>
            </div>
          </section>

          <!-- 3. 外设参数编辑区 -->
          <section class="cal-section">
            <h4>外设参数编辑区（JSON）</h4>
            <textarea id="cal-peripherals" class="cal-textarea"
              placeholder='{"key":"value"}'></textarea>
          </section>

        </div>
        <div class="calibration-footer">
          <button id="cal-import" class="cal-btn">导入JSON</button>
          <button id="cal-export" class="cal-btn">导出JSON</button>
          <button id="cal-save"   class="cal-btn primary">保存到本地</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    this.modal = modal;
    this._bindEvents();
  }

  /** 绑定弹窗内事件 */
  _bindEvents() {
    this.modal.querySelector('.calibration-close').addEventListener('click', () => this.close());
    this.modal.querySelector('.calibration-mask').addEventListener('click', () => this.close());
    this.modal.querySelector('#cal-add-pin').addEventListener('click', () => this._addPinRow({}));
    this.modal.querySelector('#cal-save').addEventListener('click', () => this.save());
    this.modal.querySelector('#cal-export').addEventListener('click', () => this.exportJSON());
    this.modal.querySelector('#cal-import').addEventListener('click', () => this.importJSON());
  }

  /** 打开校准页面 */
  open(board) {
    this.currentBoard = board || {
      id: this.storage.uid('board'),
      name: '', type: '', info: {}, peripherals: {}, pins: [],
      width: 240, height: 160
    };
    this.modal.classList.remove('hidden');
    this._fillForm();
  }

  /**
   * 用模板打开校准页面（第六阶段演示用）
   * @param {Object} template 演示模板结构
   */
  openWithTemplate(template) {
    this.currentBoard = {
      id: this.storage.uid('board'),
      name: template.boardName || template.templateName,
      type: template.boardType || '',
      info: {
        model: template.boardName,
        vendor: '自定义（演示）',
        description: template.description
      },
      peripherals: template.electricalParams || {},
      pins: (template.pins || []).map(p => ({
        id: this.storage.uid('pin'),
        name: p.name, type: p.type, voltage: p.voltage,
        x: 20, y: 0, maxCurrent: p.maxCurrent, supported: p.supported
      })),
      width: 240, height: 160,
      notes: template.notes
    };
    this.modal.classList.remove('hidden');
    this._fillForm();
  }

  /** 关闭弹窗 */
  close() {
    this.modal.classList.add('hidden');
  }

  /** 用当前开发板数据填充表单 */
  _fillForm() {
    const b = this.currentBoard;
    this.modal.querySelector('#cal-name').value   = b.name || '';
    this.modal.querySelector('#cal-model').value  = b.info?.model || '';
    this.modal.querySelector('#cal-vendor').value = b.info?.vendor || '';
    this.modal.querySelector('#cal-type').value   = b.type || '';
    this.modal.querySelector('#cal-width').value  = b.width || 240;
    this.modal.querySelector('#cal-height').value = b.height || 160;

    const tbody = this.modal.querySelector('#cal-pin-tbody');
    tbody.innerHTML = '';
    (b.pins || []).forEach(pin => this._addPinRow(pin));

    this.modal.querySelector('#cal-peripherals').value =
      b.peripherals ? JSON.stringify(b.peripherals, null, 2) : '';
  }

  /** 添加一行引脚编辑 */
  _addPinRow(pin) {
    const tbody = this.modal.querySelector('#cal-pin-tbody');
    const tr = document.createElement('tr');
    const types = ['power', 'signal', 'ground', 'input', 'output', 'analog'];
    tr.innerHTML = `
      <td><input type="text" class="pin-name" value="${pin.name || ''}"/></td>
      <td><select class="pin-type">
        ${types.map(t => `<option value="${t}" ${pin.type === t ? 'selected' : ''}>${t}</option>`).join('')}
      </select></td>
      <td><input type="text" class="pin-voltage" value="${pin.voltage || ''}"/></td>
      <td><input type="number" class="pin-x" value="${pin.x ?? 0}"/></td>
      <td><input type="number" class="pin-y" value="${pin.y ?? 0}"/></td>
      <td><input type="checkbox" class="pin-locked" ${pin.locked ? 'checked' : ''}/></td>
      <td><button class="cal-mini-btn danger pin-del">删</button></td>
    `;
    tr.querySelector('.pin-del').addEventListener('click', () => tr.remove());
    tbody.appendChild(tr);
  }

  /** 收集表单数据为开发板结构体 */
  _collectForm() {
    const pins = [];
    this.modal.querySelectorAll('#cal-pin-tbody tr').forEach(tr => {
      pins.push({
        id: this.storage.uid('pin'),
        name: tr.querySelector('.pin-name').value.trim(),
        type: tr.querySelector('.pin-type').value,
        voltage: tr.querySelector('.pin-voltage').value.trim(),
        x: parseFloat(tr.querySelector('.pin-x').value) || 0,
        y: parseFloat(tr.querySelector('.pin-y').value) || 0,
        locked: tr.querySelector('.pin-locked').checked
      });
    });
    let peripherals = {};
    try {
      peripherals = JSON.parse(this.modal.querySelector('#cal-peripherals').value || '{}');
    } catch (e) {
      alert('外设参数JSON格式错误：' + e.message);
      return null;
    }
    return {
      id: this.currentBoard.id,
      name: this.modal.querySelector('#cal-name').value.trim(),
      type: this.modal.querySelector('#cal-type').value.trim(),
      width: parseInt(this.modal.querySelector('#cal-width').value) || 240,
      height: parseInt(this.modal.querySelector('#cal-height').value) || 160,
      info: {
        model: this.modal.querySelector('#cal-model').value.trim(),
        vendor: this.modal.querySelector('#cal-vendor').value.trim()
      },
      pins,
      peripherals
    };
  }

  /** 保存到LocalStorage */
  save() {
    const data = this._collectForm();
    if (!data) return;
    // 写入校准库
    const cal = this.storage.getCalibration();
    cal[data.id] = data;
    this.storage.saveCalibration(cal);

    // 同步更新画布上的开发板（如果存在）
    if (window.canvasEngine) {
      const exist = window.canvasEngine.boards.find(b => b.id === data.id);
      if (exist) {
        Object.assign(exist, data);
        if (exist._dom) {
          exist._dom.remove();
          delete exist._dom;
          window.canvasEngine._renderBoard(exist);
        }
      }
    }
    alert('已保存到本地存储');
    this.close();
  }

  /** 导出当前表单为JSON文件 */
  exportJSON() {
    const data = this._collectForm();
    if (!data) return;
    this.storage.downloadJSON(data, `calibration_${data.name || 'board'}_${Date.now()}.json`);
  }

  /** 导入JSON覆盖当前表单 */
  async importJSON() {
    try {
      const data = await this.storage.pickJSONFile();
      this.currentBoard = { ...this.currentBoard, ...data };
      this._fillForm();
      alert('导入成功，请确认后保存');
    } catch (e) {
      alert('导入失败：' + e.message);
    }
  }
}

// 暴露到全局
window.CalibrationPage = CalibrationPage;
