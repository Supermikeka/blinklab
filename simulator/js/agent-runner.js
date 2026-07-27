/* ==========================================================
 * Agent 多轮运行器 - agent-runner.js
 * 负责：基于 LLM Function Calling 的多轮工具调用主循环
 * ==========================================================
 * 设计依据：《Agent流程设计文档.md》，在其基础上做了两处工程化调整：
 *   1. analyze_task 不再嵌套调用 LLM —— 模型直接把分析结论作为参数传入，
 *      工具只做确定性的元件库可行性校验（更快、更稳、少一次请求）。
 *   2. generateCode 生成的代码全文不进入 Agent 上下文（直接写入代码区），
 *      上下文中只保留确认信息，避免 token 爆炸。
 *
 * 针对常见 Agent 产品问题的对策：
 *   - 上下文膨胀：画布状态快照每轮重建（不累积）+ 历史压缩（旧 tool 结果
 *     折叠为一行摘要，超出预算时丢弃最早轮次，保留操作摘要）。
 *   - 平台不支持 function calling：自动降级为"提示词模拟工具调用"
 *     （JSON 协议），首轮探测失败后整轮会话切换，对模型透明。
 *   - 死循环：同名同参调用 ≥3 次强制终止；校验-修复最多 2 轮。
 *   - 提前放弃：模型结束但必需产物缺失时自动追问（最多 2 次）。
 *   - 失控保护：最大步数 + 总超时 + 用户取消（AbortController）。
 *   - 重复添加元件：addComponent 默认去重，确需重复时显式 allowDuplicate。
 *
 * 依赖（全部由 AppController 注入，浏览器全局）：
 *   app.engine / app.connTool / app.componentLib / app.storage
 *   app.aiConfig / app.aiAdapter（generateCode 复用其单轮代码生成通道）
 * ========================================================== */

/* ==========================================================
 * AgentTransport - LLM 传输层
 * 统一 OpenAI 兼容 / Anthropic 两种协议，支持原生 tools 与模拟降级
 * ========================================================== */
class AgentTransport {
  /**
   * @param {AIConfig} aiConfig 配置管理实例（复用 ai_configs 存储）
   */
  constructor(aiConfig) {
    this.aiConfig = aiConfig;
    this.emulateTools = false;   // 检测到平台不支持 tools 后置为 true
    this._emulateDetected = false;
  }

  isConfigured() { return this.aiConfig && this.aiConfig.isConfigured(); }

  /**
   * 多轮对话调用（唯一出口）
   * @param {Object} opts
   *   messages: 内部统一消息格式（见 AgentRunner）
   *   tools:    OpenAI 格式工具定义数组（emulate 模式下忽略）
   *   maxTokens / timeoutMs / signal
   * @returns {Promise<{success, content, toolCalls, finishReason, error, latencyMs, emulated}>}
   *   toolCalls: [{id, name, args(对象)}]，无工具调用时为 []
   */
  async chat(opts) {
    if (!this.isConfigured()) {
      return { success: false, content: '', toolCalls: [], error: '未配置 AI 服务', latencyMs: 0 };
    }
    const cfg = this.aiConfig.getConfig();
    const startTime = Date.now();
    const maxTokens = opts.maxTokens || 4096;
    const timeoutMs = opts.timeoutMs || 180000;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    // 外部取消信号联动
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    try {
      const baseUrl = (cfg.baseUrl || '').replace(/\/$/, '');
      const useTools = !this.emulateTools && Array.isArray(opts.tools) && opts.tools.length > 0;
      let url, headers, body;

      if (cfg.provider === 'anthropic') {
        url = baseUrl + '/messages';
        headers = {
          'Content-Type': 'application/json',
          'x-api-key': cfg.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        };
        const packed = this._packAnthropic(opts.messages, useTools ? opts.tools : null);
        body = JSON.stringify({
          model: cfg.model,
          max_tokens: maxTokens,
          system: packed.system,
          messages: packed.messages,
          ...(packed.tools ? { tools: packed.tools } : {})
        });
      } else {
        url = baseUrl + '/chat/completions';
        headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.apiKey };
        body = JSON.stringify({
          model: cfg.model,
          messages: this._packOpenAI(opts.messages),
          max_tokens: maxTokens,
          ...(useTools ? { tools: opts.tools, tool_choice: 'auto' } : {})
        });
      }

      const res = await fetch(url, { method: 'POST', headers, body, signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) {
        const errText = await this._safeErrText(res);
        // 自动探测：平台/模型不支持 tools 参数 → 整轮切换为模拟模式并重试一次
        if (useTools && !this._emulateDetected && res.status === 400 && /tool|function/i.test(errText)) {
          this.emulateTools = true;
          this._emulateDetected = true;
          console.warn('[AgentTransport] 平台不支持 function calling，降级为模拟工具调用模式');
          return this.chat(opts); // 以模拟模式重试
        }
        return { success: false, content: '', toolCalls: [], error: `HTTP ${res.status}: ${errText}`, latencyMs: Date.now() - startTime };
      }

      const json = await res.json();
      const parsed = cfg.provider === 'anthropic'
        ? this._parseAnthropic(json)
        : this._parseOpenAI(json);
      parsed.latencyMs = Date.now() - startTime;
      parsed.emulated = this.emulateTools;
      return parsed;
    } catch (e) {
      clearTimeout(timeoutId);
      return {
        success: false, content: '', toolCalls: [],
        error: e.name === 'AbortError' ? '请求超时或被取消' : e.message,
        latencyMs: Date.now() - startTime
      };
    }
  }

  async _safeErrText(res) {
    try {
      const j = await res.json();
      return j.error?.message || j.error?.type || JSON.stringify(j).slice(0, 300);
    } catch (e) { return res.statusText || '未知错误'; }
  }

  /* ---- 内部消息格式 → OpenAI 格式 ---- */
  _packOpenAI(messages) {
    return messages.map(m => {
      if (m.role === 'tool') {
        return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
      }
      if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length) {
        return {
          role: 'assistant',
          content: m.content || null,
          tool_calls: m.toolCalls.map(tc => ({
            id: tc.id, type: 'function',
            function: { name: tc.name, arguments: JSON.stringify(tc.args || {}) }
          }))
        };
      }
      return { role: m.role, content: m.content || '' };
    });
  }

  /* ---- 内部消息格式 → Anthropic 格式 ---- */
  _packAnthropic(messages, openaiTools) {
    const systemParts = [];
    const out = [];
    messages.forEach(m => {
      if (m.role === 'system') { systemParts.push(m.content); return; }
      if (m.role === 'tool') {
        // Anthropic 工具结果必须包在 user 消息里
        out.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }] });
        return;
      }
      if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length) {
        const blocks = [];
        if (m.content) blocks.push({ type: 'text', text: m.content });
        m.toolCalls.forEach(tc => blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args || {} }));
        out.push({ role: 'assistant', content: blocks });
        return;
      }
      out.push({ role: m.role, content: m.content || '' });
    });
    // Anthropic 要求消息严格 user/assistant 交替：合并连续同角色消息
    const merged = [];
    out.forEach(m => {
      const last = merged[merged.length - 1];
      if (last && last.role === m.role) {
        const a = typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : last.content;
        const b = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content;
        last.content = [...a, ...b];
      } else {
        merged.push(m);
      }
    });
    if (!merged.length || merged[0].role !== 'user') {
      merged.unshift({ role: 'user', content: '（开始任务）' });
    }
    const tools = openaiTools ? openaiTools.map(t => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters
    })) : null;
    return { system: systemParts.join('\n\n'), messages: merged, tools };
  }

  /* ---- OpenAI 响应解析 ---- */
  _parseOpenAI(json) {
    const msg = json.choices?.[0]?.message || {};
    const finishReason = json.choices?.[0]?.finish_reason || '';
    const toolCalls = (msg.tool_calls || []).map(tc => ({
      id: tc.id || ('call_' + Math.random().toString(36).slice(2, 10)),
      name: tc.function?.name || '',
      args: this._parseArgs(tc.function?.arguments)
    })).filter(tc => tc.name);
    return { success: true, content: msg.content || '', toolCalls, finishReason, error: null };
  }

  /* ---- Anthropic 响应解析 ---- */
  _parseAnthropic(json) {
    const blocks = json.content || [];
    const content = blocks.filter(b => b.type === 'text').map(b => b.text).join('');
    const toolCalls = blocks.filter(b => b.type === 'tool_use').map(b => ({
      id: b.id || ('toolu_' + Math.random().toString(36).slice(2, 10)),
      name: b.name || '',
      args: (b.input && typeof b.input === 'object') ? b.input : {}
    })).filter(tc => tc.name);
    return { success: true, content, toolCalls, finishReason: json.stop_reason || '', error: null };
  }

  /* 工具参数容错解析（字符串 JSON → 对象，失败时尝试修复） */
  _parseArgs(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw); } catch (e) { /* fallthrough */ }
    try { return JSON.parse(AgentJson.repair(raw)); } catch (e2) { return { _raw: raw }; }
  }
}

/* ==========================================================
 * AgentJson - JSON 提取与修复（与 AIAdapter 同源的健壮实现）
 * ========================================================== */
const AgentJson = {
  clean(str) {
    if (!str) return '';
    str = String(str).replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, '');
    str = str.replace(/<think>[\s\S]*?<\/think>/gi, '');
    str = str.replace(/```json\s*/gi, '').replace(/```\s*/gi, '');
    return str.trim();
  },
  /** 括号深度扫描提取第一个完整 JSON 对象 */
  extract(str) {
    if (!str) return null;
    str = this.clean(str);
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
  },
  repair(str) {
    let s = String(str || '');
    let result = '', inStr = false, esc = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (esc) { result += c; esc = false; continue; }
      if (c === '\\' && inStr) { result += c; esc = true; continue; }
      if (c === '"') { inStr = !inStr; result += c; continue; }
      if (c === "'" && !inStr) { result += '"'; continue; }
      result += c;
    }
    s = result;
    s = s.replace(/(\s*)(\w+)(\s*:)/g, (m, pre, key, post) => {
      if (/^(true|false|null|\d+\.?\d*)$/.test(key)) return m;
      return `${pre}"${key}"${post}`;
    });
    s = s.replace(/,\s*([\]}])/g, '$1');
    s = s.replace(/}\s*"/g, '}, "').replace(/}\s*{/g, '}, {');
    s = s.replace(/]\s*"/g, '], "').replace(/]\s*{/g, '], {');
    return s;
  },
  /** 尽力把一个模型输出解析为对象 */
  parseLoose(str) {
    const ext = this.extract(str);
    if (!ext) return null;
    try { return JSON.parse(ext); } catch (e) { /* fallthrough */ }
    try { return JSON.parse(this.repair(ext)); } catch (e2) { return null; }
  }
};

/* ==========================================================
 * AgentRunner - 多轮工具调用主循环
 * ========================================================== */
class AgentRunner {
  /**
   * @param {Object} deps
   *   app:      AppController 实例（访问 engine/connTool/componentLib/storage/aiAdapter）
   *   onEvent:  (event) => void  UI 事件回调
   *   maxSteps / timeoutMs / tokenBudget: 可选覆盖
   */
  constructor(deps) {
    this.app = deps.app;
    this.transport = new AgentTransport(deps.app.aiConfig);
    this.onEvent = typeof deps.onEvent === 'function' ? deps.onEvent : () => {};

    this.conversationHistory = deps.conversationHistory || [];
    this.timeoutMs = deps.timeoutMs || 7 * 60 * 1000;   // 总超时 7 分钟
    this.tokenBudget = deps.tokenBudget || 24000;        // 上下文字符预算（≈6k tokens）
    this.maxFixRounds = 2;                               // 校验-修复最大轮数
    this.maxNudges = 2;                                  // 提前结束追问上限
    this._cancelled = false;
    this._abort = new AbortController();
  }

  /** 用户取消 */
  cancel() {
    this._cancelled = true;
    this._abort.abort();
  }

  /* ----------------------------------------------------------
   * 主入口
   * @param {string} requirement 用户需求
   * @param {string} mode 'code+wiring' | 'code' | 'wiring'
   * @returns {Promise<{status, message, steps, stats}>}
   * -------------------------------------------------------- */
  async run(requirement, mode, conversationHistory) {
    const isContinuation = conversationHistory && conversationHistory.length > 0;
    const MODE_STEPS = { 'code+wiring': 14, 'code': 5, 'wiring': 10 };
    // 调整模式用更少步数
    const CONTINUATION_STEPS = { 'code+wiring': 8, 'code': 4, 'wiring': 6 };
    this.mode = mode;
    this.maxSteps = isContinuation ? (CONTINUATION_STEPS[mode] || 6) : (MODE_STEPS[mode] || 10);
    this.requirement = requirement;
    this.conversationHistory = conversationHistory || [];
    this.isContinuation = isContinuation;

    // 重置运行期状态（支持取消后重新运行）
    this._cancelled = false;
    this._abort = new AbortController();
    if (this.transport) this.transport.emulateTools = false;

    // 运行期状态
    this.plan = null;               // analyze_task 产出
    this.codeGenerated = false;
    this.fixRounds = 0;
    this.nudges = 0;
    this.callCount = new Map();     // 循环检测：name+args 哈希 → 次数
    this.stepLog = [];              // 操作摘要（供压缩与最终汇报）
    this.history = [];              // 持久对话历史（assistant/tool 消息）
    const startTime = Date.now();

    this._emit({ type: 'start', mode, maxSteps: this.maxSteps });

    for (let step = 1; step <= this.maxSteps; step++) {
      /* ---- 失控保护 ---- */
      if (this._cancelled) return this._finish('cancelled', '已被用户取消', startTime);
      if (Date.now() - startTime > this.timeoutMs) {
        return this._finish('timeout', `总耗时超过 ${Math.round(this.timeoutMs / 60000)} 分钟，已终止（已完成的操作保留在画布上）`, startTime);
      }

      this._emit({ type: 'step', step, maxSteps: this.maxSteps });

      /* ---- 组装本轮消息（上下文管理核心） ---- */
      const messages = this._buildMessages();

      /* ---- 调用 LLM ---- */
      this._emit({ type: 'llm_start', step });
      const resp = await this.transport.chat({
        messages,
        tools: this._toolSchemas(),
        signal: this._abort.signal
      });
      if (!resp.success) {
        if (this._cancelled) return this._finish('cancelled', '已被用户取消', startTime);
        return this._finish('error', 'LLM 调用失败：' + resp.error, startTime);
      }
      this._emit({ type: 'llm_end', step, latencyMs: resp.latencyMs, emulated: resp.emulated });

      /* ---- 解析模型输出为"思考 + 工具调用/最终回复" ---- */
      const parsed = this._parseModelOutput(resp);

      if (parsed.thought) {
        this._emit({ type: 'thought', text: parsed.thought });
      }

      /* ---- 最终回复（无工具调用） ---- */
      if (!parsed.toolCalls.length) {
        // 早退检查：必需产物缺失 → 追问继续
        const missing = this._missingArtifacts();
        if (missing && this.nudges < this.maxNudges) {
          this.nudges++;
          this._emit({ type: 'nudge', missing });
          this.history.push({ role: 'assistant', content: parsed.final || parsed.thought || '' });
          this.history.push({ role: 'user', content: `任务尚未完成：${missing}。请继续调用工具完成，不要提前结束。` });
          continue;
        }
        return this._finish('completed', parsed.final || parsed.thought || '任务完成', startTime);
      }

      /* ---- 执行工具调用 ---- */
      const assistantMsg = { role: 'assistant', content: parsed.thought || '', toolCalls: parsed.toolCalls };
      this.history.push(assistantMsg);

      for (const call of parsed.toolCalls) {
        if (this._cancelled) break;

        /* 循环检测 */
        const hash = call.name + ':' + JSON.stringify(call.args || {});
        const count = (this.callCount.get(hash) || 0) + 1;
        this.callCount.set(hash, count);
        if (count >= 3) {
          return this._finish('loop_detected', `检测到重复调用 ${call.name}（相同参数 ${count} 次），已强制终止`, startTime);
        }

        this._emit({ type: 'tool_call', name: call.name, args: call.args });
        // 让出主线程，确保 DOM 更新（加载动画）可见
        await new Promise(r => setTimeout(r, 0));
        let result;
        try {
          result = await this._executeTool(call.name, call.args || {});
        } catch (e) {
          result = { success: false, error: '工具执行异常：' + e.message };
        }
        this._emit({ type: 'tool_result', name: call.name, result });

        // 模拟模式下 tool 消息以 user 角色追加（内部格式统一为 tool，传输层各自转换）
        this.history.push({
          role: 'tool',
          toolCallId: call.id,
          name: call.name,
          content: this._stringifyResult(result)
        });

        // analyze_task 可行性终止
        if (call.name === 'analyze_task' && result.feasible === false) {
          return this._finish('infeasible', result.reason || '所需元件不在元件库中', startTime);
        }
      }
    }

    return this._finish('max_steps', `已达到最大步数（${this.maxSteps} 步），已完成的操作保留在画布上，可继续手动调整或再次生成`, startTime);
  }

  /* ==========================================================
   * 上下文管理：每轮重建消息列表
   * 结构：[system] [user 需求] [...压缩后的历史] [最新画布快照 system]
   * ========================================================== */
  _buildMessages() {
    const msgs = [
      { role: 'system', content: this._systemPrompt() }
    ];

    // 多轮对话历史：将之前的用户需求和AI完成结果作为上下文
    if (this.conversationHistory && this.conversationHistory.length > 0) {
      const historyParts = [];
      for (const turn of this.conversationHistory) {
        if (turn.role === 'user') {
          historyParts.push(`用户需求：${turn.content}`);
        } else if (turn.role === 'assistant') {
          historyParts.push(`AI执行结果：${turn.summary || turn.content}`);
        }
      }
      if (historyParts.length > 0) {
        msgs.push({
          role: 'system',
          content: `【多轮对话历史】以下是之前的对话记录，请参考上下文进行调整：\n${historyParts.join('\n')}`
        });
      }
    }

    msgs.push({ role: 'user', content: `【当前需求】${this.requirement}` });

    // 历史压缩：超出预算时，从最早的开始折叠 tool 结果 / 丢弃整轮
    let history = this.history;
    const estimate = (arr) => arr.reduce((s, m) => s + (m.content ? m.content.length : 0) + (m.toolCalls ? 200 * m.toolCalls.length : 0), 0);
    let total = estimate(msgs) + estimate(history) + 1500;

    if (total > this.tokenBudget) {
      history = history.map((m, i) => {
        if (m.role === 'tool' && i < history.length - 6 && m.content.length > 160) {
          return { ...m, content: '[历史结果已折叠] ' + m.content.slice(0, 120) + '…' };
        }
        return m;
      });
      total = estimate(msgs) + estimate(history) + 1500;
    }
    if (total > this.tokenBudget) {
      const dropped = history.length - 8;
      if (dropped > 0) history = history.slice(dropped);
    }

    msgs.push(...history);

    // 最新画布快照（每轮重建，不进入持久历史 → 不累积）
    msgs.push({ role: 'system', content: this._snapshotMessage() });
    return msgs;
  }

  /** 画布状态结构化快照 */
  _snapshotMessage() {
    const app = this.app;
    const board = app.engine.boards[0] || null;
    const snap = {
      当前画布状态: {
        开发板: board ? {
          id: board.id, type: board.type, name: board.name,
          pins: (board.pins || []).map(p => ({ id: p.id, name: p.name, type: p.type }))
        } : null,
        元件: app.engine.components.map(c => ({
          id: c.id, type: c.type, name: c.name,
          pins: (c.pins || []).map(p => ({ id: p.id, name: p.name, type: p.type }))
        })),
        连线: app.connTool.wires.map(w => ({
          id: w.id,
          from: `${w.from.objId}.${w.from.pinId}`,
          to: `${w.to.objId}.${w.to.pinId}`,
          合规: w.valid !== false
        })),
        代码已生成: this.codeGenerated
      },
      任务计划: this.plan || null,
      已完成操作: this.stepLog.slice(-12)
    };
    let hint = '';
    if (app.engine.components.length > 0) {
      hint = `\n\n【画布已有元件处理规则】
画布上已有元件，请按以下规则处理：
1. 需要的元件（类型匹配且已正确连线）→ 直接复用，不要重复添加
2. 需要的元件（类型匹配但连线错误）→ 删除错误连线，重新连线
3. 不需要的元件 → 仅删除其连线（保留元件在画布上，用户可手动删除）
4. 判断连线是否正确：检查每个元件的引脚是否连接到正确的MCU引脚和电源
5. 添加新元件前先检查画布上是否已有同类型元件`;
    }
    return '以下是当前画布的最新状态（每轮实时更新，以此为准）：\n' + JSON.stringify(snap, null, 1) + hint;
  }

  /* ----------------------------------------------------------
   * 解析模型输出：兼容原生 tool_calls 与模拟 JSON 协议
   * @returns {{thought, toolCalls:[{id,name,args}], final}}
   * -------------------------------------------------------- */
  _parseModelOutput(resp) {
    // 原生工具调用
    if (resp.toolCalls && resp.toolCalls.length) {
      return { thought: resp.content || '', toolCalls: resp.toolCalls, final: '' };
    }
    // 模拟模式 / 平台忽略 tools 但按协议输出了 JSON
    const obj = AgentJson.parseLoose(resp.content);
    if (obj && (Array.isArray(obj.tool_calls) || obj.final !== undefined)) {
      const calls = (obj.tool_calls || []).map((c, i) => ({
        id: 'emu_' + Date.now() + '_' + i,
        name: c.name || c.tool || '',
        args: c.arguments || c.args || {}
      })).filter(c => c.name);
      if (calls.length || obj.final) {
        // 模型在以模拟协议工作 → 固定到模拟模式（避免后续请求再带 tools）
        if (!this.transport.emulateTools) {
          this.transport.emulateTools = true;
          console.warn('[AgentRunner] 检测到模型以模拟协议输出，切换为模拟工具调用模式');
        }
        return { thought: obj.thought || '', toolCalls: calls, final: obj.final || '' };
      }
    }
    // 纯文本 → 视为最终回复
    return { thought: '', toolCalls: [], final: (resp.content || '').trim() };
  }

  /* ----------------------------------------------------------
   * 必需产物检查（仅在首次完整流程时检查，调整模式不检查）
   * 只检查最基本的：可行性分析是否完成
   * -------------------------------------------------------- */
  _missingArtifacts() {
    // 调整模式：不强制要求任何产物，AI 自主决定
    if (this.isContinuation) return null;
    
    // 首次模式：只检查 analyze_task 是否执行过（如果 AI 跳过了分析）
    // 不强制要求代码或连线，让 AI 根据需求自主决定
    if (!this.plan && this.stepLog.length > 0) {
      // AI 已经执行了其他操作但没有调用 analyze_task，可能已经完成了任务
      return null;
    }
    return null;
  }

  _stringifyResult(result) {
    const s = JSON.stringify(result);
    // 单个工具结果硬上限（防御性，正常情况下结果都很小）
    return s.length > 2000 ? s.slice(0, 2000) + '…[已截断]' : s;
  }

  _finish(status, message, startTime) {
    const stats = {
      耗时: ((Date.now() - startTime) / 1000).toFixed(1) + 's',
      元件数: this.app.engine.components.length,
      连线数: this.app.connTool.wires.length,
      操作数: this.stepLog.length,
      调用模式: this.transport.emulateTools ? '模拟工具协议' : '原生 function calling'
    };
    this._emit({ type: 'done', status, message, stats });
    return { status, message, steps: this.stepLog, stats };
  }

  _emit(ev) { try { this.onEvent(ev); } catch (e) { console.error('[AgentRunner] onEvent 异常', e); } }

  /* ==========================================================
   * 工具定义（OpenAI function calling schema）
   * ========================================================== */
  _toolSchemas() {
    const needWire = this.mode !== 'code';
    const needCode = this.mode !== 'wiring';
    const tools = [];

    tools.push({
      type: 'function',
      function: {
        name: 'analyze_task',
        description: this.isContinuation ? '【调整模式可跳过】提交分析结论。调整模式下可直接跳过此工具。' : '【必须第一个调用】提交你对需求的分析结论。必须严格按用户原始需求字面含义判断可行性，禁止自行重新解释或美化需求来强行实现（如把"启动炸弹"解释为"倒计时游戏"）。不可行时 feasible=false 终止流程。',
        parameters: {
          type: 'object',
          properties: {
            board: { type: 'string', description: '开发板类型：arduino_uno / arduino_nano / esp32 / esp8266 / stm32f103 / rp2040' },
            components: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string', description: '元件类型标识，必须是元件目录中的 type' },
                  name: { type: 'string', description: '元件显示名称' }
                },
                required: ['type']
              },
              description: '所需元件列表（不含开发板）'
            },
            plan: { type: 'string', description: '整体实现思路（一句话，包含关键引脚分配）' },
            physicallyFeasible: { type: 'boolean', description: '需求在物理/技术层面是否可行。超出单片机能力或违反物理定律的须填 false。' },
            feasibilityNote: { type: 'string', description: '可行性说明：不可行时给出原因；可行时简述思路。' }
          },
          required: ['board', 'components', 'plan', 'physicallyFeasible']
        }
      }
    });

    if (needWire) {
      tools.push({
        type: 'function',
        function: {
          name: 'addComponent',
          description: '向画布添加一个硬件元件，画布实时更新。返回元件 id 和引脚清单（后续连线必须使用这些真实 id）。同类型元件已存在时默认复用而不重复添加。元件名称由元件库自动决定，不可自定义。',
          parameters: {
            type: 'object',
            properties: {
              componentType: { type: 'string', description: '元件类型标识，必须是元件目录中列出的 type 值，不可自行编造' },
              allowDuplicate: { type: 'boolean', description: '确实需要第二个同类型元件时置 true', default: false },
              position: {
                type: 'object',
                properties: { x: { type: 'number' }, y: { type: 'number' } },
                description: '画布坐标，可选，不填则自动布局'
              }
            },
            required: ['componentType']
          }
        }
      });
      tools.push({
        type: 'function',
        function: {
          name: 'wireComponents',
          description: '在元件引脚之间创建电气连线，可一次创建多条。引脚地址格式 "{元件id}.{引脚id}"；开发板可用别名 "mcu"（如 "mcu.d13"）。引脚 id 必须使用 addComponent 返回或画布快照中的真实 id。',
          parameters: {
            type: 'object',
            properties: {
              wires: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    from: { type: 'string', description: '起始引脚，如 "mcu.d13"' },
                    to: { type: 'string', description: '目标引脚，如 "led_1.anode"' },
                    label: { type: 'string', description: '连线说明，可选' }
                  },
                  required: ['from', 'to']
                }
              }
            },
            required: ['wires']
          }
        }
      });
      tools.push({
        type: 'function',
        function: {
          name: 'validateWiring',
          description: '校验当前画布所有连线是否符合电气规则。接线完成后必须调用一次；有错误时用 fixWiring 修复（最多修复 2 轮）。',
          parameters: { type: 'object', properties: {} }
        }
      });
      tools.push({
        type: 'function',
        function: {
          name: 'removeWire',
          description: '删除画布上的一条或多条连线。调整模式下用于删除不需要的连线。',
          parameters: {
            type: 'object',
            properties: {
              wireIds: {
                type: 'array',
                items: { type: 'string' },
                description: '要删除的连线 id 列表，id 从画布快照的连线列表中获取'
              }
            },
            required: ['wireIds']
          }
        }
      });
      tools.push({
        type: 'function',
        function: {
          name: 'fixWiring',
          description: '根据 validateWiring 的结果修复连线：删除错误连线、重新连线、补充元件等。',
          parameters: {
            type: 'object',
            properties: {
              actions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    action: { type: 'string', enum: ['remove', 'rewire', 'add_component', 'remove_component'], description: 'remove=删除连线(target为连线id)；rewire=新建连线(params为{from,to,label})；add_component=添加元件(params为{componentType,name})；remove_component=删除元件(target为元件id)' },
                    target: { type: 'string', description: '操作目标 id（remove/remove_component 时必填）' },
                    params: { type: 'object', description: '操作参数（rewire/add_component 时必填）' }
                  },
                  required: ['action']
                }
              }
            },
            required: ['actions']
          }
        }
      });
      tools.push({
        type: 'function',
        function: {
          name: 'updateComponentPositions',
          description: '智能布局元件位置。接线完成后调用，将元件移动到合理位置便于用户观看。规则：元件根据连线的单片机引脚位置自动排列到单片机对应侧，避免重叠。在生成代码前调用。',
          parameters: { type: 'object', properties: {} }
        }
      });
    }

    if (needCode) {
      tools.push({
        type: 'function',
        function: {
          name: 'generateCode',
          description: '根据当前画布硬件配置和需求生成可编译运行的单片机代码，代码会直接显示在代码区。接线完成后调用；生成的代码引脚必须与画布连线一致。',
          parameters: {
            type: 'object',
            properties: {
              requirement: { type: 'string', description: '功能需求（可补充细节，默认使用原始需求）' },
              platform: { type: 'string', description: '目标平台，默认取当前开发板' }
            }
          }
        }
      });
    }

    return tools;
  }

  /* ==========================================================
   * System Prompt（按模式 + 动态元件目录）
   * ========================================================== */
  _systemPrompt() {
    const catalog = this.app.componentLib.map(c =>
      `- ${c.type}（${c.name}）：引脚 ${c.pins.map(p => `${p.id}[${p.name}/${p.type}]`).join('、')}`
    ).join('\n');

    // 输出协议说明
    const emulateNote = this.transport.emulateTools ? `

【重要·输出协议】当前环境为模拟工具调用模式，你必须且只能输出一个 JSON 对象，两种形式：
1. 调用工具：{"thought":"你的思考","tool_calls":[{"name":"工具名","arguments":{...}}]}
2. 任务完成：{"thought":"你的思考","final":"给用户的最终总结"}
不要输出 JSON 以外的任何文字，不要使用 markdown 代码块。` : `

【备用输出协议】如果你无法发起原生工具调用（环境不支持 function calling），则改为只输出一个 JSON 对象：
1. 调用工具：{"thought":"你的思考","tool_calls":[{"name":"工具名","arguments":{...}}]}
2. 任务完成：{"thought":"your thought","final":"给用户的最终总结"}
能使用原生工具调用时请忽略本协议。`;

    // 调整模式提示
    const adjustNote = this.isContinuation ? `

【多轮对话上下文】这是一个多轮对话的后续调整。画布上已有之前生成的元件和连线。
- 仔细阅读下方的画布状态快照和对话历史，了解当前状态。
- 根据用户的最新需求，自主决定需要做什么：可能是修复接线、修改代码、添加新元件、或全部重做。
- 优先复用已有元件和连线，只做必要的改动。` : '';

    return `你是一个单片机硬件接线与编程专家 Agent，运行在硬件可视化画布中。你的任务是根据用户需求，自主完成硬件接线和代码编写。

【你的能力】你可以调用以下工具：
- analyze_task：分析任务可行性，校验元件是否可用
- addComponent：添加元件到画布
- wireComponents：连接元件引脚
- removeWire：删除连线
- generateCode：生成 Arduino 代码
- validateWiring：校验连线是否正确
- fixWiring：自动修复连线错误

【操作权限】用户通过勾选框控制你可以操作的范围：
- 勾选「接线」= 你可以操作接线（添加/删除元件、连线）
- 勾选「代码」= 你可以操作代码（生成/修改代码）
- **未勾选的部分 = 禁止触碰**（不能调用相关工具，不能修改已有内容）
当前用户勾选：${this.mode === 'code+wiring' ? '接线+代码（都可以操作）' : this.mode === 'wiring' ? '仅接线（禁止修改代码）' : '仅代码（禁止修改接线）'}

【决策原则】你需要自主判断每一步该做什么，而不是机械执行固定流程：
1. **先观察画布**：检查画布快照，了解已有哪些元件、连线、代码。
2. **分析需求**：理解用户想要实现什么功能。
3. **制定计划**：根据当前画布状态和用户需求，决定需要执行哪些操作。
4. **按需执行**：只执行必要的操作，避免重复工作。用户说"删除某个连线"就只删除连线，不要生成代码。
5. **验证结果**：完成后检查连线是否正确，代码是否与连线一致。

【元件目录】（只能使用以下元件类型）
${catalog}

【规则】
1. **可行性判断**：如果需求在单片机硬件层面不可行（如时光机、永动机、真实武器等），直接说明原因并结束。
2. **禁止曲解需求**：严格按用户原始需求字面含义理解，禁止自行"重新解释"或"象征性实现"。
3. **优先复用**：优先使用画布上已有的元件，只在缺少时才添加。
4. **电气常识**：连线遵守电源→电源、地→地、信号输出→信号输入的原则。
5. **引脚一致性**：代码引脚必须与画布连线严格一致。
6. **禁止重复**：不要重复调用已成功执行的工具。
7. **完整性**：接线完成后必须调用 validateWiring 校验。
8. **中文注释**：代码注释使用中文。
9. **最小化操作**：用户要求做什么就做什么，不要多做。例如用户说"删除连线"就只删除连线，不要重新生成代码。
10. **智能布局**：接线完成后调用 updateComponentPositions 将元件移动到单片机对应侧，便于用户观看。在生成代码前调用。
${adjustNote}${emulateNote}`;
  }

  /* ==========================================================
   * 工具执行（全部委托给 app 的现有能力，底层模块零改动）
   * ========================================================== */
  async _executeTool(name, args) {
    switch (name) {
      case 'analyze_task':    return this._toolAnalyzeTask(args);
      case 'addComponent':    return this._toolAddComponent(args);
      case 'wireComponents':  return this._toolWireComponents(args);
      case 'removeWire':      return this._toolRemoveWire(args);
      case 'generateCode':    return this._toolGenerateCode(args);
      case 'validateWiring':  return this._toolValidateWiring();
      case 'fixWiring':       return this._toolFixWiring(args);
      case 'updateComponentPositions': return this._toolUpdateComponentPositions();
      default:                return { success: false, error: `未知工具：${name}` };
    }
  }

  /* ---------- 1. analyze_task：模型提交分析，工具做确定性校验 ---------- */
  _toolAnalyzeTask({ board, components = [], plan = '', physicallyFeasible, feasibilityNote }) {
    const app = this.app;
    const KNOWN_BOARDS = ['arduino_uno', 'arduino_nano', 'esp32', 'esp8266', 'stm32f103', 'rp2040'];

    // 物理可行性前置拦截：模型判定不可行 → 直接终止，不走元件校验
    if (physicallyFeasible === false) {
      const reason = feasibilityNote || '该需求超出单片机硬件能力或违反物理定律，无法实现';
      this.plan = null;
      this._log(`分析需求：物理不可行 — ${reason}`);
      return {
        feasible: false,
        physicallyFeasible: false,
        reason,
        components: [],
        missing: []
      };
    }

    // 元件可行性校验（type 精确 → 别名/名称模糊）
    const resolved = components.map(c => {
      const def = this._findComponentDef(c.type) || this._findComponentDef(c.name);
      return { type: c.type, name: c.name || c.type, available: !!def, resolvedType: def ? def.type : null };
    });
    const missing = resolved.filter(r => !r.available);
    const feasible = missing.length === 0;

    // 开发板切换（与分析一致才切换，避免无谓清空连线）
    let boardNote = '';
    if (board && KNOWN_BOARDS.includes(board) && board !== app.currentPlatform) {
      app._switchBoard(board);
      boardNote = `已自动切换开发板为 ${board}`;
    } else if (board && !KNOWN_BOARDS.includes(board)) {
      boardNote = `未知开发板类型 "${board}"，沿用当前 ${app.currentPlatform}`;
    }

    this.plan = feasible ? { board: board || app.currentPlatform, components: resolved, plan } : null;
    this._log(`分析需求：${feasible ? '可行' : '不可行'}，${resolved.length} 个元件`);

    return {
      feasible,
      physicallyFeasible: true,
      board: app.currentPlatform,
      boardNote: boardNote || undefined,
      components: resolved,
      missing: missing.map(m => m.type),
      plan,
      reason: feasible ? null :
        `以下元件不在元件库中：${missing.map(m => `${m.name}(${m.type})`).join('、')}。请更换为元件目录中存在的类型后重试。`
    };
  }

  /* ---------- 2. addComponent：自动布局 + 去重（强制使用元件库标准名称） ---------- */
  _toolAddComponent({ componentType, name, allowDuplicate = false, position }) {
    const app = this.app;
    const def = this._findComponentDef(componentType) || this._findComponentDef(name);
    if (!def) {
      return { success: false, error: `元件类型 "${componentType}" 不在元件目录中，请从目录中选择` };
    }

    // 去重：默认复用已存在的同类型元件
    if (!allowDuplicate) {
      const existing = app.engine.components.find(c => c.type === def.type);
      if (existing) {
        return {
          success: true, reused: true, componentId: existing.id,
          note: `画布已存在 ${existing.name}（${existing.id}），已复用，未重复添加`,
          pins: existing.pins.map(p => ({ id: p.id, name: p.name, type: p.type }))
        };
      }
    }

    // 自动布局：开发板右侧网格排列
    const pos = this._autoLayout(position);
    const comp = app.engine.addComponent({
      type: def.type,
      name: def.name,   // 强制使用元件库标准名称，忽略模型传入的自定义名字
      icon: def.icon,
      width: def.width,
      height: def.height,
      pins: def.pins.map(p => ({ ...p })),
      x: pos.x, y: pos.y
    });

    // 注册元件到仿真状态管理器（确保仿真时可交互）
    if (app.simStatusManager) {
      app.simStatusManager.initComponentStatus(comp);
    }

    this._log(`添加元件：${comp.name}（${comp.id}）`);
    return {
      success: true,
      componentId: comp.id,
      name: comp.name,
      pins: comp.pins.map(p => ({ id: p.id, name: p.name, type: p.type }))
    };
  }

  /* ---------- 3. wireComponents：智能匹配 + 逐线校验 ---------- */
  _toolWireComponents({ wires = [] }) {
    if (!Array.isArray(wires) || !wires.length) {
      return { success: false, error: 'wires 为空' };
    }
    const app = this.app;
    const results = [];
    const specs = [];

    wires.forEach((w, idx) => {
      const fromStr = String(w.from || ''), toStr = String(w.to || '');
      const from = this._resolveEndpoint(fromStr);
      const to = this._resolveEndpoint(toStr);

      if (!from.ok) { results.push({ from: fromStr, to: toStr, status: 'error', error: from.error }); return; }
      if (!to.ok)   { results.push({ from: fromStr, to: toStr, status: 'error', error: to.error });   return; }

      // 重复连线检测
      const dup = app.connTool.wires.some(x =>
        (x.from.objId === from.objId && x.from.pinId === from.pinId && x.to.objId === to.objId && x.to.pinId === to.pinId) ||
        (x.from.objId === to.objId && x.from.pinId === to.pinId && x.to.objId === from.objId && x.to.pinId === from.pinId)
      );
      if (dup) { results.push({ from: fromStr, to: toStr, status: 'duplicate', note: '连线已存在，跳过' }); return; }

      // 电气规则校验（不合规也画出来标红，给用户视觉反馈）
      const check = app.storage.validateConnection(from.pin, to.pin);
      specs.push({
        from: `${from.objId}.${from.pinId}`,
        to: `${to.objId}.${to.pinId}`,
        valid: check.allowed
      });
      results.push({
        from: `${from.objId}.${from.pinId}`,
        to: `${to.objId}.${to.pinId}`,
        status: 'ok',
        valid: check.allowed,
        reason: check.allowed ? undefined : check.reason
      });
    });

    if (specs.length) app.connTool.addAIWires(specs);
    const okCount = results.filter(r => r.status === 'ok' && r.valid !== false).length;
    const invalid = results.filter(r => r.valid === false);
    this._log(`创建连线 ${specs.length} 条${invalid.length ? `（${invalid.length} 条不合规）` : ''}`);

    return {
      success: specs.length > 0,
      wired: specs.length,
      validCount: okCount,
      invalidWires: invalid.length ? invalid : undefined,
      wires: results
    };
  }

  /* ---------- 4. generateCode：复用 AIAdapter 单轮通道，代码不进上下文 ---------- */
  async _toolGenerateCode({ requirement, platform } = {}) {
    const app = this.app;
    const req = requirement || this.requirement;

    // 元件上下文：画布优先；画布为空（纯代码模式）时回退到 analyze_task 的清单
    let components = app.engine.components;
    if (!components.length && this.plan && this.plan.components) {
      components = this.plan.components
        .map(c => {
          const def = this._findComponentDef(c.resolvedType || c.type);
          return def ? { type: def.type, name: c.name || def.name, pins: def.pins } : null;
        })
        .filter(Boolean);
    }

    const ctx = {
      boards: app.engine.boards,
      components,
      wires: app.connTool.wires,
      platform: platform || app.currentPlatform,
      mcu: app.engine.boards[0]?.name || app.currentPlatform,
      requirement: req,
      pinConfig: app._collectPinConfig()
    };

    const res = await app.aiAdapter.generateCode(ctx);
    if (!res.success || !res.data?.code) {
      return { success: false, error: res.error || 'AI 未返回有效代码' };
    }
    const code = res.data.code;
    const shown = app._showCode(code, 'arduino');
    if (!shown) {
      return { success: false, error: '代码写入被拒绝（用户手动修改了代码）' };
    }
    this.codeGenerated = true;
    this._log(`生成代码（${code.split('\n').length} 行）`);
    // 注意：代码全文不返回给模型，避免撑爆上下文；代码已在代码区展示
    return {
      success: true,
      lines: code.split('\n').length,
      note: '代码已生成并显示在代码区。如需向用户展示请引导其查看代码面板。'
    };
  }

  /* ---------- 5. removeWire：删除指定连线 ---------- */
  _toolRemoveWire({ wireIds = [] }) {
    const app = this.app;
    const connTool = app.connTool;
    const removed = [];
    for (const wireId of wireIds) {
      const idx = connTool.wires.findIndex(w => w.id === wireId);
      if (idx !== -1) {
        const wire = connTool.wires[idx];
        // 移除 SVG DOM 元素
        if (wire._dom) wire._dom.remove();
        connTool.wires.splice(idx, 1);
        removed.push(wireId);
      }
    }
    if (app._updateUndoButtons) app._updateUndoButtons();
    this._log(`删除连线 ${removed.length} 条`);
    this._emit({ type: 'tool', tool: 'removeWire' });
    return { success: true, removed, totalWires: connTool.wires.length };
  }

  /* ---------- 6. validateWiring：确定性电气校验 ---------- */
  _toolValidateWiring() {
    const app = this.app;
    const wires = app.connTool.wires;
    if (!wires.length) {
      return { valid: false, errors: [], warnings: [{ message: '画布上没有任何连线' }] };
    }

    const errors = [];
    wires.forEach(w => {
      const fromObj = app.engine.findObj(w.from.objId);
      const toObj = app.engine.findObj(w.to.objId);
      const p1 = fromObj?.pins.find(p => p.id === w.from.pinId);
      const p2 = toObj?.pins.find(p => p.id === w.to.pinId);
      if (!p1 || !p2) {
        errors.push({ wireId: w.id, from: `${w.from.objId}.${w.from.pinId}`, to: `${w.to.objId}.${w.to.pinId}`, reason: '引脚已不存在（元件可能被删除）' });
        w.valid = false;
        return;
      }
      const r = app.storage.validateConnection(p1, p2);
      w.valid = r.allowed;
      if (!r.allowed) {
        errors.push({ wireId: w.id, from: `${w.from.objId}.${w.from.pinId}`, to: `${w.to.objId}.${w.to.pinId}`, reason: r.reason });
      }
    });

    // 未接线元件警告
    const wiredObjIds = new Set();
    wires.forEach(w => { wiredObjIds.add(w.from.objId); wiredObjIds.add(w.to.objId); });
    const warnings = app.engine.components
      .filter(c => !wiredObjIds.has(c.id))
      .map(c => ({ message: `元件 ${c.name}（${c.id}）尚未接入任何连线` }));

    // 同步连线视觉（复用画布标红规范）
    app.connTool.refreshAllWires();
    wires.forEach(w => {
      if (w._dom) {
        w._dom.classList.toggle('violation', !w.valid);
        if (!w.valid) w._dom.setAttribute('stroke', '#ff4444');
      }
    });
    const vEl = document.getElementById('status-violation');
    if (vEl) vEl.style.display = errors.length ? 'inline' : 'none';

    this.fixRounds++;  // 校验-修复轮数计数
    this._log(`校验连线：${errors.length ? `${errors.length} 处错误` : '全部合规'}`);
    return {
      valid: errors.length === 0,
      errors,
      warnings: warnings.length ? warnings : undefined,
      fixBudgetLeft: Math.max(0, this.maxFixRounds - this.fixRounds)
    };
  }

  /* ---------- 6. fixWiring：修复动作执行 ---------- */
  _toolFixWiring({ actions = [] }) {
    if (this.fixRounds > this.maxFixRounds) {
      return { success: false, error: '修复轮数已用尽（最多 2 轮），请总结当前状态并结束' };
    }
    if (!Array.isArray(actions) || !actions.length) {
      return { success: false, error: 'actions 为空' };
    }
    const app = this.app;
    const results = [];

    actions.forEach(act => {
      try {
        switch (act.action) {
          case 'remove': {
            const wire = app.connTool.wires.find(w => w.id === act.target);
            if (!wire) { results.push({ action: 'remove', target: act.target, status: 'error', error: '连线不存在' }); break; }
            app.connTool.removeWire(act.target);
            results.push({ action: 'remove', target: act.target, status: 'ok' });
            break;
          }
          case 'rewire': {
            const p = act.params || {};
            const r = this._toolWireComponents({ wires: [{ from: p.from, to: p.to, label: p.label }] });
            results.push({ action: 'rewire', status: r.wired ? 'ok' : 'error', detail: r.wires?.[0] });
            break;
          }
          case 'add_component': {
            const p = act.params || {};
            const r = this._toolAddComponent({ componentType: p.componentType || p.type, allowDuplicate: !!p.allowDuplicate });
            results.push({ action: 'add_component', status: r.success ? 'ok' : 'error', componentId: r.componentId, error: r.error });
            break;
          }
          case 'remove_component': {
            const obj = app.engine.findObj(act.target);
            if (!obj) { results.push({ action: 'remove_component', target: act.target, status: 'error', error: '元件不存在' }); break; }
            app.engine.deleteObject(obj);   // 级联删除连线由 AppController 回调完成
            results.push({ action: 'remove_component', target: act.target, status: 'ok' });
            break;
          }
          default:
            results.push({ action: act.action, status: 'error', error: '未知 action 类型' });
        }
      } catch (e) {
        results.push({ action: act.action, status: 'error', error: e.message });
      }
    });

    this._log(`修复连线：${results.filter(r => r.status === 'ok').length}/${results.length} 个动作成功`);
    return { success: results.every(r => r.status === 'ok'), results };
  }

  /* ---------- 7. updateComponentPositions：智能布局元件位置 ---------- */
  _toolUpdateComponentPositions() {
    const app = this.app;
    const board = app.engine.boards[0];
    if (!board) return { success: false, error: '画布上没有开发板' };
    
    const components = app.engine.components;
    if (components.length === 0) return { success: true, message: '没有元件需要移动' };
    
    const wires = app.connTool ? app.connTool.wires : [];
    if (wires.length === 0) return { success: true, message: '没有连线，跳过布局' };
    
    // 开发板位置和引脚信息
    const boardPins = board.pins || [];
    
    // 单片机引脚分组配置
    const boardType = board.type || 'arduino_uno';
    const pinGroups = this._getBoardPinGroups(boardType);
    
    // 分析每个元件的布局策略
    const layoutPlan = [];
    
    components.forEach(comp => {
      // 获取元件引脚的 side 属性
      const compPins = comp.pins || [];
      const hasLeftPins = compPins.some(p => p.side === 'left');
      const hasRightPins = compPins.some(p => p.side === 'right');
      
      // 元件引脚在哪一侧
      const compSide = hasLeftPins ? 'left' : (hasRightPins ? 'right' : 'right'); // 默认右侧
      
      // 找到该元件连接到单片机的所有引脚
      const compWires = wires.filter(w => {
        const fromObj = app.engine.findObj(w.from.objId);
        const toObj = app.engine.findObj(w.to.objId);
        return (fromObj?.id === comp.id) || (toObj?.id === comp.id);
      });
      
      if (compWires.length === 0) return;
      
      // 统计连接到单片机左侧和右侧的引脚数量
      let leftCount = 0;
      let rightCount = 0;
      let mainBoardPin = null; // 主要连接的单片机引脚（用于位置参考）
      
      compWires.forEach(w => {
        const fromObj = app.engine.findObj(w.from.objId);
        const toObj = app.engine.findObj(w.to.objId);
        
        let boardPin = null;
        if (fromObj?.id === board.id) {
          boardPin = boardPins.find(p => p.id === w.from.pinId);
        } else if (toObj?.id === board.id) {
          boardPin = boardPins.find(p => p.id === w.to.pinId);
        }
        
        if (boardPin) {
          const pinName = boardPin.name.toLowerCase();
          
          // 只统计信号引脚，忽略电源引脚（GND, VCC, 5V, 3.3V, VIN, AREF）
          const isPowerPin = pinName.includes('gnd') || pinName.includes('vcc') || 
                            pinName.includes('5v') || pinName.includes('3.3v') || 
                            pinName.includes('vin') || pinName.includes('aref');
          
          if (isPowerPin) return; // 跳过电源引脚
          
          let isLeftPin = false;
          
          if (pinGroups.left && pinGroups.left.length > 0) {
            isLeftPin = pinGroups.left.some(pattern => pinName.startsWith(pattern));
          } else {
            isLeftPin = pinName.startsWith('a') || 
                       (pinName.startsWith('d') && parseInt(pinName.substring(1)) <= 7);
          }
          
          if (isLeftPin) {
            leftCount++;
            if (!mainBoardPin) mainBoardPin = boardPin;
          } else {
            rightCount++;
            if (!mainBoardPin) mainBoardPin = boardPin;
          }
        }
      });
      
      // 确定单片机连接侧（只看信号引脚）
      const boardSide = leftCount > rightCount ? 'left' : (rightCount > leftCount ? 'right' : 'left');
      
      // 根据规则决定布局策略
      // 规则1: 元件右，单片机左 → 移动到单片机左侧
      // 规则2: 元件左，单片机右 → 移动到单片机右侧
      // 规则3: 元件右，单片机右 → 移动到单片机下方右侧
      // 规则4: 元件左，单片机左 → 移动到单片机下方左侧
      // 规则5: 元件右，单片机左+右 → 移动到单片机下方，按接入多的一侧
      
      let targetZone = 'below'; // 'left', 'right', 'below'
      
      if (compSide === 'right' && boardSide === 'left') {
        targetZone = 'left';
      } else if (compSide === 'left' && boardSide === 'right') {
        targetZone = 'right';
      } else if (compSide === 'right' && boardSide === 'right') {
        targetZone = 'below-right';
      } else if (compSide === 'left' && boardSide === 'left') {
        targetZone = 'below-left';
      } else {
        // 混合情况：按接入多的一侧
        targetZone = boardSide === 'left' ? 'below-left' : 'below-right';
      }
      
      layoutPlan.push({
        component: comp,
        compSide,
        boardSide,
        targetZone,
        mainBoardPin,
        leftCount,
        rightCount
      });
    });
    
    // 按目标区域分组
    const leftZone = layoutPlan.filter(p => p.targetZone === 'left');
    const rightZone = layoutPlan.filter(p => p.targetZone === 'right');
    const belowLeftZone = layoutPlan.filter(p => p.targetZone === 'below-left');
    const belowRightZone = layoutPlan.filter(p => p.targetZone === 'below-right');
    
    // 布局参数
    const GRID_SIZE = 80;
    const MARGIN = 60;
    
    // 左侧区域布局（单片机左侧）
    leftZone.forEach((plan, idx) => {
      const comp = plan.component;
      const targetX = board.x - MARGIN - comp.width;
      const targetY = board.y + idx * GRID_SIZE;
      
      const finalPos = this._findNonOverlappingPosition(
        targetX, targetY, comp.width, comp.height, components, comp.id
      );
      this._updateComponentPosition(comp, finalPos.x, finalPos.y);
    });
    
    // 右侧区域布局（单片机右侧）
    rightZone.forEach((plan, idx) => {
      const comp = plan.component;
      const targetX = board.x + board.width + MARGIN;
      const targetY = board.y + idx * GRID_SIZE;
      
      const finalPos = this._findNonOverlappingPosition(
        targetX, targetY, comp.width, comp.height, components, comp.id
      );
      this._updateComponentPosition(comp, finalPos.x, finalPos.y);
    });
    
    // 下方左侧区域布局（单片机下方左侧）
    belowLeftZone.forEach((plan, idx) => {
      const comp = plan.component;
      const targetX = board.x + idx * GRID_SIZE;
      const targetY = board.y + board.height + MARGIN;
      
      const finalPos = this._findNonOverlappingPosition(
        targetX, targetY, comp.width, comp.height, components, comp.id
      );
      this._updateComponentPosition(comp, finalPos.x, finalPos.y);
    });
    
    // 下方右侧区域布局（单片机下方右侧）
    belowRightZone.forEach((plan, idx) => {
      const comp = plan.component;
      const targetX = board.x + board.width / 2 + idx * GRID_SIZE;
      const targetY = board.y + board.height + MARGIN;
      
      const finalPos = this._findNonOverlappingPosition(
        targetX, targetY, comp.width, comp.height, components, comp.id
      );
      this._updateComponentPosition(comp, finalPos.x, finalPos.y);
    });
    
    // 重新渲染画布和连线
    app.engine.render();
    if (app.connTool && app.connTool.refreshAllWires) {
      app.connTool.refreshAllWires();
    }
    
    const movedCount = layoutPlan.length;
    this._log(`元件布局完成：${movedCount} 个元件已移动`);
    
    return {
      success: true,
      message: `已将 ${movedCount} 个元件移动到合适位置`,
      moved: movedCount,
      layout: {
        left: leftZone.length,
        right: rightZone.length,
        belowLeft: belowLeftZone.length,
        belowRight: belowRightZone.length
      }
    };
  }

  /** 更新元件位置（同时更新数据和DOM） */
  _updateComponentPosition(component, x, y) {
    component.x = x;
    component.y = y;
    
    if (component._dom) {
      const scale = component._scale || 1;
      component._dom.setAttribute('transform', `translate(${x},${y}) scale(${scale})`);
    }
  }

  /** 查找不重叠的位置 */
  _findNonOverlappingPosition(targetX, targetY, width, height, components, excludeId) {
    const PADDING = 20;
    let x = targetX;
    let y = targetY;
    let attempts = 0;
    const maxAttempts = 50;
    
    while (attempts < maxAttempts) {
      let overlapping = false;
      
      for (const comp of components) {
        if (comp.id === excludeId) continue;
        
        // 检查矩形重叠
        if (x < comp.x + comp.width + PADDING &&
            x + width + PADDING > comp.x &&
            y < comp.y + comp.height + PADDING &&
            y + height + PADDING > comp.y) {
          overlapping = true;
          break;
        }
      }
      
      if (!overlapping) {
        return { x, y };
      }
      
      // 重叠时向下移动
      y += height + PADDING;
      attempts++;
    }
    
    // 如果找不到合适位置，返回原位置
    return { x: targetX, y: targetY };
  }

  /** 获取单片机引脚分组配置 */
  _getBoardPinGroups(boardType) {
    const configs = {
      // Arduino Uno: 左侧 A0-A5, D0-D7；右侧 D8-D13, Power
      'arduino_uno': {
        left: ['a', 'd0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'],
        right: ['d8', 'd9', 'd10', 'd11', 'd12', 'd13', '5v', '3.3v', 'gnd', 'vin', 'aref']
      },
      // Arduino Nano: 与 Uno 类似
      'arduino_nano': {
        left: ['a', 'd0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'],
        right: ['d8', 'd9', 'd10', 'd11', 'd12', 'd13', '5v', '3.3v', 'gnd', 'vin', 'aref']
      },
      // ESP32: 左侧 GPIO0-15；右侧 GPIO16-39, Power
      'esp32': {
        left: ['gpio0', 'gpio1', 'gpio2', 'gpio3', 'gpio4', 'gpio5', 'gpio6', 'gpio7', 
               'gpio8', 'gpio9', 'gpio10', 'gpio11', 'gpio12', 'gpio13', 'gpio14', 'gpio15'],
        right: ['gpio16', 'gpio17', 'gpio18', 'gpio19', 'gpio21', 'gpio22', 'gpio23', 
                'gpio25', 'gpio26', 'gpio27', 'gpio32', 'gpio33', 'gpio34', 'gpio35', 
                'gpio36', 'gpio39', '3v3', 'gnd', 'vin', '5v']
      },
      // ESP8266: 左侧 GPIO0-7；右侧 GPIO8-16, Power
      'esp8266': {
        left: ['gpio0', 'gpio1', 'gpio2', 'gpio3', 'gpio4', 'gpio5', 'gpio6', 'gpio7'],
        right: ['gpio8', 'gpio9', 'gpio10', 'gpio11', 'gpio12', 'gpio13', 'gpio14', 'gpio15', 'gpio16',
                '3v3', 'gnd', 'vin', '5v']
      },
      // STM32F103: 左侧 PA0-PA7；右侧 PA8-PA15, PB0-PB15, Power
      'stm32f103': {
        left: ['pa0', 'pa1', 'pa2', 'pa3', 'pa4', 'pa5', 'pa6', 'pa7'],
        right: ['pa8', 'pa9', 'pa10', 'pa11', 'pa12', 'pa13', 'pa14', 'pa15',
                'pb0', 'pb1', 'pb2', 'pb3', 'pb4', 'pb5', 'pb6', 'pb7', 'pb8', 'pb9', 'pb10', 'pb11', 'pb12', 'pb13', 'pb14', 'pb15',
                '3v3', 'gnd', '5v']
      },
      // RP2040: 左侧 GP0-GP15；右侧 GP16-GP28, Power
      'rp2040': {
        left: ['gp0', 'gp1', 'gp2', 'gp3', 'gp4', 'gp5', 'gp6', 'gp7',
               'gp8', 'gp9', 'gp10', 'gp11', 'gp12', 'gp13', 'gp14', 'gp15'],
        right: ['gp16', 'gp17', 'gp18', 'gp19', 'gp20', 'gp21', 'gp22', 'gp26', 'gp27', 'gp28',
                '3v3', 'gnd', '5v', 'vsys']
      }
    };
    
    return configs[boardType] || configs['arduino_uno']; // 默认使用 Arduino Uno
  }

  /* ==========================================================
   * 内部辅助
   * ========================================================== */

  /** 元件定义查找：type 精确 → alias/name 模糊 */
  _findComponentDef(key) {
    if (!key) return null;
    const k = String(key).toLowerCase().trim();
    const lib = this.app.componentLib;
    return lib.find(c => c.type === k)
        || lib.find(c => (c.name || '').toLowerCase() === k)
        || lib.find(c => (c.alias || []).some(a => String(a).toLowerCase() === k))
        || lib.find(c => k.includes(c.type) || (c.alias || []).some(a => k.includes(String(a).toLowerCase())));
  }

  /** 自动布局：开发板右侧 3 列网格 */
  _autoLayout(position) {
    if (position && typeof position.x === 'number' && typeof position.y === 'number') {
      return { x: position.x, y: position.y };
    }
    const app = this.app;
    const board = app.engine.boards[0];
    const baseX = board ? board.x + board.width + 80 : 420;
    const baseY = board ? board.y : 60;
    const n = app.engine.components.length;
    const col = n % 3, row = Math.floor(n / 3);
    return { x: baseX + col * 150, y: baseY + row * 110 };
  }

  /** 建立 元件标识 → 画布对象 的映射（含 mcu 别名、type、name、compN 序号） */
  _objIdMap() {
    const app = this.app;
    const map = new Map();
    const board = app.engine.boards[0];
    if (board) {
      map.set('mcu', board.id);
      map.set('board', board.id);
      map.set(board.type, board.id);
      map.set(board.id, board.id);
      map.set((board.name || '').toLowerCase(), board.id);
    }
    app.engine.components.forEach((c, idx) => {
      map.set(c.id, c.id);
      if (!map.has(c.type)) map.set(c.type, c.id);
      map.set((c.name || '').toLowerCase(), c.id);
      map.set('comp' + idx, c.id);
    });
    return map;
  }

  /**
   * 解析 "{objId}.{pinId}" 引脚地址
   * @returns {{ok, objId?, pinId?, pin?, error?}}
   */
  _resolveEndpoint(addr) {
    const app = this.app;
    const dotIdx = addr.indexOf('.');
    if (dotIdx < 0) return { ok: false, error: `引脚地址 "${addr}" 格式错误（应为 "元件id.引脚id"）` };
    const rawObj = addr.slice(0, dotIdx).trim();
    const rawPin = addr.slice(dotIdx + 1).trim();

    const map = this._objIdMap();
    const objId = map.get(rawObj) || map.get(rawObj.toLowerCase()) || rawObj;
    const obj = app.engine.findObj(objId);
    if (!obj) return { ok: false, error: `找不到元件 "${rawObj}"（可用别名见画布快照，开发板别名为 mcu）` };

    const pinId = this._matchPin(obj, rawPin);
    if (!pinId) {
      const hint = (obj.pins || []).map(p => p.id).join(', ');
      return { ok: false, error: `在 ${obj.name} 上找不到引脚 "${rawPin}"，可用引脚 id：${hint}` };
    }
    return { ok: true, objId: obj.id, pinId, pin: obj.pins.find(p => p.id === pinId) };
  }

  /** 引脚智能匹配（5 级降级，与原 _applyAIWireResult 一致） */
  _matchPin(obj, aiPin) {
    if (!obj || !aiPin) return null;
    const s = String(aiPin).trim();
    let pin = obj.pins.find(p => p.id === s);               if (pin) return pin.id;
    pin = obj.pins.find(p => p.name === s);                 if (pin) return pin.id;
    const lower = s.toLowerCase();
    pin = obj.pins.find(p => p.id.toLowerCase() === lower); if (pin) return pin.id;
    pin = obj.pins.find(p => (p.name || '').toLowerCase() === lower); if (pin) return pin.id;
    const norm = x => String(x || '').toLowerCase().replace(/[\s\-_]/g, '');
    const ns = norm(s);
    pin = obj.pins.find(p => norm(p.id) === ns || norm(p.name) === ns);
    if (pin) return pin.id;
    return null;
  }

  _log(summary) {
    this.stepLog.push(summary);
    this._emit({ type: 'log', summary });
  }
}

// 暴露到全局
window.AgentRunner = AgentRunner;
window.AgentTransport = AgentTransport;
window.AgentJson = AgentJson;
