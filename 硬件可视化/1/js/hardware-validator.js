/* ==========================================================
 * 硬件规则校验引擎 - hardware-validator.js
 * 负责：引脚属性校验、资源冲突检测、电气违规检测
 * ==========================================================
 * 设计原则：
 *   - 不硬编码任何硬件参数，所有规则来自外部 JSON
 *   - 对接用户提供的 electrical_rule.json / resource_conflict.json
 *   - 通过 loadRules() 动态加载规则，未加载时使用空规则集（全部放行）
 * ========================================================== */

class HardwareValidator {
  /**
   * @param {HardwareStorage} storage 硬件存储实例
   */
  constructor(storage) {
    this.storage = storage;

    // 电气约束规则（引脚类型互连规则）
    this.electricalRules = [];
    // 资源冲突规则（总线/外设占用互斥）
    this.resourceConflicts = [];
    // 电流/电压阈值规则
    this.thresholdRules = [];

    // 违规记录（供画布标红使用）
    this.violations = [];

    // 规则加载状态
    this._loaded = false;
  }

  /* ============ 规则加载 ============ */
  /**
   * 加载外部规则JSON（对接 electrical_rule.json、resource_conflict.json）
   * @param {Object} ruleData 规则数据
   *   - electricalRules: Array<{fromType, toType, allowed, description}>
   *   - resourceConflicts: Array<{resource, pins, exclusive}>
   *   - thresholdRules: Array<{type, max, min, description}>
   */
  loadRules(ruleData = {}) {
    if (ruleData.electricalRules)   this.electricalRules  = ruleData.electricalRules;
    if (ruleData.resourceConflicts) this.resourceConflicts = ruleData.resourceConflicts;
    if (ruleData.thresholdRules)    this.thresholdRules   = ruleData.thresholdRules;
    this._loaded = true;
    console.log('[HardwareValidator] 规则已加载:',
      `电气${this.electricalRules.length}条 / 资源${this.resourceConflicts.length}条 / 阈值${this.thresholdRules.length}条`);
  }

  /** 从 LocalStorage 加载规则（用户校准参数优先） */
  loadFromStorage() {
    const rules = this.storage.getRules();
    this.loadRules({ electricalRules: rules });
  }

  /** 是否已加载规则 */
  isLoaded() { return this._loaded; }

  /* ============ 引脚属性校验 ============ */
  /**
   * 校验两个引脚是否允许连接（电气规则层面）
   * 优先级：本引擎规则 > storage默认规则
   * @param {Object} pinA 引脚A
   * @param {Object} pinB 引脚B
   * @returns {{allowed: boolean, reason: string, category: string}}
   */
  validatePinConnection(pinA, pinB) {
    if (!pinA || !pinB) {
      return { allowed: false, reason: '引脚不存在', category: 'null' };
    }
    if (pinA.locked || pinB.locked) {
      return { allowed: false, reason: '引脚已锁定（冲突）', category: 'locked' };
    }
    if (pinA.id === pinB.id) {
      return { allowed: false, reason: '不可连接自身', category: 'self' };
    }

    // 跨类型禁接：power/gnd/signal 三类核心引脚禁止跨类
    const coreTypes = ['power', 'ground', 'signal'];
    if (coreTypes.includes(pinA.type) && coreTypes.includes(pinB.type)) {
      if (pinA.type !== pinB.type) {
        const desc = `禁止跨类型接线：${pinA.type} ✕ ${pinB.type}`;
        return { allowed: false, reason: desc, category: 'cross_type' };
      }
    }

    // 应用外部加载的电气规则（双向匹配）
    if (this.electricalRules.length) {
      const match = this.electricalRules.find(r =>
        (r.fromType === pinA.type && r.toType === pinB.type) ||
        (r.fromType === pinB.type && r.toType === pinA.type)
      );
      if (match) {
        return {
          allowed: match.allowed,
          reason: match.allowed ? '合规连接' : (match.description || '规则禁止'),
          category: match.allowed ? 'ok' : 'rule_violation'
        };
      }
    }

    // 无明确规则时默认放行
    return { allowed: true, reason: '无明确约束，默认允许', category: 'ok' };
  }

  /* ============ 资源冲突检测 ============ */
  /**
   * 检测某引脚占用的资源是否与现有连线冲突（串口/PWM/I2C互斥）
   * @param {Object} pin 待检测引脚
   * @param {Array} existingWires 当前画布所有连线
   * @param {Array} allObjects 所有元件/开发板（用于查引脚）
   * @returns {{conflict: boolean, reason: string, conflictWith: string}}
   */
  validateResourceConflict(pin, existingWires, allObjects) {
    if (!pin || !pin.resource) {
      // 引脚未声明资源类型，无冲突
      return { conflict: false, reason: '', conflictWith: '' };
    }
    // 查找同一资源是否已被其他引脚占用
    for (const wire of existingWires) {
      const fromObj = allObjects.find(o => o.id === wire.from.objId);
      const toObj   = allObjects.find(o => o.id === wire.to.objId);
      const fromPin = fromObj?.pins.find(p => p.id === wire.from.pinId);
      const toPin   = toObj?.pins.find(p => p.id === wire.to.pinId);
      [fromPin, toPin].forEach(p => {
        if (p && p.resource === pin.resource && p.id !== pin.id) {
          // 检查是否在互斥列表中
          const conflictRule = this.resourceConflicts.find(r =>
            r.resource === pin.resource && r.exclusive
          );
          if (conflictRule) {
            return {
              conflict: true,
              reason: `资源 ${pin.resource} 已被 ${p.name} 占用（${conflictRule.description || '互斥'}）`,
              conflictWith: p.id
            };
          }
        }
      });
    }
    return { conflict: false, reason: '', conflictWith: '' };
  }

  /* ============ 电气违规检测 ============ */
  /**
   * 综合电气违规检测（短路/反接/过载）
   * @param {Object} pinA
   * @param {Object} pinB
   * @returns {{violation: boolean, type: string, reason: string}}
   */
  detectElectricalViolation(pinA, pinB) {
    // 1. 短路检测：power 直接接 ground
    if ((pinA.type === 'power' && pinB.type === 'ground') ||
        (pinA.type === 'ground' && pinB.type === 'power')) {
      return { violation: true, type: 'short_circuit',
               reason: '短路：电源直接接GND将造成短路' };
    }

    // 2. 反接检测：output 接 power（电流倒灌）
    if ((pinA.type === 'output' && pinB.type === 'power') ||
        (pinA.type === 'power' && pinB.type === 'output')) {
      return { violation: true, type: 'reverse_connection',
               reason: '反接：输出引脚接电源将导致电流倒灌' };
    }

    // 3. 过载检测：电压等级不匹配
    if (pinA.voltage && pinB.voltage &&
        pinA.voltage !== pinB.voltage &&
        pinA.voltage !== 'GND' && pinB.voltage !== 'GND') {
      // 数字化电压比较
      const vA = parseFloat(pinA.voltage);
      const vB = parseFloat(pinB.voltage);
      if (!isNaN(vA) && !isNaN(vB) && Math.abs(vA - vB) > 0.5) {
        return { violation: true, type: 'overload',
                 reason: `过载：电压等级不匹配 ${pinA.voltage} vs ${pinB.voltage}` };
      }
    }

    return { violation: false, type: '', reason: '' };
  }

  /* ============ 综合校验入口 ============ */
  /**
   * 综合校验一条连线（包含引脚规则 + 资源冲突 + 电气违规）
   * @param {Object} pinA
   * @param {Object} pinB
   * @param {Array} existingWires
   * @param {Array} allObjects
   * @returns {{valid: boolean, reason: string, category: string}}
   */
  validateWire(pinA, pinB, existingWires = [], allObjects = []) {
    // 1. 引脚属性规则
    const pinResult = this.validatePinConnection(pinA, pinB);
    if (!pinResult.allowed) {
      this._recordViolation(pinA, pinB, pinResult);
      return { valid: false, ...pinResult };
    }

    // 2. 电气违规检测
    const eResult = this.detectElectricalViolation(pinA, pinB);
    if (eResult.violation) {
      const result = { valid: false, reason: eResult.reason, category: eResult.type };
      this._recordViolation(pinA, pinB, result);
      return result;
    }

    // 3. 资源冲突检测
    const rResult = this.validateResourceConflict(pinA, existingWires, allObjects);
    if (rResult.conflict) {
      const result = { valid: false, reason: rResult.reason, category: 'resource_conflict' };
      this._recordViolation(pinA, pinB, result);
      return result;
    }

    return { valid: true, reason: '合规连接', category: 'ok' };
  }

  /** 记录违规（供画布查询标红） */
  _recordViolation(pinA, pinB, result) {
    this.violations.push({
      pinAId: pinA?.id, pinBId: pinB?.id,
      reason: result.reason, category: result.category,
      timestamp: Date.now()
    });
  }

  /** 清空违规记录 */
  clearViolations() { this.violations = []; }

  /** 获取所有违规记录 */
  getViolations() { return this.violations; }

  /**
   * 预留：批量校验整个画布所有连线
   * @param {Array} wires 连线列表
   * @param {Array} allObjects 所有元件/开发板
   * @returns {Array} 违规连线列表
   */
  validateAllWires(wires, allObjects) {
    const violations = [];
    wires.forEach(wire => {
      const fromObj = allObjects.find(o => o.id === wire.from.objId);
      const toObj   = allObjects.find(o => o.id === wire.to.objId);
      const fromPin = fromObj?.pins.find(p => p.id === wire.from.pinId);
      const toPin   = toObj?.pins.find(p => p.id === wire.to.pinId);
      const result = this.validateWire(fromPin, toPin, wires, allObjects);
      if (!result.valid) {
        violations.push({ wireId: wire.id, ...result });
      }
    });
    return violations;
  }
}

// 暴露到全局
window.HardwareValidator = HardwareValidator;
