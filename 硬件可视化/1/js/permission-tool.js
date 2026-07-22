/* ==========================================================
 * 双端权限控制工具 - permission-tool.js
 * 负责：学生端/教师端差异化权限控制
 * ==========================================================
 * 权限矩阵：
 *   - 学生端（student）：
 *       · 校准页面：仅查看，禁止编辑/新建/导出
 *       · 画布操作：可拖拽元件、连线、删除自己创建的对象
 *       · 硬件库：只读载入
 *   - 教师端（teacher）：
 *       · 校准页面：完整编辑/新建/导出硬件模板
 *       · 画布操作：全部权限
 *       · 硬件库：可编辑、可导入导出
 * ========================================================== */

class PermissionTool {
  /**
   * @param {'student'|'teacher'} role 当前用户角色
   */
  constructor(role) {
    this.role = role;
    // 权限定义表
    this.permissions = {
      student: {
        // 校准页面权限
        calibration: {
          view:        true,   // 查看参数
          edit:        false,  // 编辑参数
          create:      false,  // 新建硬件模板
          delete:      false,  // 删除模板
          export:      false,  // 导出JSON
          import:      false   // 导入JSON
        },
        // 画布操作权限
        canvas: {
          addComponent:  true,
          addBoard:      true,
          moveObject:    true,
          deleteObject:  true,
          lockObject:    true,
          duplicate:     true,
          drawWire:      true,
          deleteWire:    true
        },
        // 硬件库权限
        library: {
          load:    true,
          edit:    false,
          import:  false,
          export:  false
        },
        // 教师专属功能
        teacherOnly: {
          questionBank:    false,  // 题库
          grading:         false,  // 批改
          publishHomework: false   // 发布作业
        }
      },
      teacher: {
        calibration: {
          view: true, edit: true, create: true,
          delete: true, export: true, import: true
        },
        canvas: {
          addComponent: true, addBoard: true, moveObject: true,
          deleteObject: true, lockObject: true, duplicate: true,
          drawWire: true, deleteWire: true
        },
        library: {
          load: true, edit: true, import: true, export: true
        },
        teacherOnly: {
          questionBank:    true,
          grading:         true,
          publishHomework: true
        }
      }
    };
  }

  /**
   * 查询权限
   * @param {string} module 模块名：calibration/canvas/library/teacherOnly
   * @param {string} action 动作名
   * @returns {boolean}
   */
  can(module, action) {
    return !!(this.permissions[this.role] &&
              this.permissions[this.role][module] &&
              this.permissions[this.role][module][action]);
  }

  /** 当前角色 */
  getRole() { return this.role; }
  isStudent() { return this.role === 'student'; }
  isTeacher() { return this.role === 'teacher'; }

  /**
   * 应用权限到校准页面DOM
   * - 学生：禁用所有 input/textarea/button（除关闭按钮）
   * - 教师：全部可用
   * @param {HTMLElement} modal 校准弹窗根节点
   */
  applyToCalibrationModal(modal) {
    if (!modal) return;
    const editable = this.can('calibration', 'edit');
    const canCreate = this.can('calibration', 'create');
    const canExport = this.can('calibration', 'export');
    const canImport = this.can('calibration', 'import');

    // 输入控件
    modal.querySelectorAll('input, textarea, select').forEach(el => {
      el.disabled = !editable;
      el.style.opacity = editable ? '1' : '0.7';
      el.style.cursor = editable ? '' : 'not-allowed';
    });

    // 引脚表格操作按钮
    modal.querySelectorAll('#cal-add-pin, .pin-del').forEach(el => {
      el.disabled = !canCreate;
      el.style.display = canCreate ? '' : 'none';
    });

    // 底部按钮
    const saveBtn   = modal.querySelector('#cal-save');
    const exportBtn = modal.querySelector('#cal-export');
    const importBtn = modal.querySelector('#cal-import');
    if (saveBtn)   saveBtn.style.display   = editable ? '' : 'none';
    if (exportBtn) exportBtn.style.display = canExport ? '' : 'none';
    if (importBtn) importBtn.style.display = canImport ? '' : 'none';

    // 学生端顶部加只读标识
    let badge = modal.querySelector('.cal-readonly-badge');
    if (!editable && !badge) {
      badge = document.createElement('div');
      badge.className = 'cal-readonly-badge';
      badge.textContent = '只读模式（学生权限）';
      badge.style.cssText = 'position:absolute;top:12px;left:50%;transform:translateX(-50%);' +
                            'background:#e53e3e;color:#fff;padding:3px 10px;border-radius:12px;' +
                            'font-size:11px;z-index:10;';
      modal.querySelector('.calibration-panel').appendChild(badge);
    } else if (editable && badge) {
      badge.remove();
    }
  }

  /**
   * 应用权限到顶部工具栏
   * - 学生：隐藏校准入口（仅查看），仅显示基础画布工具
   * - 教师：显示校准入口
   * @param {HTMLElement} topBar 顶部栏
   */
  applyToTopBar(topBar) {
    if (!topBar) return;
    const calBtn = topBar.querySelector('#btn-calibrate');
    if (calBtn) {
      // 学生端：校准按钮文案改为"查看参数"
      if (this.isStudent()) {
        calBtn.textContent = '查看参数';
      } else {
        calBtn.textContent = '参数校准';
      }
    }
  }

  /**
   * 应用权限到左侧元件库面板
   * - 学生：可拖拽使用，但不能编辑库
   * - 教师：显示"管理元件库"按钮（后续阶段）
   * @param {HTMLElement} leftPanel
   */
  applyToLeftPanel(leftPanel) {
    if (!leftPanel) return;
    // 教师端增加管理入口（仅 UI 预留，功能后续阶段实现）
    if (this.isTeacher()) {
      let mgrBtn = leftPanel.querySelector('#btn-manage-lib');
      if (!mgrBtn) {
        const section = document.createElement('section');
        section.className = 'panel-section';
        section.innerHTML = `
          <h3>硬件库管理</h3>
          <button id="btn-manage-lib" class="cal-mini-btn" style="width:100%;margin-bottom:4px;">导入 board_lib.json</button>
          <button id="btn-manage-comp" class="cal-mini-btn" style="width:100%;">导入 component_lib.json</button>
        `;
        leftPanel.appendChild(section);
      }
    }
  }
}

// 暴露到全局
window.PermissionTool = PermissionTool;
