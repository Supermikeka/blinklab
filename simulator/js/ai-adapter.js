/* ============================================================
 * ★ 新增 AI 适配层（核心模块）★
 * ============================================================
 * 设计目标：
 *   - 移除全部内置本地规则 AI 逻辑
 *   - 所有 AI 能力统一依赖外部大模型服务
 *   - 标准化入参/出参 JSON 结构，方便对接任意大模型 API
 *   - 预留扩展空间，后续开发仅需在 _request() 内补全联网代码
 *
 * 三层结构：
 *   1. AIConfig       - 配置管理（localStorage 持久化）
 *   2. AIAdapter       - 统一适配器（标准化结构体 + 5 场景方法 + TODO 联网）
 *   3. AIStatusUI      - 状态标签刷新
 * ============================================================ */

/* ============================================================
 * AI_SCHEMAS - 全局标准化请求/响应结构体定义
 * ============================================================
 * 硬编码在顶部，全局可复用。每字段附中文注释 + 数据来源。
 * 后续开发对接任意大模型时，以此结构为准。
 * ============================================================ */
const AI_SCHEMAS = {

  /* ============ 场景 1：元件意图推荐 ============ */
  recommend: {
    request: {
      scenario: 'recommend',                    // [固定] 场景标识
      context: {
        boards:     '<Board[]>画布上所有开发板（来源：CanvasEngine.boards）',
        components: '<Component[]>画布上所有元件（来源：CanvasEngine.components）',
        platform:   '<string>当前平台：arduino|esp32（来源：MCU 选择）'
      },
      payload: {
        intent: '<string>可选，用户拖拽意图描述（来源：拖拽事件 / NL 输入）'
      }
    },
    response: {
      success:    '<boolean>调用是否成功',
      data: {
        suggestions: [
          {
            type:   '<string>元件类型，如 led|button|buzzer|dc_motor',
            name:   '<string>元件显示名称',
            reason: '<string>推荐理由（一句话）',
            pins:   '<Array<Pin>>可选，元件引脚定义'
          }
        ]
      },
      error:     '<string|null>失败原因',
      latencyMs: '<number>调用耗时（毫秒）'
    }
  },

  /* ============ 场景 2：自动布线（接线图生成） ============ */
  wire: {
    request: {
      scenario: 'wire',                         // [固定] 场景标识
      context: {
        boards:     '<Board[]>画布上所有开发板',
        components: '<Component[]>画布上所有元件',
        wires:      '<Wire[]>当前已有连线（来源：ConnectionTool.wires）',
        platform:   '<string>当前平台'
      },
      payload: {
        scenario:  '<Object可选>目标场景 { id, name }',
        intent:    '<string>接线意图描述（如"LED闪烁"）'
      }
    },
    response: {
      success:    '<boolean>调用是否成功',
      data: {
        wires: [
          {
            from: '<string>起始引脚，格式 "{boardId|componentId}.{pinId}"',
            to:   '<string>目标引脚，格式 "{boardId|componentId}.{pinId}"',
            type: '<string>连线类型：normal|ai|power|ground',
            valid: '<boolean>是否合规'
          }
        ],
        code:        '<string>生成的嵌入式代码',
        explanation: '<string>AI 解释说明（接线思路、代码逻辑）'
      },
      error:     '<string|null>失败原因',
      latencyMs: '<number>调用耗时（毫秒）'
    }
  },

  /* ============ 场景 3：代码生成 ============ */
  code: {
    request: {
      scenario: 'code',                         // [固定] 场景标识
      context: {
        boards:     '<Board[]>画布上所有开发板',
        components: '<Component[]>画布上所有元件',
        platform:   '<string>当前平台'
      },
      payload: {
        mcu:         '<string>单片机型号（来源：MCU 选择）',
        requirement: '<string>功能需求描述（来源：需求输入框）',
        pinConfig:   '<Object>引脚配置映射（来源：画布连线 / 用户配置）'
      }
    },
    response: {
      success:    '<boolean>调用是否成功',
      data: {
        code:        '<string>生成的完整嵌入式代码',
        explanation: '<string>代码说明',
        language:    '<string>代码语言：c|cpp|arduino|python'
      },
      error:     '<string|null>失败原因',
      latencyMs: '<number>调用耗时（毫秒）'
    }
  },

  /* ============ 场景 4：逆向错误检测 ============ */
  error: {
    request: {
      scenario: 'error',                        // [固定] 场景标识
      context: {
        boards:     '<Board[]>画布上所有开发板',
        components: '<Component[]>画布上所有元件',
        wires:      '<Wire[]>当前所有连线',
        platform:   '<string>当前平台'
      },
      payload: {
        code: '<string>待检查的代码文本（来源：代码预览区）'
      }
    },
    response: {
      success:    '<boolean>调用是否成功',
      data: {
        errors: [
          {
            type:     '<string>错误类型：syntax|wiring|logic|pin|voltage',
            message:  '<string>错误描述',
            fix:      '<string>修复建议',
            severity: '<string>严重程度：error|warning|info',
            location: '<string>可选，错误位置（行号/引脚名）'
          }
        ],
        summary: '<string>错误汇总说明'
      },
      error:     '<string|null>失败原因',
      latencyMs: '<number>调用耗时（毫秒）'
    }
  },

  /* ============ 场景 5：自然语言解析 ============ */
  nl: {
    request: {
      scenario: 'nl',                           // [固定] 场景标识
      context: {
        boards:     '<Board[]>画布上所有开发板',
        components: '<Component[]>画布上所有元件',
        platform:   '<string>当前平台'
      },
      payload: {
        text: '<string>用户输入的自然语言指令（来源：NL 输入框）'
      }
    },
    response: {
      success:    '<boolean>调用是否成功',
      data: {
        action:     '<string>识别动作：wire|code|error|grade|export|clear|unknown',
        intent:     '<string|null>解析后的意图描述',
        components: '<Array<{type,name}>>识别到的元件列表',
        platform:   '<string|null>识别到的平台',
        code:       '<string|null>AI 直接生成的代码',
        message:    '<string>给用户的反馈消息'
      },
      error:     '<string|null>失败原因',
      latencyMs: '<number>调用耗时（毫秒）'
    }
  },

};

/* ============================================================
 * AI_EXAMPLES - 示例请求/响应 JSON（对接参考）
 * ============================================================ */
const AI_EXAMPLES = {
  wire: {
    request: {
      "scenario": "wire",
      "context": {
        "boards": [{ "id": "b1", "type": "esp32", "name": "ESP32", "pins": [
          { "id": "p1", "name": "GPIO2", "type": "signal" }, { "id": "p2", "name": "GND", "type": "ground" } ]}],
        "components": [{ "id": "c1", "type": "led", "name": "LED", "pins": [
          { "id": "a", "name": "+", "type": "input" }, { "id": "k", "name": "-", "type": "output" } ]}],
        "wires": [], "platform": "esp32"
      },
      "payload": { "intent": "LED 闪烁" }
    },
    response: {
      "success": true,
      "data": {
        "wires": [
          { "from": "b1.p1", "to": "c1.a", "type": "ai", "valid": true },
          { "from": "c1.k", "to": "b1.p2", "type": "ai", "valid": true }
        ],
        "code": "#define LED 2\nvoid setup(){pinMode(LED,OUTPUT);}\nvoid loop(){digitalWrite(LED,HIGH);delay(500);digitalWrite(LED,LOW);delay(500);}",
        "explanation": "GPIO2 驱动 LED，串联接地形成回路"
      },
      "error": null, "latencyMs": 1200
    }
  },
  code: {
    request: {
      "scenario": "code", "context": { "platform": "esp32" },
      "payload": { "mcu": "ESP32", "requirement": "按键控制 LED 闪烁",
        "pinConfig": { "led": { "pin": "GPIO2" }, "button": { "pin": "GPIO15" } } }
    },
    response: {
      "success": true,
      "data": { "code": "#define LED 2\n#define KEY 15\nvoid setup(){pinMode(LED,OUTPUT);pinMode(KEY,INPUT_PULLUP);}\nvoid loop(){if(digitalRead(KEY)==LOW)digitalWrite(LED,HIGH);}",
        "explanation": "按键下拉触发 LED 点亮", "language": "arduino" },
      "error": null, "latencyMs": 950
    }
  }
};

/* ============================================================
 * 第一层：AIConfig - AI 服务配置管理（多配置版本）
 * ============================================================
 * 存储 key: 'ai_configs'（配置数组），'ai_config_active'（当前激活 id）
 * 每个配置: { id, name, provider, apiKey, baseUrl, models: [] }
 * 模型选择索引: 'ai_model_idx_<configId>'
 * ============================================================ */
class AIConfig {
  constructor() {
    this.STORAGE_KEY = 'ai_configs';
    this.ACTIVE_KEY  = 'ai_config_active';
    this.listeners = [];
    this._migrateOld();
  }

  /** 迁移旧的 ai_config_v2 单配置格式 */
  _migrateOld() {
    const oldV2 = localStorage.getItem('ai_config_v2');
    if (!oldV2) return;
    try {
      const cfg = JSON.parse(oldV2);
      if (cfg && cfg.apiKey && cfg.endpoint) {
        // 解析 endpoint 推断 baseUrl
        let baseUrl = cfg.endpoint || '';
        // endpoint 形如 https://api.openai.com/v1/chat/completions → 推断 baseUrl
        baseUrl = baseUrl.replace(/\/chat\/completions\/?$/, '').replace(/\/messages\/?$/, '');
        const configs = this.getAll();
        if (configs.length === 0) {
          const newCfg = {
            id: Date.now().toString(),
            name: cfg.provider ? (this._providerName(cfg.provider)) : '默认配置',
            provider: cfg.provider === 'ollama' ? 'custom' : (cfg.provider || 'openai'),
            apiKey: cfg.apiKey,
            baseUrl: baseUrl,
            models: cfg.model ? [cfg.model] : []
          };
          configs.push(newCfg);
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(configs));
          localStorage.setItem(this.ACTIVE_KEY, newCfg.id);
        }
        localStorage.removeItem('ai_config_v2');
      }
    } catch (e) { /* ignore */ }
  }

  /** 获取所有配置 */
  getAll() {
    try { return JSON.parse(localStorage.getItem(this.STORAGE_KEY)) || []; } catch (e) { return []; }
  }
  _saveAll(configs) {
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(configs));
  }

  /** 获取激活配置 id */
  getActiveId() { return localStorage.getItem(this.ACTIVE_KEY) || null; }
  _setActiveId(id) {
    if (id) localStorage.setItem(this.ACTIVE_KEY, id);
    else localStorage.removeItem(this.ACTIVE_KEY);
    this._notify();
  }

  /** 获取当前激活的完整配置（含选中的 model） */
  getConfig() {
    const id = this.getActiveId();
    if (!id) return null;
    const cfg = this.getAll().find(c => c.id === id);
    if (!cfg) return null;
    return { ...cfg, model: this.getActiveModel(cfg.id, cfg.models) };
  }

  /** 获取某配置当前选中的 model */
  getActiveModel(cfgId, models) {
    if (!models || models.length === 0) return '';
    const idx = parseInt(localStorage.getItem('ai_model_idx_' + cfgId)) || 0;
    return models[Math.min(idx, models.length - 1)] || models[0];
  }
  setActiveModel(cfgId, modelName) {
    const cfg = this.getAll().find(c => c.id === cfgId);
    if (!cfg) return;
    const idx = (cfg.models || []).indexOf(modelName);
    if (idx >= 0) localStorage.setItem('ai_model_idx_' + cfgId, idx);
    this._notify();
  }

  /** 保存（新增或更新）配置 */
  saveConfig(cfg) {
    const configs = this.getAll();
    if (cfg.id) {
      const idx = configs.findIndex(c => c.id === cfg.id);
      if (idx !== -1) configs[idx] = { ...configs[idx], ...cfg };
      else configs.push(cfg);
    } else {
      cfg.id = Date.now().toString();
      configs.push(cfg);
      if (configs.length === 1) this._setActiveId(cfg.id);
    }
    this._saveAll(configs);
    this._notify();
    return cfg.id;
  }

  /** 删除配置 */
  deleteConfig(id) {
    let configs = this.getAll();
    configs = configs.filter(c => c.id !== id);
    this._saveAll(configs);
    if (this.getActiveId() === id) {
      this._setActiveId(configs.length > 0 ? configs[0].id : null);
    }
    // 清理模型索引
    localStorage.removeItem('ai_model_idx_' + id);
    this._notify();
  }

  /** 激活某配置 */
  activateConfig(id) {
    const cfg = this.getAll().find(c => c.id === id);
    if (cfg) this._setActiveId(id);
  }

  /** 是否已配置可用 */
  isConfigured() {
    const cfg = this.getConfig();
    return !!(cfg && cfg.apiKey && cfg.baseUrl && cfg.model);
  }

  /** 服务商显示名 */
  _providerName(p) {
    const map = { openai: 'OpenAI', deepseek: 'DeepSeek', anthropic: 'Anthropic', mimo: '小米 MiMo', ollama: 'Ollama', custom: '自定义' };
    return map[p] || p || '自定义';
  }

  /** Key 后4位 */
  static keyLast4(apiKey) {
    if (!apiKey || apiKey.length < 4) return apiKey || '****';
    return '...' + apiKey.slice(-4);
  }

  /** 监听配置变化 */
  onChange(fn) { this.listeners.push(fn); }
  _notify() { this.listeners.forEach(fn => { try { fn(this.getConfig()); } catch(e){} }); }
}

/* ============================================================
 * 第二层：AIAdapter - 统一 AI 适配器
 * ============================================================
 * 已实现真实联网请求（OpenAI 兼容 + Anthropic 协议）
 * code/wire 场景使用 code_gen.html 风格的详细 prompt
 * 包含健壮 JSON 解析与修复
 * ============================================================ */
class AIAdapter {
  constructor(config) { this.config = config; }

  /**
   * 统一请求入口
   * @param {Object} request 标准化请求体（结构见 AI_SCHEMAS）
   * @param {Object} opts { expectJson: true/false, maxTokens: 4096 }
   * @returns {Promise<Object>} 标准化响应体
   */
  async _request(request, opts = {}) {
    if (!this.config.isConfigured()) {
      return { success: false, data: null, error: '未配置 AI 服务，请点击「⚙ AI配置」填写服务地址和密钥', latencyMs: 0 };
    }
    const cfg = this.config.getConfig();
    const startTime = Date.now();
    const expectJson = opts.expectJson !== false;
    const maxTokens = opts.maxTokens || 4096;
    // 生成类调用（code/wire/nl/error/grade）需要较长超时；推理模型 + max_tokens=4096 可能耗时 1~2 分钟
    const timeoutMs = opts.timeoutMs || 180000;
    try {
      const systemPrompt = this._buildPrompt(request.scenario);
      const userPrompt = this._buildUserPrompt(request);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      const baseUrl = (cfg.baseUrl || '').replace(/\/$/, '');
      let url, headers, body;
      if (cfg.provider === 'anthropic') {
        url = baseUrl + '/messages';
        headers = { 'Content-Type':'application/json', 'x-api-key':cfg.apiKey,
          'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true' };
        body = JSON.stringify({ model: cfg.model, max_tokens: maxTokens,
          messages: [{ role:'user', content: systemPrompt + '\n\n' + userPrompt }] });
      } else {
        url = baseUrl + '/chat/completions';
        headers = { 'Content-Type':'application/json', 'Authorization':'Bearer '+cfg.apiKey };
        body = JSON.stringify({ model: cfg.model, messages: [
          { role:'system', content: systemPrompt },
          { role:'user', content: userPrompt }
        ], max_tokens: maxTokens });
      }
      const res = await fetch(url, { method: 'POST', headers, body, signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) {
        let errMsg = `HTTP ${res.status}`;
        try { const errJson = await res.json(); errMsg = errJson.error?.message || errJson.error?.type || errMsg; } catch(e){}
        return { success: false, data: null, error: errMsg, latencyMs: Date.now()-startTime };
      }
      const json = await res.json();
      const content = this._extractContent(cfg.provider, json);

      // 检测 AI 输出是否被截断（finish_reason === 'length' 表示 token 用尽）
      const finishReason = json.choices?.[0]?.finish_reason || json.stop_reason || null;
      const isTruncated = finishReason === 'length';

      if (!expectJson) {
        // 代码场景返回纯文本代码
        const result = { success: true, data: { code: this._cleanCode(content), raw: content }, error: null, latencyMs: Date.now()-startTime };
        if (isTruncated) result.data._truncated = true;
        return result;
      }

      // JSON 场景：尝试提取并解析
      const extracted = this._extractJson(content) || content;
      let data;
      try {
        data = JSON.parse(extracted);
      } catch (e) {
        // 尝试修复
        const repaired = this._enhancedJsonRepair(extracted);
        try { data = JSON.parse(repaired); }
        catch (e2) {
          // 提供详细失败原因：包含AI原始回复摘要
          const rawSnippet = content.length > 600 ? content.substring(0, 600) + '...' : content;
          return { success: false, data: null, error: 'AI 返回的内容无法解析为有效接线数据：' + e2.message + '\n\n📄 AI 原始回复摘要：\n' + rawSnippet, latencyMs: Date.now()-startTime };
        }
      }
      // 检查 AI 是否返回了错误字段（而非有效接线数据）
      if (data && typeof data === 'object' && data.error && !data.wires && !data.code) {
        return { success: false, data: null, error: 'AI 报告错误：' + (typeof data.error === 'string' ? data.error : JSON.stringify(data.error)), latencyMs: Date.now()-startTime };
      }
      if (data && typeof data === 'object' && data.message && !data.wires && !data.code && !data.errors) {
        return { success: false, data: null, error: 'AI 反馈：' + data.message, latencyMs: Date.now()-startTime };
      }
      return { success: true, data, error: null, latencyMs: Date.now()-startTime };
    } catch (e) {
      return { success: false, data: null, error: e.name === 'AbortError' ? '请求超时' : e.message, latencyMs: Date.now()-startTime };
    }
  }

  /* ---- HTTP 辅助 ---- */
  _extractContent(provider, json) {
    if (provider === 'anthropic') return json.content?.map(c=>c.text).join('') || '';
    return json.choices?.[0]?.message?.content || '';
  }

  /* ---- JSON 工具（移植自 code_gen.html） ---- */
  _cleanAIResponse(str) {
    if (!str) return '';
    str = str.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, '');
    str = str.replace(/<think>[\s\S]*?<\/think>/gi, '');
    str = str.replace(/```json\s*/gi, '').replace(/```\s*/gi, '');
    return str.trim();
  }
  _extractJson(str) {
    if (!str) return null;
    str = this._cleanAIResponse(str);
    const start = str.indexOf('{');
    if (start === -1) return null;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < str.length; i++) {
      const c = str[i];
      if (esc) { esc = false; continue; }
      if (c === '\\' && inStr) { esc = true; continue; }
      if (c === '"') { inStr = !inStr; continue; }
      if (inStr) continue;
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) return str.substring(start, i + 1); }
    }
    return str.substring(start);
  }
  _enhancedJsonRepair(str) {
    let s = str;
    // 单引号 → 双引号（字符串外）
    let result = ''; let inStr = false, esc = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (esc) { result += c; esc = false; continue; }
      if (c === '\\' && inStr) { result += c; esc = true; continue; }
      if (c === '"') { inStr = !inStr; result += c; continue; }
      if (c === "'" && !inStr) { result += '"'; continue; }
      result += c;
    }
    s = result;
    // 无引号键名
    s = s.replace(/(\s*)(\w+)(\s*:\s*)/g, (m, pre, key, post) => {
      if (pre.endsWith('"') || key.startsWith('"')) return m;
      if (/^(true|false|null|\d+\.?\d*)$/.test(key)) return m;
      return `${pre}"${key}"${post}`;
    });
    // 尾随逗号
    s = s.replace(/,\s*([\]}])/g, '$1');
    // 缺失逗号
    s = s.replace(/}\s*"/g, '}, "');
    s = s.replace(/}\s*{/g, '}, {');
    s = s.replace(/]\s*"/g, '], "');
    s = s.replace(/]\s*{/g, '], {');
    // 数字引号
    s = s.replace(/:\s*"(\d+\.?\d*)"(?=\s*[,}\]])/g, ': $1');
    return s;
  }
  _cleanCode(str) {
    if (!str) return '';
    // 先提取代码块（在清理 ``` 标记之前），避免 _cleanAIResponse 把定界符删掉后无法识别边界
    // 1. 完整闭合的 ```lang\n...\n```
    const mClosed = str.match(/```[\w]*\n?([\s\S]*?)```/);
    if (mClosed) return this._cleanAIResponse(mClosed[1]).trim();
    // 2. 代码块未闭合（AI 输出被截断，缺少结束 ```）：取开头 ``` 之后所有内容
    const mOpen = str.match(/```[\w]*\n?([\s\S]*)/);
    if (mOpen) return this._cleanAIResponse(mOpen[1]).trim();
    // 3. 无代码块标记，整体清理后返回
    return this._cleanAIResponse(str).trim();
  }

  /* ---- Prompt 构造 ---- */
  _buildPrompt(scenario) {
    const prompts = {
      recommend: '你是硬件电路设计专家。根据画布元件推荐下一步元件。',
      wire:      `你是单片机接线专家。根据元件生成接线方案。
重要：生成的接线必须符合以下仿真规则：
1. LED必须连接到数字引脚(D2-D13)，阳极接信号，阴极接GND
2. 按钮的signal引脚必须连接到数字引脚，VCC接5V，GND接地
3. 蜂鸣器的SIG引脚连接到数字引脚，VCC接5V，GND接地
4. 所有元件必须有完整的电源和地线连接
5. 确保每个连接都能在仿真器中正确工作`,
      code:      `你是一个单片机编程专家。请根据用户提供的信息生成完整的代码。
重要：生成的代码必须满足以下仿真要求：
1. 使用标准的Arduino语法（pinMode, digitalWrite, digitalRead, analogRead, delay等）
2. 所有引脚必须先在setup()中使用pinMode()设置为OUTPUT或INPUT
3. 使用#define定义引脚常量，便于仿真器识别
4. 代码结构必须包含void setup()和void loop()函数
5. 不要使用外部库（如Servo.h, Wire.h等），仿真器仅支持基础Arduino函数
6. 使用delay()实现延时，不要使用millis()或其他高级定时功能
7. 代码注释使用中文
8. 确保代码可以直接在Arduino IDE中编译运行`,
      error:     '你是代码审查专家。检查嵌入式代码和接线错误。特别关注仿真兼容性问题。',
      nl:        '你是硬件工程指令解析器。解析自然语言指令。',
      grade:     '你是严格的硬件作业评分专家。对比学生答案和参考答案。'
    };
    return prompts[scenario] || '你是硬件工程助手';
  }
  _buildUserPrompt(request) {
    // code 与 wire 场景使用 code_gen.html 的详细 prompt（按画布状态构造）
    if (request.scenario === 'code') {
      return this._buildCodeUserPrompt(request);
    }
    if (request.scenario === 'wire') {
      return this._buildWireUserPrompt(request);
    }
    // 其余场景保持原 JSON 序列化结构
    return '请求结构：\n' + JSON.stringify(request, null, 2);
  }
  _buildCodeUserPrompt(req) {
    const p = req.payload || {};
    const boards = req.context?.boards || [];
    const board = boards[0];
    const mcuName = p.mcu || board?.name || req.context?.platform || 'Arduino Uno';

    // 元件列表（含引脚名）
    const components = (req.context?.components || []).map(c => {
      const pins = (c.pins || []).map(p => `${p.name}(${p.type})`).join('/');
      return `- ${c.name}（类型: ${c.type}，引脚: ${pins}）`;
    }).join('\n') || '无外接元件';

    // 开发板引脚列表
    const boardPins = (board?.pins || []).map(p => `${p.name}(${p.type})`).join('、') || '标准Arduino引脚';

    // 引脚配置（来自接线图）
    const pinConfig = p.pinConfig || {};
    let pinDescs = '无接线配置（请根据需求自动分配引脚）';
    if (Object.keys(pinConfig).length > 0) {
      pinDescs = Object.entries(pinConfig).map(([compName, pins]) => {
        const pinEntries = Object.entries(pins).map(([pinName, boardPin]) => `${pinName} → ${boardPin}`).join('，');
        return `- ${compName}：${pinEntries}`;
      }).join('\n');
    }

    return `请根据以下信息生成完整的${mcuName}代码：
【开发板型号】${mcuName}
【开发板可用引脚】${boardPins}
【外接元件】
${components}
【接线配置（必须严格按照以下引脚连接编写代码）】
${pinDescs}
【功能需求】${p.requirement || ''}

严格要求：
1. 只输出C/C++代码，不要输出任何解释性文字
2. 使用 #define 定义所有引脚常量，引脚编号必须与上面【接线配置】中给出的开发板引脚完全一致
3. 例如接线配置中 LED1 的 sig → D13，则代码中必须写 #define LED1_PIN 13
4. 在setup()中使用pinMode()设置每个引脚的模式（OUTPUT/INPUT/INPUT_PULLUP）
5. 在loop()中实现主逻辑
6. 使用标准Arduino函数：digitalWrite(), digitalRead(), analogRead(), delay()
7. 不要使用外部库（Servo.h, Wire.h等）
8. 代码注释使用中文
9. 代码要可以直接在Arduino IDE编译运行
10. 如果接线配置中有多个同类型元件（如2个LED），必须为每个元件定义独立的引脚常量

仿真器支持的元件（仅以下5种，不要使用其他元件）：
- LED灯：digitalWrite/analogWrite 控制
- 按钮：digitalRead 读取状态（按下HIGH，松开自动回弹为LOW）
- 开关：digitalRead 读取状态（点击切换开/关）
- 蜂鸣器：支持 tone(pin, freq, duration) 和 noTone(pin)
- 直流电机：digitalWrite/analogWrite 控制方向和速度

仿真器支持的语法特性：
- 变量声明：int x = 5; byte ledState = HIGH;
- 变量赋值、算术运算、比较运算、逻辑运算
- if/else控制语句
- for/while循环
- Arduino内置函数：digitalWrite() digitalRead() analogWrite() analogRead() delay() tone() noTone() abs() min() max() map()
- 不要使用外部库（Servo.h, Wire.h, LiquidCrystal.h等）`;
  }
  _buildWireUserPrompt(req) {
    const p = req.payload || {};
    const boards = req.context?.boards || [];
    const components = req.context?.components || [];
    const board = boards[0];
    const mcu = board?.name || req.context?.platform || '未指定';
    const boardId = board?.id || 'mcu';
    // 构造元件描述（含引脚相对位置）
    const compLines = components.map((c, idx) => {
      const pins = (c.pins || []).map(p => `{"id":"${p.id}","name":"${p.name}","type":"${p.type}"}`).join(',');
      return `{"compType":"${c.type}","compId":"${c.id}","name":"${c.name}","pins":[${pins}]}`;
    }).join(',\n    ');
    const mcuPins = (board?.pins || []).map(p => `{"id":"${p.id}","name":"${p.name}","type":"${p.type}"}`).join(',');
    const compIdsHint = components.length
      ? components.map(c => `${c.name}→"${c.id}"`).join('，')
      : '（无外接元件）';
    return `根据以下信息生成接线方案。

【单片机】${mcu}（id: "${boardId}"）
【MCU 引脚】[${mcuPins}]
【外接元件】
    ${compLines}
【接线意图】${p.intent || ''}

你的回答必须是一个合法的JSON对象，遵守以下规则：
- 不要用markdown代码块，直接输出JSON
- 不要在JSON中写注释
- 所有字符串用双引号
- 数字不要加引号
- 不要有多余的尾随逗号
- 键名必须用双引号包裹

JSON结构如下（仅参考格式，内容根据实际接线填写）：
{"components":[],"wires":[{"from":{"component":"${boardId}","pin":"引脚id"},"to":{"component":"元件id","pin":"引脚id"},"label":"连线说明"}],"notes":"接线说明"}

关键规则：
1. from/to 中的 component 必须使用上面给出的真实 id
   - 开发板的 id 是 "${boardId}"
   - 外接元件 id：${compIdsHint}
2. from/to 中的 pin 必须使用上面 pins 数组中给出的真实 pin 的 id（不是 name）
3. 开发板与元件的连线：通常 from 用开发板引脚，to 用元件引脚
4. 根据单片机型号使用真实的引脚
5. wires 数组只包含实际需要的连线，每条连线都要能对应到上面的元件和引脚
6. 不要编造不存在的元件 id 或引脚 id`;
  }

  /* ============ 6 个场景方法（标准化入参，见 AI_SCHEMAS） ============ */
  /* 【后续开发注意】
   *   - 每个场景方法仅负责「拼装标准化请求体 + 调用 _request + 返回标准化响应」
   *   - 严禁在此处写入任何硬件推理 / 自动布线 / 代码生成 / 批改 的本地判断逻辑
   *   - 所有智能能力一律由外部 AI 服务经 _request() 返回
   *   - ctx 由业务层注入（画布状态、用户输入等），结构见 AI_SCHEMAS[scenario].context
   */

  /** 场景 1：元件意图推荐 —— 根据画布当前状态推荐下一步应添加的元件 */
  async recommendComponents(ctx) {
    const request = {
      scenario: 'recommend',
      context: {
        boards:     (ctx.boards || []).map(b => this._minifyBoard(b)),
        components: (ctx.components || []).map(c => this._minifyComponent(c)),
        platform:   ctx.platform || 'arduino'
      },
      payload: { intent: ctx.intent || '' }
    };
    return this._request(request);
  }

  /** 场景 2：自动布线 / 接线图生成 —— 根据画布元件 + 意图生成连线和示例代码 */
  async autoWire(ctx) {
    const request = {
      scenario: 'wire',
      context: {
        boards:     (ctx.boards || []).map(b => this._minifyBoard(b)),
        components: (ctx.components || []).map(c => this._minifyComponent(c)),
        wires:      (ctx.wires || []).map(w => ({ from: w.from, to: w.to, type: w.type, valid: w.valid })),
        platform:   ctx.platform || 'arduino'
      },
      payload: { scenario: ctx.scenario || null, intent: ctx.intent || '' }
    };
    return this._request(request);
  }

  /** 场景 3：代码生成 —— 根据画布元件 / MCU / 接线配置 / 需求生成嵌入式代码（返回纯文本代码） */
  async generateCode(ctx) {
    const request = {
      scenario: 'code',
      context: {
        boards:     (ctx.boards || []).map(b => this._minifyBoard(b)),
        components: (ctx.components || []).map(c => this._minifyComponent(c)),
        wires:      (ctx.wires || []).map(w => ({ from: w.from, to: w.to, type: w.type, valid: w.valid })),
        platform:   ctx.platform || 'arduino'
      },
      payload: {
        mcu:         ctx.mcu || '',
        requirement: ctx.requirement || '',
        pinConfig:   ctx.pinConfig || {},
        intent:      ctx.intent || ''
      }
    };
    return this._request(request, { expectJson: false, maxTokens: 16384 });
  }

  /** 场景 5：自然语言解析 —— 解析用户输入的 NL 指令为结构化动作 */
  async parseNL(ctx) {
    const request = {
      scenario: 'nl',
      context: {
        boards:     (ctx.boards || []).map(b => this._minifyBoard(b)),
        components: (ctx.components || []).map(c => this._minifyComponent(c)),
        platform:   ctx.platform || 'arduino'
      },
      payload: { text: ctx.text || '' }
    };
    return this._request(request);
  }

  /* ============ 内部辅助：精简对象，避免发送过大的 payload ============ */
  _minifyBoard(b) {
    return {
      id: b.id, type: b.type, name: b.name,
      pins: (b.pins || []).map(p => ({ id: p.id, name: p.name, type: p.type, voltage: p.voltage || '' }))
    };
  }
  _minifyComponent(c) {
    return {
      id: c.id, type: c.type, name: c.name,
      pins: (c.pins || []).map(p => ({ id: p.id, name: p.name, type: p.type }))
    };
  }
}

/* ============================================================
 * 第三层：AIStatusUI - 全局 AI 状态标签 + Header Key/Model 选择器刷新
 * ============================================================ */
class AIStatusUI {
  constructor(config) {
    this.config = config;
    this.config.onChange(() => this.refresh());
    this.refresh();
  }
  refresh() {
    const cfg = this.config.getConfig();   // 含 model
    const tag = document.getElementById('ai-status-tag');
    const txt = document.getElementById('ai-status-text');
    const configured = this.config.isConfigured();
    const providerName = cfg ? this._providerName(cfg.provider) : '';
    const label = configured
      ? `${providerName} · ${cfg.model}`
      : '未配置 AI';
    if (tag)   { tag.className = 'ai-status ' + (configured ? 'external' : 'unconfigured'); }
    if (txt)   { txt.textContent = label; }
    this._renderHeaderKeySelector();
  }
  _providerName(p) {
    const map = { openai: 'OpenAI', deepseek: 'DeepSeek', anthropic: 'Anthropic', mimo: 'MiMo', ollama: 'Ollama', custom: '自定义' };
    return map[p] || p || '';
  }
  _renderHeaderKeySelector() {
    const wrap = document.getElementById('header-key-selector');
    const keySel = document.getElementById('header-key-select');
    const modelSel = document.getElementById('header-model-select');
    const noKeyHint = document.getElementById('no-key-hint');
    if (!wrap || !keySel || !modelSel) return;
    const configs = this.config.getAll();
    const activeId = this.config.getActiveId();
    const active = activeId ? configs.find(c => c.id === activeId) : null;

    if (configs.length === 0) {
      keySel.style.display = 'none';
      modelSel.style.display = 'none';
      noKeyHint.style.display = '';
      noKeyHint.textContent = '未配置 Key';
      // 隐藏 label
      wrap.querySelectorAll('label').forEach(l => l.style.display = 'none');
      return;
    }
    // 显示 label
    wrap.querySelectorAll('label').forEach(l => l.style.display = '');
    noKeyHint.style.display = 'none';
    keySel.style.display = '';

    // 渲染 Key 选择器
    keySel.innerHTML = configs.map(c => {
      const sel = c.id === activeId ? ' selected' : '';
      const pn = this._providerName(c.provider);
      const label = `${pn} (${AIConfig.keyLast4(c.apiKey)})`;
      return `<option value="${c.id}"${sel}>${this._esc(label)}</option>`;
    }).join('');

    // 渲染模型选择器
    if (active && (active.models || []).length > 0) {
      const curModel = this.config.getActiveModel(active.id, active.models);
      modelSel.style.display = '';
      modelSel.innerHTML = active.models.map(m => {
        const sel = m === curModel ? ' selected' : '';
        return `<option value="${this._esc(m)}"${sel}>${this._esc(m)}</option>`;
      }).join('');
    } else {
      modelSel.style.display = 'none';
      modelSel.innerHTML = '';
    }
  }
  _esc(s) {
    const div = document.createElement('div');
    div.textContent = s == null ? '' : String(s);
    return div.innerHTML;
  }
}
