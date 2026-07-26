/* ==========================================================
 * 全局工具模块 - global-utils.js
 * 第五阶段：统一Toast提示、加载遮罩、文件读写、本地存储清理
 * ========================================================== */

class GlobalUtils {
  constructor() {
    this.toastContainer = null;
    this.loadingOverlay = null;
    this._initContainers();
  }

  /* ============ 初始化挂载点 ============ */
  _initContainers() {
    // 仅在DOM ready后挂载，否则延后到首次调用
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => this._mount());
    } else {
      this._mount();
    }
  }

  _mount() {
    if (!this.toastContainer) {
      this.toastContainer = document.createElement('div');
      this.toastContainer.className = 'toast-container';
      document.body.appendChild(this.toastContainer);
    }
    if (!this.loadingOverlay) {
      this.loadingOverlay = document.createElement('div');
      this.loadingOverlay.className = 'loading-overlay hidden';
      this.loadingOverlay.innerHTML = `
        <div class="loading-spinner"></div>
        <div class="loading-text">处理中...</div>
      `;
      document.body.appendChild(this.loadingOverlay);
    }
  }

  /* ============ Toast 提示 ============ */
  /**
   * 显示Toast提示
   * @param {string} msg 消息
   * @param {string} type 类型：success|error|warning|info
   * @param {number} duration 持续时间（毫秒）
   */
  toast(msg, type = 'info', duration = 2500) {
    this._mount();
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
      <span class="toast-icon">${this._toastIcon(type)}</span>
      <span class="toast-msg">${msg}</span>
    `;
    this.toastContainer.appendChild(toast);
    // 触发淡入
    requestAnimationFrame(() => toast.classList.add('show'));
    // 自动消失
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  success(msg, duration) { return this.toast(msg, 'success', duration); }
  error(msg, duration)   { return this.toast(msg, 'error', duration); }
  warning(msg, duration) { return this.toast(msg, 'warning', duration); }
  info(msg, duration)    { return this.toast(msg, 'info', duration); }

  _toastIcon(type) {
    return {
      success: '✓', error: '✕', warning: '⚠', info: 'ℹ'
    }[type] || 'ℹ';
  }

  /* ============ 加载状态遮罩 ============ */
  /**
   * 显示加载遮罩
   * @param {string} text 提示文字
   */
  showLoading(text = '处理中...') {
    this._mount();
    this.loadingOverlay.querySelector('.loading-text').textContent = text;
    this.loadingOverlay.classList.remove('hidden');
  }

  /** 隐藏加载遮罩 */
  hideLoading() {
    if (this.loadingOverlay) this.loadingOverlay.classList.add('hidden');
  }

  /* ============ 统一确认弹窗（替代原生confirm） ============ */
  /**
   * 显示确认弹窗
   * @param {string} title 标题
   * @param {string} message 内容
   * @param {Object} opts {okText, cancelText, danger}
   * @returns {Promise<boolean>}
   */
  confirm(title, message, opts = {}) {
    return new Promise(resolve => {
      const modal = document.createElement('div');
      modal.className = 'calibration-modal';
      modal.innerHTML = `
        <div class="calibration-mask"></div>
        <div class="calibration-panel" style="max-width:380px;">
          <div class="calibration-header">
            <h3>${title}</h3>
            <button class="calibration-close">×</button>
          </div>
          <div class="calibration-body">
            <p style="margin:0;color:var(--color-text-dim);font-size:13px;line-height:1.6;">${message}</p>
          </div>
          <div class="calibration-footer">
            <button class="cal-btn primary ${opts.danger ? 'danger' : ''}" id="confirm-ok">${opts.okText || '确认'}</button>
            <button class="cal-btn" id="confirm-cancel">${opts.cancelText || '取消'}</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      const close = (result) => { modal.remove(); resolve(result); };
      modal.querySelector('.calibration-close').onclick  = () => close(false);
      modal.querySelector('.calibration-mask').onclick   = () => close(false);
      modal.querySelector('#confirm-cancel').onclick     = () => close(false);
      modal.querySelector('#confirm-ok').onclick         = () => close(true);
    });
  }

  /* ============ 文件读写统一封装 ============ */
  /**
   * 导出标准JSON文件
   * @param {string} type 文件类型：template|homework|calibration|report
   * @param {Object} data 数据
   * @param {string} filename 文件名
   */
  exportFile(type, data, filename) {
    const wrapper = {
      type: type,
      version: '1.0',
      timestamp: new Date().toISOString(),
      data: data
    };
    const blob = new Blob([JSON.stringify(wrapper, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || `${type}_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    this.success('文件已导出：' + a.download);
  }

  /**
   * 导入JSON文件（带类型校验）
   * @param {string} expectedType 期望的文件类型
   * @returns {Promise<Object>} 解析后的data字段
   */
  async importFile(expectedType) {
    const raw = await this._pickJSONFile();
    if (expectedType && raw.type !== expectedType) {
      throw new Error(`文件类型不匹配，期望 "${expectedType}"，实际 "${raw.type}"`);
    }
    return raw.data || raw;
  }

  /** 原始JSON文件读取（无类型校验） */
  async _pickJSONFile() {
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

  /* ============ 本地存储管理 ============ */
  /**
   * 列出所有本应用相关的LocalStorage键
   */
  listStorageKeys() {
    const keys = [];
    const prefixes = ['hw_', 'hw_student_', 'hw_teacher_', 'hw_question_bank', 'hw_grading_reports'];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (prefixes.some(p => k.startsWith(p))) {
        keys.push({
          key: k,
          size: (localStorage.getItem(k) || '').length,
          sizeText: this._formatSize((localStorage.getItem(k) || '').length)
        });
      }
    }
    return keys;
  }

  /**
   * 清理指定前缀的本地存储
   * @param {string} scope 'student'|'teacher'|'all'
   */
  async clearStorage(scope = 'all') {
    const target = scope === 'student' ? 'hw_student_'
                 : scope === 'teacher' ? 'hw_teacher_'
                 : 'hw_';
    const keys = this.listStorageKeys().filter(item => item.key.startsWith(target));
    if (!keys.length) {
      this.info('无可清理的存储数据');
      return;
    }
    const ok = await this.confirm(
      '清理本地存储',
      `将清理 ${keys.length} 项${scope === 'student' ? '学生端' : scope === 'teacher' ? '教师端' : '全部'}数据，操作不可恢复，是否继续？`,
      { okText: '清理', danger: true }
    );
    if (!ok) return;
    keys.forEach(item => localStorage.removeItem(item.key));
    this.success('已清理 ' + keys.length + ' 项数据');
  }

  _formatSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(2) + ' MB';
  }

  /* ============ 防抖/节流工具 ============ */
  static debounce(fn, delay = 200) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), delay);
    };
  }

  static throttle(fn, delay = 100) {
    let last = 0;
    return function (...args) {
      const now = Date.now();
      if (now - last >= delay) {
        last = now;
        fn.apply(this, args);
      }
    };
  }
}

// 暴露到全局
window.GlobalUtils = GlobalUtils;
window.globalUtils = new GlobalUtils();
