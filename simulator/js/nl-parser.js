/* ==========================================================
 * 自然语言解析模块 - nl-parser.js
 * 第五阶段：全局自然语言指令完整解析，支持文字描述自动生成硬件工程
 * ==========================================================
 * 解析流程：
 *   1. 词法分析：分词、识别关键词
 *   2. 意图识别：判断用户想做什么（创建/查询/批改/导出等）
 *   3. 实体抽取：识别元件类型、引脚名、平台、场景等
 *   4. 动作构建：生成可执行的动作对象
 * ========================================================== */

class NlParser {
  /**
   * @param {Object} ctx 上下文 {aiRecommender, engine, trainingIO, gradingEngine, questionBank, calibrationPage, platform}
   */
  constructor(ctx) {
    this.ctx = ctx;

    // 元件同义词字典
    this.componentKeywords = {
      led:       ['led', '灯', '发光二极管', '灯泡', '指示灯'],
      button:    ['按键', '按钮', '开关', 'button', 'key', '触发'],
      buzzer:    ['蜂鸣器', '蜂鸣', 'buzzer', '报警器', '喇叭'],
      resistor:  ['电阻', 'resistor', '限流电阻'],
      sensor:    ['传感器', 'sensor', '光敏', '热敏', '温湿度'],
      light_sensor: ['光敏电阻', '光感', '光照'],
      temp_sensor:  ['温度传感器', '温敏'],
      servo:     ['舵机', 'servo', '马达'],
      motor:     ['电机', '马达', 'motor'],
      display:   ['显示屏', 'oled', 'lcd', '屏幕']
    };

    // 场景同义词字典
    this.scenarioKeywords = {
      led_blink:      ['闪烁', '频闪', 'blink', '闪灯', '一闪一闪'],
      button_led:     ['按键点灯', '按键控制灯', '按键开关灯', '按一下亮'],
      buzzer_alarm:   ['蜂鸣器报警', '蜂鸣器响', '报警'],
      pwm_dimming:    ['呼吸灯', '调光', 'pwm', '渐变'],
      sensor_read:    ['读取传感器', '传感器读取', '采集数据'],
      traffic_light:  ['交通灯', '红绿灯']
    };

    // 平台同义词字典
    this.platformKeywords = {
      arduino: ['arduino', 'uno', 'mega'],
      esp32:   ['esp32', 'esp-32', 'nodemcu-32'],
      stm32:   ['stm32', 'stm', 'hal'],
      mcs51:   ['51', 'mcs51', 'stc89', 'at89']
    };

    // 动作关键词字典
    this.actionKeywords = {
      generate:   ['生成', '创建', '新建', '添加', '做个', '做一个', '搭一个', '实现'],
      wire:       ['接线', '布线', '连线', '连接', '接上'],
      grade:      ['批改', '批阅', '评分', '打分', '检查作业'],
      export:     ['导出', '下载', '保存为文件', '备份'],
      import:     ['导入', '加载', '打开文件'],
      clear:      ['清空', '清除', '删除全部', '重置画布'],
      validate:   ['校验', '检查', '纠错', '检查错误'],
      calibrate:  ['校准', '参数', '配置参数'],
      question:   ['出题', '题目', '新建实训', '编辑题目']
    };
  }

  /**
   * 解析自然语言指令
   * @param {string} text 用户输入
   * @returns {Object} {action, scenario, components, platform, rawText}
   */
  parse(text) {
    const lower = (text || '').toLowerCase().trim();
    if (!lower) return { action: 'noop', rawText: text };

    // 1. 识别动作
    const action = this._matchAction(lower);
    // 2. 识别场景
    const scenario = this._matchScenario(lower);
    // 3. 识别元件
    const components = this._matchComponents(lower);
    // 4. 识别平台
    const platform = this._matchPlatform(lower);

    return { action, scenario, components, platform, rawText: text };
  }

  /**
   * 执行解析后的指令
   * @param {Object} parsed 解析结果
   * @returns {boolean} 是否成功执行
   */
  execute(parsed) {
    if (!parsed || parsed.action === 'noop') return false;
    const { action, scenario, components, platform } = parsed;
    const ctx = this.ctx;

    // 平台切换优先
    if (platform && ctx.aiRecommender && ctx.aiRecommender.getPlatform() !== platform) {
      ctx.aiRecommender.setPlatform(platform);
    }

    switch (action) {
      case 'generate':  return this._execGenerate(scenario, components);
      case 'grade':     return this._execGrade();
      case 'export':    return this._execExport(parsed.rawText);
      case 'import':    return this._execImport();
      case 'clear':     return this._execClear();
      case 'validate':  return this._execValidate();
      case 'calibrate': return this._execCalibrate();
      case 'question':  return this._execQuestion();
      default:          return false;
    }
  }

  /** 一站式：解析+执行 */
  run(text) {
    const parsed = this.parse(text);
    if (parsed.action === 'noop') {
      window.globalUtils?.warning('请输入有效指令');
      return false;
    }
    return this.execute(parsed);
  }

  /* ============ 关键词匹配 ============ */
  _matchAction(lower) {
    for (const [action, words] of Object.entries(this.actionKeywords)) {
      if (words.some(w => lower.includes(w))) return action;
    }
    // 如果没有明确动作但有场景词，默认为生成
    if (this._matchScenario(lower)) return 'generate';
    return 'unknown';
  }

  _matchScenario(lower) {
    for (const [id, words] of Object.entries(this.scenarioKeywords)) {
      if (words.some(w => lower.includes(w))) return id;
    }
    return null;
  }

  _matchComponents(lower) {
    const found = [];
    for (const [type, words] of Object.entries(this.componentKeywords)) {
      if (words.some(w => lower.includes(w))) {
        // 去重
        if (!found.find(c => c.type === type)) {
          found.push({ type, name: this._componentDisplayName(type) });
        }
      }
    }
    return found;
  }

  _matchPlatform(lower) {
    for (const [id, words] of Object.entries(this.platformKeywords)) {
      if (words.some(w => lower.includes(w))) return id;
    }
    return null;
  }

  _componentDisplayName(type) {
    return { led:'LED', button:'按键', buzzer:'蜂鸣器', resistor:'电阻',
             sensor:'传感器', light_sensor:'光敏电阻', temp_sensor:'温度传感器',
             servo:'舵机', motor:'电机', display:'显示屏' }[type] || type;
  }

  /* ============ 动作执行 ============ */
  _execGenerate(scenario, components) {
    const ctx = this.ctx;
    if (!ctx.engine) { window.globalUtils?.error('画布未就绪'); return false; }
    if (!ctx.engine.boards.length) {
      window.globalUtils?.warning('请先拖入开发板');
      return false;
    }
    // 如果识别到具体场景，直接调用AI推演对应场景
    if (scenario && ctx.aiRecommender) {
      const sc = ctx.aiRecommender.scenarios.find(s => s.id === scenario);
      if (sc) {
        const result = ctx.aiRecommender.autoWire(sc);
        if (result.success) {
          const code = ctx.aiRecommender.generateCode(sc, result.wires);
          if (ctx.aiRecommender.onCodeGenerated) ctx.aiRecommender.onCodeGenerated(code, sc);
          window.globalUtils?.success('AI 已完成自动布线和代码生成：' + sc.name);
          return true;
        } else {
          window.globalUtils?.error('自动布线失败：' + result.reason);
          return false;
        }
      }
    }
    // 否则弹出AI推荐窗口
    if (ctx.aiRecommender) {
      ctx.aiRecommender.executeFullPipeline();
      return true;
    }
    return false;
  }

  _execGrade() {
    const btn = document.getElementById('btn-batch-grade');
    if (btn) { btn.click(); return true; }
    window.globalUtils?.warning('请使用教师端进行批改');
    return false;
  }

  _execExport(rawText) {
    // 根据原始文本判断导出类型
    const lower = rawText.toLowerCase();
    if (lower.includes('作业')) {
      const btn = document.getElementById('btn-export-homework');
      if (btn) { btn.click(); return true; }
    }
    if (lower.includes('模板')) {
      const btn = document.getElementById('btn-export-template');
      if (btn) { btn.click(); return true; }
    }
    if (lower.includes('报告')) {
      const btn = document.getElementById('btn-export-reports');
      if (btn) { btn.click(); return true; }
    }
    // 默认导出工程存档
    if (this.ctx.trainingIO) { this.ctx.trainingIO.saveCanvasArchive(); return true; }
    return false;
  }

  _execImport() {
    if (this.ctx.trainingIO) {
      this.ctx.trainingIO.importTemplate();
      return true;
    }
    return false;
  }

  _execClear() {
    if (!this.ctx.engine) return false;
    if (confirm('确定清空画布？')) {
      [...this.ctx.engine.components].forEach(c => this.ctx.engine.deleteObject(c));
      [...this.ctx.engine.boards].forEach(b => this.ctx.engine.deleteObject(b));
      if (this.ctx.connectionTool) this.ctx.connectionTool.clearAll();
      window.globalUtils?.success('画布已清空');
      return true;
    }
    return false;
  }

  _execValidate() {
    const btn = document.getElementById('btn-validate') || document.getElementById('btn-error-check');
    if (btn) { btn.click(); return true; }
    return false;
  }

  _execCalibrate() {
    if (this.ctx.calibrationPage) {
      this.ctx.calibrationPage.open(this.ctx.engine?.boards[0] || null);
      return true;
    }
    return false;
  }

  _execQuestion() {
    const btn = document.getElementById('btn-new-question');
    if (btn) { btn.click(); return true; }
    window.globalUtils?.warning('请使用教师端出题');
    return false;
  }
}

// 暴露到全局
window.NlParser = NlParser;
