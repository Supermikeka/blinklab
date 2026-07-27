/* ==========================================================
 * AI 桥接层 - ai-bridge.js
 * ==========================================================
 * 【职责】
 *   分层拆分 AI 两层架构：
 *     1. 本地规则引擎（原有代码，不动）
 *     2. 外部 AI 适配中间层（新增，仅预留标准调用入口，不实现联网）
 *
 * 【设计原则】
 *   - 原有 AiRecommender / ErrorChecker / NlParser / GradingEngine 调用链路保持不变
 *   - 所有 AI 触发入口通过 AIDispatcher 路由：
 *       mode = 'local'    → 调用原有本地规则引擎
 *       mode = 'external' → 调用 ExternalAIAdapter（TODO，留给后续开发）
 *   - 未配置外部 AI 地址时强制走 local，保证离线可用
 *
 * 【对外暴露】
 *   window.aiBridge.config      // AIConfig 配置管理
 *   window.aiBridge.dispatcher  // AIDispatcher 调度器
 *   window.aiBridge.adapter     // ExternalAIAdapter 外部适配器
 * ========================================================== */

/* ==========================================================
 * 第一部分：AI 配置管理
 * ==========================================================
 * 存储字段（LocalStorage）：
 *   hw_ai_mode     = 'local' | 'external'     当前全局模式
 *   hw_ai_config   = JSON 字符串              外部 AI 服务配置
 * ========================================================== */

class AIConfig {
  constructor() {
    this.STORAGE_KEY_MODE   = 'hw_ai_mode';
    this.STORAGE_KEY_CONFIG = 'hw_ai_config';
    this.config = this._load();
    this.mode   = this._loadMode();
    this.listeners = [];
  }

  /* ============ 配置读写 ============ */
  _load() {
    try {
      return JSON.parse(localStorage.getItem(this.STORAGE_KEY_CONFIG)) || this._defaults();
    } catch { return this._defaults(); }
  }

  _loadMode() {
    const m = localStorage.getItem(this.STORAGE_KEY_MODE);
    // 未配置外部地址时强制 local，保证离线可用
    if (m === 'external' && !this._load().endpoint) return 'local';
    return m || 'local';
  }

  _defaults() {
    return {
      provider:  '',          // 服务商标识：doubao | gpt | ollama | custom
      endpoint:  '',          // API 服务地址，如 https://api.example.com/v1/chat
      apiKey:    '',          // 密钥
      model:     '',          // 模型名称，如 gpt-4o-mini
      temperature: 0.3,       // 采样温度
      maxTokens:  2000,       // 单次最大 token
      timeoutMs:  15000       // 请求超时
    };
  }

  /** 保存配置到本地 */
  save(newConfig) {
    this.config = { ...this.config, ...newConfig };
    localStorage.setItem(this.STORAGE_KEY_CONFIG, JSON.stringify(this.config));
    // 若 endpoint 为空，强制切回 local
    if (!this.config.endpoint && this.mode === 'external') {
      this.setMode('local');
    }
    this._notify();
    return this.config;
  }

  /** 切换模式 */
  setMode(mode) {
    if (mode === 'external' && !this.config.endpoint) {
      console.warn('[AIBridge] 外部 AI 地址未配置，拒绝切换到 external');
      return false;
    }
    this.mode = mode;
    localStorage.setItem(this.STORAGE_KEY_MODE, mode);
    this._notify();
    return true;
  }

  getMode() { return this.mode; }
  getConfig() { return { ...this.config }; }

  /** 快速判断外部 AI 是否可用 */
  isExternalReady() {
    return this.mode === 'external' && !!this.config.endpoint && !!this.config.model;
  }

  /* ============ 监听器 ============ */
  onChange(fn) { this.listeners.push(fn); }
  _notify() { this.listeners.forEach(fn => fn(this.mode, this.config)); }
}

/* ==========================================================
 * 第二部分：外部 AI 适配器
 * ==========================================================
 * 【重要】本类所有方法均为预留入口，仅定义标准化请求/响应结构，
 *         具体联网请求逻辑由后续开发成员实现（搜索 TODO 标记）。
 *
 * 【对接指南 - 后续开发人员必读】
 *   1. 本文件是 AI 分层架构的"外部适配中间层"，与画布、硬件、教学业务完全解耦
 *   2. 后续人员仅需在对应 async 方法内实现 fetch 请求：
 *        - 入参：标准化 Request（已在下方 AI_SCHEMAS 中定义）
 *        - 返回：标准化 Response（统一 {success, data, error, latencyMs}）
 *        - 无需修改画布、硬件、教学业务代码
 *   3. 5 个场景方法已预留：recommendComponents / autoWire / errorCheck / parseNL / gradeHomework
 *   4. 调用失败/网络异常时，AIDispatcher 会自动降级到本地规则 AI，并弹窗提示用户
 *   5. 大模型返回的 JSON 可能包裹在 ```json 代码块中，需用正则提取后 JSON.parse
 *
 * 【标准化请求结构】
 *   {
 *     scenario:  'recommend|wire|error|nl|grade',  // 场景标识
 *     context:   { ... },                           // 画布上下文
 *     payload:   { ... }                            // 场景特定入参
 *   }
 *
 * 【标准化响应结构】
 *   {
 *     success:   boolean,                           // 是否成功
 *     data:      { ... },                           // 场景特定出参
 *     error:     string | null,                     // 失败原因
 *     latencyMs: number                             // 耗时
 *   }
 * ========================================================== */

/* ==========================================================
 * AI_SCHEMAS - 全局标准化请求/响应结构体定义
 * ==========================================================
 * 硬编码在 JS 顶部，全局可复用，避免零散字段定义
 * 每个字段附中文注释，标注数据来源
 * ========================================================== */

const AI_SCHEMAS = {

  /* ============ 场景 1：元件意图推荐 ============ */
  recommend: {
    request: {
      scenario: 'recommend',                    // [固定] 场景标识
      context: {
        boards:      '<Board[]>画布上所有开发板（来源：CanvasEngine.boards）',
        components:  '<Component[]>画布上所有元件（来源：CanvasEngine.components）',
        platform:    '<string>当前平台：arduino|esp32|stm32|mcs51（来源：AiRecommender.getPlatform()）'
      },
      payload: {
        intent: '<string>可选，用户拖拽意图描述（来源：拖拽事件）'
      }
    },
    response: {
      success:    '<boolean>调用是否成功',
      data: {
        suggestions: [
          {
            type:   '<string>元件类型，如 led|button|buzzer|resistor|sensor',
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

  /* ============ 场景 2：自动布线 + 代码生成 ============ */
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
        scenario: {
          id:   '<string>场景ID，如 led_blink|button_led|buzzer_alarm',
          name: '<string>场景名称'
        },
        constraints: '<Object可选>题目约束（来源：QuestionBank 题库）'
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
        code:        '<string>生成的 Arduino/C 代码',
        explanation: '<string>AI 解释说明（接线思路、代码逻辑）'
      },
      error:     '<string|null>失败原因',
      latencyMs: '<number>调用耗时（毫秒）'
    }
  },

  /* ============ 场景 3：逆向纠错 ============ */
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
        code: '<string>学生当前代码文本（来源：代码预览区 codePreview.innerText）'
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

  /* ============ 场景 4：自然语言解析 ============ */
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
        action:     '<string>识别的动作：generate|grade|export|import|clear|validate|calibrate|question',
        scenario:   '<string|null>场景ID（如 led_blink）',
        components: '<Array<{type,name}>>识别到的元件列表',
        platform:   '<string|null>识别到的平台',
        code:       '<string|null>AI 生成的代码（generate 场景）',
        message:    '<string>给用户的反馈消息'
      },
      error:     '<string|null>失败原因',
      latencyMs: '<number>调用耗时（毫秒）'
    }
  },

  /* ============ 场景 5：作业批改 ============ */
  grade: {
    request: {
      scenario: 'grade',                        // [固定] 场景标识
      context: {
        question: '<Object>题目对象（来源：QuestionBank 题库）'
      },
      payload: {
        student: {
          wires: '<Wire[]>学生提交的连线',
          code:  '<string>学生提交的代码',
          platform: '<string>学生使用的平台'
        },
        reference: {
          wires: '<Wire[]>参考答案连线',
          code:  '<string>参考答案代码',
          platform: '<string>参考答案平台'
        }
      }
    },
    response: {
      success:    '<boolean>调用是否成功',
      data: {
        score: '<number>总分（0-100）',
        items: [
          {
            category: '<string>评分项：wiring|code|pin|style',
            score:    '<number>该项得分',
            maxScore: '<number>该项满分',
            comment:  '<string>评分说明'
          }
        ],
        overallComment: '<string>总体评语'
      },
      error:     '<string|null>失败原因',
      latencyMs: '<number>调用耗时（毫秒）'
    }
  }
};

/* ==========================================================
 * AI_EXAMPLES - 示例请求/响应 JSON（对接参考）
 * ========================================================== */

const AI_EXAMPLES = {

  /* ============ 示例 1：元件推荐 ============ */
  recommend: {
    request: {
      "scenario": "recommend",
      "context": {
        "boards": [
          { "id": "board_1", "name": "ESP32 DevKit", "type": "esp32",
            "pins": [{ "id": "p1", "name": "GPIO2", "type": "signal", "voltage": "3.3V" }] }
        ],
        "components": [
          { "id": "led_1", "name": "LED", "type": "led",
            "pins": [{ "id": "a", "name": "+", "type": "input", "voltage": "3.3V" }] }
        ],
        "platform": "esp32"
      },
      "payload": { "intent": "LED 闪烁" }
    },
    response: {
      "success": true,
      "data": {
        "suggestions": [
          { "type": "resistor", "name": "限流电阻 220Ω", "reason": "LED 需要限流保护" }
        ]
      },
      "error": null,
      "latencyMs": 850
    }
  },

  /* ============ 示例 2：自动布线 ============ */
  wire: {
    request: {
      "scenario": "wire",
      "context": {
        "boards": [{ "id": "board_1", "name": "ESP32", "type": "esp32",
          "pins": [
            { "id": "p_gpio2", "name": "GPIO2", "type": "signal", "voltage": "3.3V" },
            { "id": "p_gnd", "name": "GND", "type": "ground", "voltage": "GND" }
          ]}],
        "components": [{ "id": "led_1", "name": "LED", "type": "led",
          "pins": [
            { "id": "a", "name": "+", "type": "input", "voltage": "3.3V" },
            { "id": "k", "name": "-", "type": "output", "voltage": "GND" }
          ]}],
        "wires": [],
        "platform": "esp32"
      },
      "payload": { "scenario": { "id": "led_blink", "name": "LED 闪烁" } }
    },
    response: {
      "success": true,
      "data": {
        "wires": [
          { "from": "board_1.p_gpio2", "to": "led_1.a", "type": "ai", "valid": true },
          { "from": "led_1.k", "to": "board_1.p_gnd", "type": "ai", "valid": true }
        ],
        "code": "#define LED_PIN 2\nvoid setup(){pinMode(LED_PIN,OUTPUT);}\nvoid loop(){digitalWrite(LED_PIN,HIGH);delay(500);digitalWrite(LED_PIN,LOW);delay(500);}",
        "explanation": "GPIO2 输出驱动 LED，串联接地形成回路"
      },
      "error": null,
      "latencyMs": 1200
    }
  },

  /* ============ 示例 3：逆向纠错 ============ */
  error: {
    request: {
      "scenario": "error",
      "context": {
        "boards": [], "components": [], "wires": [], "platform": "esp32"
      },
      "payload": {
        "code": "void setup(){pinMode(2,OUTPUT);}\nvoid loop(){digitalWrite(2,HEIGHT);}"
      }
    },
    response: {
      "success": true,
      "data": {
        "errors": [
          { "type": "syntax", "message": "HEIGHT 未定义", "fix": "应为 HIGH",
            "severity": "error", "location": "第3行" }
        ],
        "summary": "发现 1 处语法错误"
      },
      "error": null,
      "latencyMs": 950
    }
  },

  /* ============ 示例 4：自然语言解析 ============ */
  nl: {
    request: {
      "scenario": "nl",
      "context": { "boards": [], "components": [], "platform": "esp32" },
      "payload": { "text": "用 ESP32 实现 LED 闪烁" }
    },
    response: {
      "success": true,
      "data": {
        "action": "generate",
        "scenario": "led_blink",
        "components": [{ "type": "led", "name": "LED" }],
        "platform": "esp32",
        "code": "#define LED_PIN 2\nvoid setup(){pinMode(LED_PIN,OUTPUT);}\nvoid loop(){digitalWrite(LED_PIN,HIGH);delay(500);digitalWrite(LED_PIN,LOW);delay(500);}",
        "message": "已识别为 LED 闪烁场景，将自动生成工程"
      },
      "error": null,
      "latencyMs": 700
    }
  },

  /* ============ 示例 5：作业批改 ============ */
  grade: {
    request: {
      "scenario": "grade",
      "context": {
        "question": { "id": "q1", "title": "ESP32 按键控制 LED",
          "constraints": { "requiredPins": ["GPIO2", "GPIO3"] } }
      },
      "payload": {
        "student": {
          "wires": [{ "from": "board.gpio2", "to": "led.a" }],
          "code": "#define LED 2\nvoid loop(){digitalWrite(LED,HIGH);}",
          "platform": "esp32"
        },
        "reference": {
          "wires": [{ "from": "board.gpio2", "to": "led.a" }],
          "code": "#define LED 2\n#define KEY 3\nvoid setup(){pinMode(LED,OUTPUT);pinMode(KEY,INPUT_PULLUP);}\nvoid loop(){if(digitalRead(KEY)==LOW)digitalWrite(LED,HIGH);}",
          "platform": "esp32"
        }
      }
    },
    response: {
      "success": true,
      "data": {
        "score": 75,
        "items": [
          { "category": "wiring", "score": 35, "maxScore": 40, "comment": "LED 连线正确，缺按键连线" },
          { "category": "code", "score": 20, "maxScore": 30, "comment": "缺少 setup 函数和按键判断" },
          { "category": "pin", "score": 20, "maxScore": 20, "comment": "引脚约束满足" },
          { "category": "style", "score": 0, "maxScore": 10, "comment": "代码格式不规范" }
        ],
        "overallComment": "基本完成 LED 控制，但缺少按键逻辑，建议补充"
      },
      "error": null,
      "latencyMs": 1500
    }
  }
};

// 暴露 Schemas 和 Examples 到全局，方便后续开发查阅
window.AI_SCHEMAS  = AI_SCHEMAS;
window.AI_EXAMPLES = AI_EXAMPLES;

class ExternalAIAdapter {
  constructor(config) {
    this.config = config;
  }

  /**
   * 统一请求入口（TODO：后续实现真实联网调用）
   *
   * 【后续开发人员只需在此方法内实现 fetch 请求】
   *   - 入参 request 已是标准化结构（参考 AI_SCHEMAS）
   *   - 出参必须返回标准化响应 { success, data, error, latencyMs }
   *   - 异常/超时/网络错误请捕获后返回 success=false，AIDispatcher 会自动降级到本地
   *
   * @param {Object} request 标准化请求体（结构见 AI_SCHEMAS）
   * @returns {Promise<Object>} 标准化响应体
   */
  async _request(request) {
    // ====================================================
    // TODO[后续开发]：
    //   1. 根据 this.config.getConfig().provider 构造对应大模型请求体
    //      - doubao: 豆包 API 格式 (Ark)
    //      - gpt:    OpenAI Chat Completions 格式
    //      - ollama: 本地 Ollama /api/chat 格式（无需 apiKey）
    //   2. 使用 fetch 调用 this.config.getConfig().endpoint
    //      headers: {
    //        'Content-Type': 'application/json',
    //        'Authorization': 'Bearer ' + this.config.getConfig().apiKey
    //      }
    //      body: JSON.stringify({
    //        model:       this.config.getConfig().model,
    //        messages:    [{role:'system',content:prompt},{role:'user',content:JSON.stringify(request)}],
    //        temperature: this.config.getConfig().temperature,
    //        max_tokens:  this.config.getConfig().maxTokens
    //      })
    //   3. 超时控制：AbortController + this.config.getConfig().timeoutMs
    //   4. 解析返回内容，提取 JSON（注意可能包裹在 ```json 代码块中）
    //   5. 异常捕获后返回 { success: false, data: null, error: '...', latencyMs: N }
    // ====================================================

    console.warn('[ExternalAIAdapter] 联网逻辑未实现，请由后续开发成员补全', request);
    return {
      success: false,
      data: null,
      error: '外部 AI 联网逻辑未实现（预留接口）',
      latencyMs: 0
    };
  }

  /* ============ 场景 1：元件意图推荐 ============
   * 入参结构参考：AI_SCHEMAS.recommend.request
   * 出参结构参考：AI_SCHEMAS.recommend.response
   * 示例参考：    AI_EXAMPLES.recommend
   * 数据来源：
   *   - ctx.boards      ← CanvasEngine.boards
   *   - ctx.components  ← CanvasEngine.components
   *   - ctx.platform    ← AiRecommender.getPlatform()
   * ========================================================== */
  async recommendComponents(ctx) {
    return this._request({
      scenario: 'recommend',             // [固定] 场景标识
      context: {                         // 画布上下文
        boards:     ctx?.boards || [],     // 开发板列表
        components: ctx?.components || [], // 元件列表
        platform:   ctx?.platform || 'arduino'
      },
      payload: {                         // 场景特定入参
        intent: ctx?.intent || ''        // 用户拖拽意图
      }
    });
  }

  /* ============ 场景 2：自动布线 + 代码生成 ============
   * 入参结构参考：AI_SCHEMAS.wire.request
   * 出参结构参考：AI_SCHEMAS.wire.response
   * 示例参考：    AI_EXAMPLES.wire
   * 数据来源：
   *   - ctx.boards       ← CanvasEngine.boards
   *   - ctx.components   ← CanvasEngine.components
   *   - ctx.wires        ← ConnectionTool.wires
   *   - param.scenario   ← AiRecommender.recommendScenarios()[0]
   * ========================================================== */
  async autoWire({ scenario, ctx }) {
    return this._request({
      scenario: 'wire',                  // [固定] 场景标识
      context: {                         // 画布上下文
        boards:     ctx?.boards || [],
        components: ctx?.components || [],
        wires:      ctx?.wires || [],      // 当前已有连线
        platform:   ctx?.platform || 'arduino'
      },
      payload: {                         // 场景特定入参
        scenario: {                      // 目标场景对象
          id:   scenario?.id || '',
          name: scenario?.name || ''
        },
        constraints: scenario?.constraints || null  // 题目约束（可选）
      }
    });
  }

  /* ============ 场景 3：逆向纠错 ============
   * 入参结构参考：AI_SCHEMAS.error.request
   * 出参结构参考：AI_SCHEMAS.error.response
   * 示例参考：    AI_EXAMPLES.error
   * 数据来源：
   *   - param.code       ← codePreview.innerText（代码预览区）
   *   - param.wires      ← ConnectionTool.wires
   *   - param.components ← CanvasEngine.components
   * ========================================================== */
  async errorCheck({ code, wires, components }) {
    return this._request({
      scenario: 'error',                 // [固定] 场景标识
      context: {                         // 画布上下文
        boards:     [],                    // 可由调用方补充
        components: components || [],
        wires:      wires || [],
        platform:   'arduino'
      },
      payload: {                         // 场景特定入参
        code: code || ''                  // 待检查的代码文本
      }
    });
  }

  /* ============ 场景 4：自然语言解析 ============
   * 入参结构参考：AI_SCHEMAS.nl.request
   * 出参结构参考：AI_SCHEMAS.nl.response
   * 示例参考：    AI_EXAMPLES.nl
   * 数据来源：
   *   - param.text       ← NL 输入框
   *   - param.ctx.*      ← CanvasEngine 画布数据
   * ========================================================== */
  async parseNL({ text, ctx }) {
    return this._request({
      scenario: 'nl',                    // [固定] 场景标识
      context: {                         // 画布上下文
        boards:     ctx?.boards || [],
        components: ctx?.components || [],
        platform:   ctx?.platform || 'arduino'
      },
      payload: {                         // 场景特定入参
        text: text || ''                  // 用户输入的自然语言
      }
    });
  }

  /* ============ 场景 5：作业批改 ============
   * 入参结构参考：AI_SCHEMAS.grade.request
   * 出参结构参考：AI_SCHEMAS.grade.response
   * 示例参考：    AI_EXAMPLES.grade
   * 数据来源：
   *   - param.student    ← 学生作业提交
   *   - param.reference  ← QuestionBank.referenceAnswer（题库参考答案）
   *   - param.question   ← QuestionBank 题目对象
   * ========================================================== */
  async gradeHomework({ student, reference, question }) {
    return this._request({
      scenario: 'grade',                 // [固定] 场景标识
      context: {                         // 画布上下文
        question: question || null        // 题目约束
      },
      payload: {                         // 场景特定入参
        student: {                        // 学生答案
          wires:    student?.wires || [],
          code:     student?.code || '',
          platform: student?.platform || 'arduino'
        },
        reference: {                      // 参考答案
          wires:    reference?.wires || [],
          code:     reference?.code || '',
          platform: reference?.platform || 'arduino'
        }
      }
    });
  }
}

/* ==========================================================
 * 第三部分：AI 调度器
 * ==========================================================
 * 统一对外入口，根据 mode 决定走本地还是外部
 * 各业务模块（AiRecommender / ErrorChecker / NlParser / GradingEngine）
 * 通过此类路由，原有本地逻辑保持不变
 * ========================================================== */

class AIDispatcher {
  constructor(config, adapter) {
    this.config  = config;
    this.adapter = adapter;
    this.local   = null;  // 本地规则引擎代理（由各模块注入）
  }

  /** 注入本地规则引擎入口（不修改原模块，仅引用） */
  bindLocal(localImpl) {
    this.local = localImpl;
  }

  getMode() { return this.config.getMode(); }
  isExternal() { return this.config.isExternalReady(); }

  /* ============ 路由方法 ============
   * 路由策略：
   *   - mode='local'    → 直接调用本地规则引擎
   *   - mode='external' → 调用外部适配器
   *     └─ 若 success=false（网络异常/未实现/超时）→ 自动降级到本地 + 弹窗提示
   * ========================================================== */

  /**
   * 元件推荐
   * @param {Object} ctx 画布上下文
   * @returns {Promise<Object>} 本地返回同步结构，外部返回标准响应
   */
  async recommendComponents(ctx) {
    if (this.isExternal()) {
      const r = await this.adapter.recommendComponents(ctx);
      if (r.success) return r;
      return this._fallback('recommendComponents', r.error, () => this.local?.recommendComponents?.(ctx));
    }
    return this._wrapLocal(() => this.local?.recommendComponents?.(ctx));
  }

  /**
   * 自动布线 + 代码生成
   * @param {Object} param { scenario, ctx }
   */
  async autoWire(param) {
    if (this.isExternal()) {
      const r = await this.adapter.autoWire(param);
      if (r.success) return r;
      return this._fallback('autoWire', r.error, () => this.local?.autoWire?.(param));
    }
    return this._wrapLocal(() => this.local?.autoWire?.(param));
  }

  /**
   * 逆向纠错
   * @param {Object} param { code, wires, components }
   */
  async errorCheck(param) {
    if (this.isExternal()) {
      const r = await this.adapter.errorCheck(param);
      if (r.success) return r;
      return this._fallback('errorCheck', r.error, () => this.local?.errorCheck?.(param));
    }
    return this._wrapLocal(() => this.local?.errorCheck?.(param));
  }

  /**
   * 自然语言解析
   * @param {Object} param { text, ctx }
   */
  async parseNL(param) {
    if (this.isExternal()) {
      const r = await this.adapter.parseNL(param);
      if (r.success) return r;
      return this._fallback('parseNL', r.error, () => this.local?.parseNL?.(param));
    }
    return this._wrapLocal(() => this.local?.parseNL?.(param));
  }

  /**
   * 作业批改
   * @param {Object} param { student, reference, question }
   */
  async gradeHomework(param) {
    if (this.isExternal()) {
      const r = await this.adapter.gradeHomework(param);
      if (r.success) return r;
      return this._fallback('gradeHomework', r.error, () => this.local?.gradeHomework?.(param));
    }
    return this._wrapLocal(() => this.local?.gradeHomework?.(param));
  }

  /**
   * 外部 AI 调用失败时的降级处理
   * - 切换 mode 回 local（避免后续连续失败）
   * - 弹窗友好提示用户
   * - 走本地规则引擎兜底执行
   * - 同步右下角状态标签为 fallback 警示色
   */
  _fallback(apiName, errorMsg, localFn) {
    console.warn(`[AIDispatcher] 外部 AI ${apiName} 调用失败，自动降级到本地规则 AI：`, errorMsg);
    // 切回本地模式（同步到 localStorage，避免下次再走外部失败）
    try { this.config.setMode('local'); } catch (e) { /* ignore */ }
    // 弹窗提示
    this._notifyFallback(apiName, errorMsg);
    // 状态标签警示
    window.aiBridge?.statusIndicator?.showFallback?.(`${apiName}: ${errorMsg || '调用失败'}`);
    // 执行本地兜底
    return this._wrapLocal(localFn);
  }

  /** 友好弹窗提示（避免重复弹窗淹没用户） */
  _notifyFallback(apiName, errorMsg) {
    const KEY = '__ai_fallback_last_ts__';
    const now = Date.now();
    const last = window[KEY] || 0;
    // 5 秒内只弹一次
    if (now - last < 5000) return;
    window[KEY] = now;

    const msg = `外部 AI 调用失败（${apiName}）\n原因：${errorMsg || '未知错误'}\n已自动切换为本地规则 AI，可继续使用。`;
    if (window.globalUtils?.warning) {
      window.globalUtils.warning(msg);
    } else if (window.toast?.warning) {
      window.toast.warning(msg);
    } else {
      console.warn('[AIDispatcher] ' + msg);
    }
  }

  /** 包装本地同步返回为标准响应结构 */
  _wrapLocal(fn) {
    try {
      const data = fn ? fn() : null;
      return { success: true, data, error: null, latencyMs: 0 };
    } catch (e) {
      console.error('[AIDispatcher] 本地 AI 执行失败', e);
      return { success: false, data: null, error: e.message, latencyMs: 0 };
    }
  }
}

/* ==========================================================
 * 第三部分补丁：全局 AI 状态指示器（右下角标签）
 * ==========================================================
 * - 学生端：只读显示当前 AI 模式
 * - 教师端：点击打开 AI 配置面板
 * - 外部调用失败时显示 fallback 警示色（橙色），3 秒后自动恢复
 * ========================================================== */

class AIStatusIndicator {
  constructor(config) {
    this.config    = config;
    this.el        = null;     // 根容器
    this.textEl    = null;     // 文本节点
    this.timer     = null;     // fallback 恢复计时器
    this._init();
  }

  _init() {
    // 等 DOM 就绪
    const ready = () => {
      this.el     = document.getElementById('ai-status-tag');
      this.textEl = document.getElementById('ai-status-text');
      if (!this.el) return false;
      // 监听配置变化
      this.config.onChange(() => this.refresh());
      // 初始渲染
      this.refresh();
      // 教师端点击打开配置面板
      if (document.body.classList.contains('teacher-end') && window.aiBridge?.panel) {
        this.el.style.cursor = 'pointer';
        this.el.onclick = () => window.aiBridge.panel.open();
      }
      return true;
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', ready);
    } else {
      ready();
    }
  }

  /** 根据当前 mode 刷新显示 */
  refresh() {
    if (!this.el || !this.textEl) return;
    const mode  = this.config.getMode();
    const ready = this.config.isExternalReady();

    this.el.classList.remove('local', 'external', 'fallback');

    if (mode === 'external' && ready) {
      this.el.classList.add('external');
      this.textEl.textContent = '外部大模型 AI';
      this.el.title = '当前使用外部大模型（点击查看配置）';
    } else if (mode === 'external' && !ready) {
      // mode=external 但配置不完整 → 强制降级本地
      this.el.classList.add('local');
      this.textEl.textContent = '本地规则 AI（未配置外部AI）';
      this.el.title = '未填写外部 AI 服务地址或密钥，已强制降级本地规则 AI';
    } else {
      this.el.classList.add('local');
      this.textEl.textContent = '本地规则 AI';
      this.el.title = '当前使用本地规则 AI（离线）';
    }
  }

  /** 临时显示 fallback 警示状态（外部调用失败时调用） */
  showFallback(reason) {
    if (!this.el || !this.textEl) return;
    this.el.classList.remove('local', 'external');
    this.el.classList.add('fallback');
    this.textEl.textContent = '降级本地（外部AI异常）';
    this.el.title = '外部 AI 调用失败：' + (reason || '未知错误') + '\n已自动切换为本地规则 AI';
    // 3 秒后恢复为正常状态显示
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), 3000);
  }
}

/* ==========================================================
 * 第四部分：教师端 AI 配置面板
 * ==========================================================
 * 弹窗形式，从顶栏按钮打开
 * 仅教师端可见，学生端通过 mode 显示当前状态（只读）
 * ========================================================== */

class AIConfigPanel {
  constructor(config) {
    this.config = config;
    this.modal = null;
  }

  open() {
    if (!this.modal) this._build();
    this._fillForm();
    this.modal.classList.remove('hidden');
  }

  close() {
    if (this.modal) this.modal.classList.add('hidden');
  }

  _build() {
    const modal = document.createElement('div');
    modal.className = 'calibration-modal';
    modal.innerHTML = `
      <div class="calibration-mask"></div>
      <div class="calibration-panel" style="max-width:520px;">
        <div class="calibration-header">
          <h3>🤖 外部 AI 大模型配置</h3>
          <button class="calibration-close">×</button>
        </div>
        <div class="calibration-body" style="padding:16px;font-size:13px;line-height:1.8;">

          <div style="margin-bottom:14px;padding:10px;background:rgba(135,206,235,0.1);border-radius:6px;border-left:3px solid #87ceeb;">
            <strong>分层说明：</strong><br>
            ① 本地规则 AI：原有离线逻辑，无需联网，保证基础功能可用<br>
            ② 外部大模型 AI：调用云端 API，能力更强（需后续开发联网代码）
          </div>

          <div style="margin-bottom:12px;">
            <label style="display:block;margin-bottom:6px;font-weight:bold;">AI 模式切换</label>
            <select id="ai-mode-select" class="cal-input" style="width:100%;padding:6px;">
              <option value="local">本地规则 AI（离线可用）</option>
              <option value="external">外部大模型 AI（需联网）</option>
            </select>
          </div>

          <div style="margin-bottom:12px;">
            <label style="display:block;margin-bottom:6px;font-weight:bold;">服务提供商</label>
            <select id="ai-provider" class="cal-input" style="width:100%;padding:6px;">
              <option value="">请选择</option>
              <option value="doubao">豆包（字节跳动）</option>
              <option value="gpt">OpenAI GPT</option>
              <option value="ollama">本地 Ollama</option>
              <option value="custom">自定义</option>
            </select>
          </div>

          <div style="margin-bottom:12px;">
            <label style="display:block;margin-bottom:6px;font-weight:bold;">API 服务地址</label>
            <input id="ai-endpoint" class="cal-input" style="width:100%;padding:6px;"
              placeholder="如 https://api.example.com/v1/chat" />
          </div>

          <div style="margin-bottom:12px;">
            <label style="display:block;margin-bottom:6px;font-weight:bold;">API 密钥</label>
            <input id="ai-apikey" type="password" class="cal-input" style="width:100%;padding:6px;"
              placeholder="sk-..." />
          </div>

          <div style="display:flex;gap:12px;margin-bottom:12px;">
            <div style="flex:1;">
              <label style="display:block;margin-bottom:6px;font-weight:bold;">模型名称</label>
              <input id="ai-model" class="cal-input" style="width:100%;padding:6px;"
                placeholder="如 gpt-4o-mini" />
            </div>
            <div style="flex:1;">
              <label style="display:block;margin-bottom:6px;font-weight:bold;">温度 (0-1)</label>
              <input id="ai-temperature" type="number" min="0" max="1" step="0.1"
                class="cal-input" style="width:100%;padding:6px;" />
            </div>
          </div>

          <div style="display:flex;gap:12px;margin-bottom:12px;">
            <div style="flex:1;">
              <label style="display:block;margin-bottom:6px;font-weight:bold;">最大 Tokens</label>
              <input id="ai-maxtokens" type="number" min="100"
                class="cal-input" style="width:100%;padding:6px;" />
            </div>
            <div style="flex:1;">
              <label style="display:block;margin-bottom:6px;font-weight:bold;">超时 (ms)</label>
              <input id="ai-timeout" type="number" min="1000"
                class="cal-input" style="width:100%;padding:6px;" />
            </div>
          </div>

          <div style="padding:10px;background:rgba(229,62,62,0.08);border-radius:6px;border-left:3px solid #e53e3e;font-size:12px;color:#fc8181;">
            ⚠ 提示：当前版本外部 AI 仅预留接口，联网逻辑需由后续开发成员在
            <code style="background:rgba(0,0,0,0.3);padding:1px 4px;border-radius:2px;">js/ai-bridge.js</code>
            的 <code style="background:rgba(0,0,0,0.3);padding:1px 4px;border-radius:2px;">ExternalAIAdapter._request</code>
            中实现 TODO 标记处补全。
          </div>
        </div>
        <div class="calibration-footer">
          <button class="cal-btn" id="ai-cancel">取消</button>
          <button class="cal-btn primary" id="ai-save">保存配置</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    this.modal = modal;

    // 事件绑定
    modal.querySelector('.calibration-close').onclick = () => this.close();
    modal.querySelector('.calibration-mask').onclick  = () => this.close();
    modal.querySelector('#ai-cancel').onclick         = () => this.close();
    modal.querySelector('#ai-save').onclick   = () => this._save();
  }

  _fillForm() {
    const c = this.config.getConfig();
    const m = this.config.getMode();
    this.modal.querySelector('#ai-mode-select').value   = m;
    this.modal.querySelector('#ai-provider').value      = c.provider || '';
    this.modal.querySelector('#ai-endpoint').value      = c.endpoint || '';
    this.modal.querySelector('#ai-apikey').value        = c.apiKey || '';
    this.modal.querySelector('#ai-model').value         = c.model || '';
    this.modal.querySelector('#ai-temperature').value   = c.temperature ?? 0.3;
    this.modal.querySelector('#ai-maxtokens').value     = c.maxTokens ?? 2000;
    this.modal.querySelector('#ai-timeout').value       = c.timeoutMs ?? 15000;
  }

  _save() {
    // ===== 第六阶段：增强表单校验 =====
    const provider    = this.modal.querySelector('#ai-provider').value;
    const endpoint    = this.modal.querySelector('#ai-endpoint').value.trim();
    const apiKey      = this.modal.querySelector('#ai-apikey').value.trim();
    const model       = this.modal.querySelector('#ai-model').value.trim();
    const temperature = parseFloat(this.modal.querySelector('#ai-temperature').value);
    const maxTokens   = parseInt(this.modal.querySelector('#ai-maxtokens').value, 10);
    const timeoutMs   = parseInt(this.modal.querySelector('#ai-timeout').value, 10);
    const mode        = this.modal.querySelector('#ai-mode-select').value;

    // 工具：弹出错误提示（兼容 globalUtils / toast / alert）
    const _err = (msg) => {
      if (window.globalUtils?.warning)      window.globalUtils.warning(msg);
      else if (window.toast?.warning)       window.toast.warning(msg);
      else                                  alert(msg);
    };
    const _ok = (msg) => {
      if (window.globalUtils?.success)      window.globalUtils.success(msg);
      else if (window.toast?.success)       window.toast.success(msg);
      else                                  alert(msg);
    };

    // 1. provider 必选
    if (!provider) {
      _err('请选择服务提供商');
      return;
    }

    // 2. endpoint 非空 + URL 合法性
    if (!endpoint) {
      _err('请填写 API 服务地址');
      return;
    }
    try {
      const u = new URL(endpoint);
      if (!['http:', 'https:'].includes(u.protocol)) {
        _err('服务地址必须以 http:// 或 https:// 开头');
        return;
      }
    } catch (e) {
      _err('服务地址格式不正确，请输入完整的 URL（如 https://api.example.com/v1/chat）');
      return;
    }

    // 3. apiKey 非空（Ollama 本地部署可空）
    if (provider !== 'ollama' && !apiKey) {
      _err('请填写 API 密钥（本地 Ollama 部署可不填）');
      return;
    }

    // 4. model 非空
    if (!model) {
      _err('请填写模型名称');
      return;
    }

    // 5. 数值范围校验
    if (isNaN(temperature) || temperature < 0 || temperature > 1) {
      _err('温度值应在 0-1 之间');
      return;
    }
    if (isNaN(maxTokens) || maxTokens < 100) {
      _err('最大 Tokens 不能小于 100');
      return;
    }
    if (isNaN(timeoutMs) || timeoutMs < 1000) {
      _err('超时时间不能小于 1000ms');
      return;
    }

    // 6. 保存配置
    const newConfig = { provider, endpoint, apiKey, model, temperature, maxTokens, timeoutMs };
    this.config.save(newConfig);

    // 7. 切换模式（带降级保护）
    const ok = this.config.setMode(mode);
    if (mode === 'external' && !ok) {
      _err('配置不完整，无法切换到外部 AI，仍使用本地规则 AI');
      return;
    }

    // 8. 提示生效范围
    const scopeMsg = mode === 'external'
      ? `✅ 配置已保存\n生效范围：学生端 + 教师端（共享 localStorage）\n当前模式：外部大模型 AI（${provider} / ${model}）\n注意：联网逻辑需后续在 ExternalAIAdapter._request 中实现`
      : `✅ 配置已保存\n生效范围：学生端 + 教师端（共享 localStorage）\n当前模式：本地规则 AI（离线可用）`;
    _ok(scopeMsg);

    this.close();
  }
}

/* ==========================================================
 * 第五部分：统一对外暴露
 * ========================================================== */

const aiBridge = {
  config:           new AIConfig(),
  adapter:          null,
  dispatcher:       null,
  panel:            null,
  statusIndicator:  null
};
aiBridge.adapter         = new ExternalAIAdapter(aiBridge.config);
aiBridge.dispatcher      = new AIDispatcher(aiBridge.config, aiBridge.adapter);
aiBridge.panel           = new AIConfigPanel(aiBridge.config);
aiBridge.statusIndicator = new AIStatusIndicator(aiBridge.config);

window.AIConfig          = AIConfig;
window.ExternalAIAdapter = ExternalAIAdapter;
window.AIDispatcher      = AIDispatcher;
window.AIConfigPanel     = AIConfigPanel;
window.AIStatusIndicator = AIStatusIndicator;
window.aiBridge          = aiBridge;
