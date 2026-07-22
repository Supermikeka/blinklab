# 外部 AI 适配层对接说明文档

> 本文档面向**后续开发成员**，说明如何完成外部大模型 AI 联网逻辑的对接实现。
> 当前版本仅预留标准接口，未实现真实联网调用。

---

## 一、架构概览

```
┌──────────────────────────────────────────────────────┐
│  业务层（原有，不修改）                                 │
│  ├─ AiRecommender    AI 推演引擎                      │
│  ├─ ErrorChecker     逆向纠错                         │
│  ├─ NlParser         自然语言解析                     │
│  └─ GradingEngine    作业批改                         │
├──────────────────────────────────────────────────────┤
│  AIDispatcher 调度层（新增）                           │
│  根据 mode 路由：                                      │
│    mode='local'    → 调用 local.* （原有逻辑）        │
│    mode='external' → 调用 adapter.* （外部AI）        │
├──────────────────────────────────────────────────────┤
│  ExternalAIAdapter 外部适配层（新增，需补全 TODO）      │
│  ├─ recommendComponents(ctx)                          │
│  ├─ autoWire({scenario, ctx})                         │
│  ├─ errorCheck({code, wires, components})             │
│  ├─ parseNL({text, ctx})                              │
│  └─ gradeHomework({student, reference, question})     │
├──────────────────────────────────────────────────────┤
│  AIConfig 配置层（新增，已完成）                        │
│  LocalStorage: hw_ai_mode / hw_ai_config              │
└──────────────────────────────────────────────────────┘
```

---

## 二、文件清单

| 文件 | 角色 | 状态 |
|------|------|------|
| `js/ai-bridge.js` | 配置 + 适配器 + 调度器 + 配置面板（四合一） | ✅ 完成，仅 `_request` 待补全 |
| `js/ai-recommender.js` | 本地规则 AI（推演） | ✅ 原有，未修改 |
| `js/error-checker.js` | 本地规则 AI（纠错） | ✅ 原有，未修改 |
| `js/nl-parser.js` | 本地规则 AI（NL） | ✅ 原有，未修改 |
| `js/grading-engine.js` | 本地规则 AI（批改） | ✅ 原有，未修改 |
| `学生端.html` | 调用入口（带切换） | ✅ 已改造 |
| `教师端.html` | 调用入口 + 配置面板入口 | ✅ 已改造 |

---

## 三、TODO 实现位置

**唯一需要补全的位置**：`js/ai-bridge.js` 中的 `ExternalAIAdapter._request(request)` 方法。

```javascript
async _request(request) {
  // ====================================================
  // TODO[后续开发]：
  //   1. 根据 this.config.provider 构造对应大模型请求体
  //      - doubao: 豆包 API 格式
  //      - gpt:    OpenAI Chat Completions 格式
  //      - ollama: 本地 Ollama /api/chat 格式
  //   2. 使用 fetch 调用 this.config.endpoint
  //      headers: { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json' }
  //      body: JSON.stringify({ model, messages, temperature, max_tokens })
  //   3. 设置超时：AbortController + this.config.timeoutMs
  //   4. 解析返回并转换为标准响应结构
  //   5. 异常捕获后返回 { success: false, error: ... }
  // ====================================================

  console.warn('[ExternalAIAdapter] 联网逻辑未实现', request);
  return {
    success: false,
    data: null,
    error: '外部 AI 联网逻辑未实现（预留接口）',
    latencyMs: 0
  };
}
```

---

## 四、标准化请求/响应结构

### 4.1 统一请求体

```typescript
interface AIRequest {
  scenario: 'recommend' | 'wire' | 'error' | 'nl' | 'grade';
  context: {
    boards?:      Board[];      // 画布上的开发板
    components?:  Component[];  // 画布上的元件
    wires?:       Wire[];       // 当前连线
    question?:    Question;     // 题目约束（仅 grade 场景）
  };
  payload: {
    // 场景特定入参，见下文
  };
}
```

### 4.2 统一响应体

```typescript
interface AIResponse<T = any> {
  success:    boolean;     // 是否成功
  data:       T | null;    // 场景特定出参
  error:      string | null;
  latencyMs:  number;
}
```

### 4.3 各场景的 payload / data

#### 场景 1：元件推荐（recommend）

```typescript
// payload
{}

// data
{
  suggestions: Array<{
    type:   string;   // 元件类型，如 'led'、'button'
    name:   string;   // 显示名称
    reason: string;   // 推荐理由
  }>
}
```

#### 场景 2：自动布线（wire）

```typescript
// payload
{
  scenario: { id: string, name: string }
}

// data
{
  wires: Array<{
    from: string;  // 格式："{boardId}.{pinId}" 或 "{componentId}.{pinId}"
    to:   string;
    type: 'normal' | 'ai';
  }>;
  code:        string;   // 生成的代码
  explanation: string;   // 解释说明
}
```

#### 场景 3：逆向纠错（error）

```typescript
// payload
{
  code: string;   // 学生代码
}

// data
{
  errors: Array<{
    type:     'syntax' | 'wiring' | 'logic' | 'pin' | 'voltage';
    message:  string;
    fix:      string;   // 修复建议
    severity: 'error' | 'warning' | 'info';
  }>;
}
```

#### 场景 4：自然语言解析（nl）

```typescript
// payload
{
  text: string;   // 用户输入
}

// data
{
  action:     'generate' | 'grade' | 'export' | 'import' | 'clear' | 'validate' | 'calibrate' | 'question';
  scenario:   string | null;
  components: Array<{ type: string; name: string }>;
  platform:   string | null;
  code:       string | null;
  message:    string;   // 给用户的反馈
}
```

#### 场景 5：作业批改（grade）

```typescript
// payload
{
  student:   { wires: Wire[]; code: string };
  reference: { wires: Wire[]; code: string };
}

// data
{
  score: number;   // 0-100
  items: Array<{
    category: 'wiring' | 'code' | 'pin' | 'style';
    score:    number;
    maxScore: number;
    comment:  string;
  }>;
}
```

---

## 五、对接示例：豆包大模型

```javascript
async _request(request) {
  const cfg = this.config.getConfig();
  const startTime = Date.now();

  // 构造 system prompt（根据 scenario 切换）
  const systemPrompt = this._buildSystemPrompt(request.scenario);
  const userPrompt   = this._buildUserPrompt(request);

  try {
    const controller = new AbortController();
    const timeoutId  = setTimeout(() => controller.abort(), cfg.timeoutMs);

    const res = await fetch(cfg.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + cfg.apiKey
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user',   content: userPrompt }
        ],
        temperature: cfg.temperature,
        max_tokens:  cfg.maxTokens
      }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      return {
        success: false, data: null,
        error: `HTTP ${res.status}: ${await res.text()}`,
        latencyMs: Date.now() - startTime
      };
    }

    const json = await res.json();
    // 假设豆包返回 OpenAI 兼容格式
    const content = json.choices?.[0]?.message?.content || '';
    const data    = this._parseAIContent(content, request.scenario);

    return {
      success: true, data,
      error: null,
      latencyMs: Date.now() - startTime
    };
  } catch (e) {
    return {
      success: false, data: null,
      error: e.message,
      latencyMs: Date.now() - startTime
    };
  }
}

_buildSystemPrompt(scenario) {
  const prompts = {
    recommend: '你是硬件电路设计专家，根据当前画布元件推荐下一步要添加的元件，返回 JSON：{"suggestions":[{"type":"","name":"","reason":""}]}',
    wire:      '你是硬件接线专家，根据场景和当前元件生成连线和代码，返回 JSON：{"wires":[{"from":"","to":"","type":"normal"}],"code":"","explanation":""}',
    error:     '你是代码审查专家，检查 Arduino/C 代码和接线错误，返回 JSON：{"errors":[{"type":"","message":"","fix":"","severity":"error"}]}',
    nl:        '你是硬件工程指令解析器，解析用户自然语言，返回 JSON：{"action":"generate","scenario":"","components":[],"platform":"","code":"","message":""}',
    grade:     '你是严格的硬件作业评分专家，对比学生答案和参考答案，返回 JSON：{"score":0,"items":[{"category":"","score":0,"maxScore":0,"comment":""}]}'
  };
  return prompts[scenario] || '你是硬件工程助手';
}

_buildUserPrompt(request) {
  return JSON.stringify(request, null, 2);
}

_parseAIContent(content, scenario) {
  // 提取 JSON（兼容 ```json 代码块）
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('AI 返回非 JSON 格式');
  return JSON.parse(match[0]);
}
```

---

## 六、本地 Ollama 对接示例

Ollama 默认运行在 `http://localhost:11434`，使用 `/api/chat` 端点：

```javascript
const res = await fetch('http://localhost:11434/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  // 注意：Ollama 不需要 apiKey
  body: JSON.stringify({
    model: cfg.model,  // 如 'qwen2.5:7b'
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user',   content: userPrompt }
    ],
    stream: false,       // 重要：关闭流式返回
    options: {
      temperature: cfg.temperature,
      num_predict: cfg.maxTokens
    }
  })
});
const json = await res.json();
const content = json.message?.content || '';
```

---

## 七、配置存储说明

| LocalStorage Key | 用途 | 值示例 |
|------------------|------|--------|
| `hw_ai_mode` | 当前模式 | `local` 或 `external` |
| `hw_ai_config` | 服务配置（JSON） | 见下方 |

```json
{
  "provider":    "doubao",
  "endpoint":    "https://ark.cn-beijing.volces.com/api/v3/chat/completions",
  "apiKey":      "ark-xxxxxx",
  "model":       "doubao-pro-32k",
  "temperature": 0.3,
  "maxTokens":   2000,
  "timeoutMs":   15000
}
```

---

## 八、测试验证流程

1. **本地模式验证（默认）**
   - 不配置外部 AI，所有功能走原有逻辑
   - 验证：AI 推演、纠错、NL、批改功能全部正常

2. **切换模式验证**
   - 教师端点击「⚙ AI配置」
   - 填入配置（endpoint 必填，否则无法切换到 external）
   - 切换到「外部大模型 AI」
   - 顶栏标签变为「🤖 云端AI」
   - 学生端顶栏标签也同步显示

3. **外部调用验证**
   - 在 `_request` 实现真实联网后
   - 学生端点击「🤖 AI推演」
   - 控制台应看到 `[外部AI] autoWire 响应` 日志
   - 返回数据按场景 2 结构解析后应用到画布

4. **离线回退验证**
   - 切换到 external 后断网
   - 调用应返回 `{ success: false, error: '...' }`
   - 业务层应保持画布状态不变，不崩溃

---

## 九、注意事项

1. **不要修改原有 AI 模块**（`ai-recommender.js` / `error-checker.js` / `nl-parser.js` / `grading-engine.js`），所有扩展在 `ai-bridge.js` 中完成。

2. **响应必须是标准结构**：所有外部 AI 调用必须返回 `{ success, data, error, latencyMs }`，业务层依赖此结构。

3. **JSON 解析要健壮**：大模型返回可能包含 markdown 代码块、注释等，需用正则提取 `{...}` 部分再 `JSON.parse`。

4. **超时控制**：必须使用 `AbortController`，避免请求挂起导致 UI 卡死。

5. **错误降级**：外部调用失败时，业务层应允许用户手动切换回本地模式继续工作。

6. **密钥安全**：apiKey 存储在 LocalStorage 中，仅适合教学/演示场景。生产环境应通过后端代理。
