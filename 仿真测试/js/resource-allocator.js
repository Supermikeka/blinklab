/* ==========================================================
 * 资源重分配工具 - resource-allocator.js
 * 第五阶段：新增元件/修改引脚后自动重新分配全部空闲外设
 * ==========================================================
 * 职责：
 *   1. 扫描所有开发板空闲引脚
 *   2. 扫描所有元件待连接引脚
 *   3. 按规则（GND→GND, 信号→输入/输出）智能匹配
 *   4. 调用 ConnectionTool 自动添加合规连线
 *   5. 触发代码重新生成
 * ========================================================== */

class ResourceAllocator {
  /**
   * @param {CanvasEngine} engine
   * @param {ConnectionTool} connTool
   * @param {HardwareValidator} validator
   * @param {AiRecommender} aiRecommender AI推演器（用于触发代码重生成）
   */
  constructor(engine, connTool, validator, aiRecommender) {
    this.engine = engine;
    this.connTool = connTool;
    this.validator = validator;
    this.aiRec = aiRecommender;
  }

  /**
   * 全局重分配资源
   * @param {Object} opts {dryRun: 只扫描不实际接线}
   * @returns {Object} {assigned, skipped, conflicts}
   */
  reallocateAll(opts = {}) {
    const dryRun = opts.dryRun || false;
    const result = { assigned: [], skipped: [], conflicts: [] };

    // 1. 收集所有开发板引脚（标记是否已被占用）
    const boardPins = this._collectBoardPins();

    // 2. 收集所有元件引脚（按 GND / 信号 排序优先级）
    const compPins = this._collectComponentPins();

    // 3. 优先匹配 GND（电源地）
    compPins.ground.forEach(compPin => {
      const boardPin = boardPins.ground.find(p => !p.used);
      if (boardPin) {
        if (!dryRun) this._connect(boardPin, compPin);
        boardPin.used = true;
        result.assigned.push({ type: 'ground', board: boardPin.name, component: compPin.name });
      } else {
        result.conflicts.push({ type: 'no_ground', msg: `开发板无可用 GND 引脚，元件 ${compPin.compName} 未接地` });
      }
    });

    // 4. 匹配电源（5V/3.3V）
    compPins.power.forEach(compPin => {
      const boardPin = boardPins.power.find(p => !p.used && p.voltage === compPin.voltage);
      if (boardPin) {
        if (!dryRun) this._connect(boardPin, compPin);
        boardPin.used = true;
        result.assigned.push({ type: 'power', board: boardPin.name, component: compPin.name });
      } else {
        result.conflicts.push({ type: 'no_power', msg: `开发板无 ${compPin.voltage} 电源，元件 ${compPin.compName} 未供电` });
      }
    });

    // 5. 匹配信号引脚（output→signal/input，input→signal/output）
    compPins.signal.forEach(compPin => {
      const compatibleTypes = compPin.direction === 'output' ? ['signal', 'analog'] : ['signal', 'analog'];
      const boardPin = boardPins.signal.find(p => !p.used && compatibleTypes.includes(p.type));
      if (boardPin) {
        // 复用底层校验
        const valid = this.validator.validatePinConnection(boardPin.pin, compPin.pin);
        if (valid.allowed) {
          if (!dryRun) this._connect(boardPin, compPin);
          boardPin.used = true;
          result.assigned.push({ type: 'signal', board: boardPin.name, component: compPin.name });
        } else {
          result.skipped.push({ type: 'invalid', msg: `${boardPin.name}→${compPin.name} ${valid.reason}` });
        }
      } else {
        result.conflicts.push({ type: 'no_signal', msg: `开发板无可用信号引脚，元件 ${compPin.compName}.${compPin.name} 未连接` });
      }
    });

    // 6. 触发代码重生成
    if (!dryRun && result.assigned.length && this.aiRec) {
      this._regenerateCode();
    }

    console.log('[ResourceAllocator] 重分配完成', result);
    return result;
  }

  /* ============ 收集引脚 ============ */
  _collectBoardPins() {
    const buckets = { power: [], ground: [], signal: [] };
    this.engine.boards.forEach(board => {
      (board.pins || []).forEach(pin => {
        // 检查是否已被现有连线占用
        const isUsed = this.connTool.wires.some(w =>
          (w.from === `${board.id}.${pin.id}`) || (w.to === `${board.id}.${pin.id}`)
        );
        const entry = {
          board: board.id, boardName: board.name,
          pin: pin, id: pin.id, name: pin.name,
          type: pin.type, voltage: pin.voltage,
          used: isUsed || pin.locked
        };
        if (pin.type === 'power') buckets.power.push(entry);
        else if (pin.type === 'ground') buckets.ground.push(entry);
        else buckets.signal.push(entry);
      });
    });
    return buckets;
  }

  _collectComponentPins() {
    const buckets = { power: [], ground: [], signal: [] };
    this.engine.components.forEach(comp => {
      (comp.pins || []).forEach(pin => {
        // 跳过已连接的引脚
        const isConnected = this.connTool.wires.some(w =>
          (w.from === `${comp.id}.${pin.id}`) || (w.to === `${comp.id}.${pin.id}`)
        );
        if (isConnected) return;
        const direction = (pin.type === 'output' || pin.type === 'input') ? pin.type : 'input';
        const entry = {
          component: comp.id, compName: comp.name,
          pin: pin, id: pin.id, name: pin.name,
          type: pin.type, voltage: pin.voltage,
          direction: direction
        };
        if (pin.type === 'input' && (pin.voltage === '5V' || pin.voltage === '3.3V')) buckets.power.push(entry);
        else if (pin.type === 'output' && (pin.voltage === 'GND' || pin.name === '-')) buckets.ground.push(entry);
        else buckets.signal.push(entry);
      });
    });
    return buckets;
  }

  /** 执行连线 */
  _connect(boardPin, compPin) {
    // 复用 ConnectionTool.addAIWires 接口（浅蓝高亮AI连线）
    this.connTool.addAIWires([{
      from: `${boardPin.board}.${boardPin.id}`,
      to: `${compPin.component}.${compPin.id}`
    }]);
  }

  /** 重新生成代码 */
  _regenerateCode() {
    // 简化版：扫描画布推断场景，重新调用AI推演生成代码
    if (!this.aiRec) return;
    const scenarios = this.aiRec.recommendScenarios();
    if (scenarios.length) {
      const sc = scenarios[0];
      try {
        const code = this.aiRec.generateCode(sc, this.connTool.wires);
        if (this.aiRec.onCodeGenerated) this.aiRec.onCodeGenerated(code, sc);
      } catch (e) {
        console.warn('[ResourceAllocator] 代码重生成失败', e);
      }
    }
  }

  /**
   * 检测当前资源使用情况
   */
  getResourceUsage() {
    const boardPins = this._collectBoardPins();
    return {
      power:  { total: boardPins.power.length,  used: boardPins.power.filter(p => p.used).length },
      ground: { total: boardPins.ground.length, used: boardPins.ground.filter(p => p.used).length },
      signal: { total: boardPins.signal.length, used: boardPins.signal.filter(p => p.used).length },
      components: this.engine.components.length
    };
  }
}

// 暴露到全局
window.ResourceAllocator = ResourceAllocator;
