/* ==========================================================
 * 实训约束判定工具类 - constraint-judge.js
 * 负责：检查学生作业是否符合题目约束条件
 * ==========================================================
 * 复用阶段2硬件电气规则库（hardware-validator.js）
 * 不重新编写校验逻辑，仅做约束层面的判定
 * ========================================================== */

class ConstraintJudge {
  /**
   * @param {HardwareValidator} validator 电气规则校验器
   */
  constructor(validator) {
    this.validator = validator;
  }

  /**
   * 综合判定学生作业
   * @param {Object} homework 学生作业 {boards, components, wires, code, platform}
   * @param {Object} question 实训题目
   * @returns {Object} 判定报告
   */
  judgeAll(homework, question) {
    const result = {
      totalScore: 0,
      maxScore: 100,
      wiringScore: 0,
      codeScore: 0,
      constraintScore: 0,
      wiringErrors: [],
      codeErrors: [],
      constraintErrors: [],
      passed: false
    };

    // 1. 接线合规判定（复用 validator）
    const wiringResult = this.judgeWiring(homework, question);
    result.wiringScore = wiringResult.score;
    result.wiringErrors = wiringResult.errors;

    // 2. 代码完整性判定
    const codeResult = this.judgeCode(homework, question);
    result.codeScore = codeResult.score;
    result.codeErrors = codeResult.errors;

    // 3. 约束条件判定
    const constraintResult = this.judgeConstraints(homework, question);
    result.constraintScore = constraintResult.score;
    result.constraintErrors = constraintResult.errors;

    // 合计
    result.totalScore = result.wiringScore + result.codeScore + result.constraintScore;
    result.passed = result.totalScore >= 60;
    return result;
  }

  /* ============ 接线合规判定 ============ */
  /**
   * 判定接线：复用 validator 检查所有连线 + 比对参考答案
   */
  judgeWiring(homework, question) {
    const maxScore = question.scoringStandard?.wiring || 40;
    const errors = [];
    let score = maxScore;

    if (!homework.wires || homework.wires.length === 0) {
      errors.push({ type: 'no_wires', msg: '无任何连线', suggestion: '请根据实训要求完成接线' });
      return { score: 0, errors };
    }

    // 复用阶段2电气规则校验
    if (this.validator && this.validator.isLoaded()) {
      const allObjs = [...(homework.boards || []), ...(homework.components || [])];
      const violations = this.validator.validateAllWires(homework.wires, allObjs);
      violations.forEach(v => {
        errors.push({
          type: 'wiring_violation',
          msg: `连线违规：${v.reason || '电气规则冲突'}`,
          suggestion: '请检查引脚电压/类型匹配，修正反接/短路'
        });
        score -= Math.ceil(maxScore / Math.max(homework.wires.length, 1));
      });
    }

    // 比对参考答案连线数量（不强制完全一致，只检查关键连线）
    const refWires = question.referenceAnswer?.wires || [];
    if (refWires.length && homework.wires.length < refWires.length * 0.5) {
      errors.push({
        type: 'wiring_incomplete',
        msg: `连线数量不足：参考${refWires.length}条，实际${homework.wires.length}条`,
        suggestion: '请补全必要的电源/信号连线'
      });
      score -= 5;
    }

    return { score: Math.max(0, score), errors };
  }

  /* ============ 代码完整性判定 ============ */
  judgeCode(homework, question) {
    const maxScore = question.scoringStandard?.code || 40;
    const errors = [];
    let score = maxScore;
    const code = homework.code || '';

    if (!code.trim()) {
      errors.push({ type: 'no_code', msg: '代码为空', suggestion: '请生成或编写代码' });
      return { score: 0, errors };
    }

    // 基础语法检查
    const openBraces = (code.match(/\{/g) || []).length;
    const closeBraces = (code.match(/\}/g) || []).length;
    if (openBraces !== closeBraces) {
      errors.push({
        type: 'syntax_braces',
        msg: `花括号不匹配：{ ${openBraces}个 vs } ${closeBraces}个`,
        suggestion: '请检查函数体/语句块花括号闭合'
      });
      score -= 8;
    }

    const openParens = (code.match(/\(/g) || []).length;
    const closeParens = (code.match(/\)/g) || []).length;
    if (openParens !== closeParens) {
      errors.push({
        type: 'syntax_parens',
        msg: `圆括号不匹配：( ${openParens}个 vs ) ${closeParens}个`,
        suggestion: '请检查函数调用括号闭合'
      });
      score -= 5;
    }

    // 占位符未替换
    if (/\{\{.*?\}\}/.test(code)) {
      errors.push({
        type: 'placeholder_unfilled',
        msg: '代码中存在未替换的占位符 {{...}}',
        suggestion: '请重新生成代码确保引脚号已填充'
      });
      score -= 10;
    }

    // 平台一致性
    if (homework.platform && question.referenceAnswer?.platform
        && homework.platform !== question.referenceAnswer.platform) {
      errors.push({
        type: 'platform_mismatch',
        msg: `平台不一致：题目要求 ${question.referenceAnswer.platform}，学生使用 ${homework.platform}`,
        suggestion: '请切换到题目要求的平台重新生成代码'
      });
      score -= 10;
    }

    // 关键函数检查（按平台）
    const platform = homework.platform || 'arduino';
    const requiredFns = this._getRequiredFunctions(platform);
    requiredFns.forEach(fn => {
      if (!code.includes(fn)) {
        errors.push({
          type: 'missing_function',
          msg: `缺少关键函数：${fn}`,
          suggestion: `请确保包含 ${fn}(...)`
        });
        score -= 6;
      }
    });

    return { score: Math.max(0, score), errors };
  }

  /** 获取平台必需的关键函数 */
  _getRequiredFunctions(platform) {
    switch (platform) {
      case 'arduino':
      case 'esp32':
        return ['setup', 'loop', 'pinMode'];
      case 'stm32':
        return ['main', 'GPIO_Init', 'HAL_GPIO_WritePin'];
      case 'mcs51':
        return ['main', 'while'];
      default:
        return ['setup', 'loop'];
    }
  }

  /* ============ 约束条件判定 ============ */
  judgeConstraints(homework, question) {
    const maxScore = question.scoringStandard?.constraint || 20;
    const errors = [];
    let score = maxScore;
    const constraints = question.constraints || {};

    // 1. 开发板型号检查
    if (question.boardType && homework.boards?.length) {
      const boardMatch = homework.boards.some(b => b.type === question.boardType);
      if (!boardMatch) {
        errors.push({
          type: 'board_mismatch',
          msg: `开发板型号不符：要求 ${question.boardType}`,
          suggestion: '请使用题目指定的开发板型号'
        });
        score -= 8;
      }
    }

    // 2. 元件范围检查
    if (question.allowedComponents?.length && homework.components?.length) {
      const invalidComps = homework.components.filter(c =>
        !question.allowedComponents.includes(c.type) && !question.allowedComponents.includes(c.name)
      );
      if (invalidComps.length) {
        errors.push({
          type: 'invalid_component',
          msg: `使用了不允许的元件：${invalidComps.map(c => c.name).join('、')}`,
          suggestion: `仅允许使用：${question.allowedComponents.join('、')}`
        });
        score -= 6;
      }
    }

    // 3. 禁用引脚检查
    if (constraints.forbiddenPins?.length && homework.wires?.length) {
      homework.wires.forEach(w => {
        const fromPinName = this._extractPinName(w.from, homework);
        const toPinName = this._extractPinName(w.to, homework);
        [fromPinName, toPinName].forEach(pinName => {
          if (pinName && constraints.forbiddenPins.includes(pinName)) {
            errors.push({
              type: 'forbidden_pin_used',
              msg: `使用了禁用引脚：${pinName}`,
              suggestion: `请改用其他引脚，禁用列表：${constraints.forbiddenPins.join('、')}`
            });
            score -= 4;
          }
        });
      });
    }

    // 4. 外设数量上限检查
    if (constraints.maxPeripherals && homework.components?.length) {
      if (homework.components.length > constraints.maxPeripherals) {
        errors.push({
          type: 'too_many_peripherals',
          msg: `外设数量超限：使用${homework.components.length}个，上限${constraints.maxPeripherals}个`,
          suggestion: '请删除多余的外设元件'
        });
        score -= 5;
      }
    }

    return { score: Math.max(0, score), errors };
  }

  /** 从连线端点引用提取引脚名 */
  _extractPinName(endpoint, homework) {
    if (!endpoint) return null;
    // endpoint可能是 "{boardId}.{pinId}" 或 "{boardId}.{pinName}"
    if (typeof endpoint === 'string') {
      const [objId, pinId] = endpoint.split('.');
      const board = homework.boards?.find(b => b.id === objId);
      if (board) {
        const pin = board.pins?.find(p => p.id === pinId || p.name === pinId);
        return pin?.name;
      }
      return pinId;
    }
    return endpoint.pinName || endpoint.name;
  }
}

// 暴露到全局
window.ConstraintJudge = ConstraintJudge;
