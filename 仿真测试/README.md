# 硬件可视化仿真平台

> 基于原生 HTML/CSS/JS 开发的离线单页面 Arduino 硬件仿真与可视化教学平台

---

## 一、项目概述

本项目是一款**完全离线运行**的硬件可视化仿真平台，集成了 Arduino 代码编译、AVR 微控制器仿真、硬件元件可视化、交互式控制等功能。用户可以在浏览器中直接编写 Arduino 代码，拖拽硬件元件，连线并运行仿真，实时观察 LED 闪烁、按钮交互等效果。

**核心特点：**
- 零依赖、零服务器，双击 HTML 文件即可使用
- 内置 Arduino C++ 编译器，支持变量、循环、条件判断
- AVR8 微控制器仿真引擎，模拟寄存器、端口、引脚状态
- 可视化硬件画布，支持元件拖拽、连线、缩放
- 交互式元件控制（按钮切换、电位器滑块）
- 串口监视器输出
- 支持 while/if/for 控制结构和 delay() 中断

---

## 二、功能说明

### 2.1 Arduino 代码编译与仿真

| 功能 | 说明 |
|------|------|
| 代码编辑器 | 内置代码编辑区，支持语法高亮 |
| 编译器 | 将 Arduino C++ 解析为可执行指令序列 |
| 仿真引擎 | 模拟 ATmega328P 微控制器执行 |
| 指令展平 | 将 while/if 嵌套结构转为线性指令 |
| 延迟调度 | 正确处理 delay() 中断和恢复 |

### 2.2 支持的 Arduino API

| API | 功能 |
|-----|------|
| `pinMode(pin, mode)` | 设置引脚模式（OUTPUT/INPUT/INPUT_PULLUP） |
| `digitalWrite(pin, value)` | 数字写入（HIGH/LOW） |
| `digitalRead(pin)` | 数字读取 |
| `analogRead(pin)` | 模拟读取（返回 0-1023） |
| `analogWrite(pin, value)` | PWM 输出（0-255） |
| `delay(ms)` | 延时（毫秒） |
| `Serial.begin(baud)` | 初始化串口 |
| `Serial.print()` / `Serial.println()` | 串口输出 |

### 2.3 支持的控制结构

- `if / else if / else` 条件判断
- `while` 循环
- `for` 循环（通过 while 实现）
- 变量声明、赋值、自增/自减
- 复合赋值（+=、-=、*=、/=、%=）
- 比较运算（==、!=、>、<、>=、<=）
- 逻辑运算（&&、||、!）

### 2.4 硬件可视化画布

- SVG 矢量元件渲染
- 无限画布（滚轮缩放、中键平移）
- 元件拖拽放置
- 引脚连线（点击引脚拖拽到目标引脚）
- 连线类型识别（电源/接地/数字/模拟/I2C）

### 2.5 交互式元件控制

- **右键菜单**：右键点击元件打开上下文菜单
- **元件详情**：查看引脚连接、类型、状态
- **按钮切换**：在详情弹窗中切换按钮按下/释放状态
- **滑块控制**：电位器等数值输入元件的滑块调节
- **状态显示**：LED/蜂鸣器/继电器的实时状态

### 2.6 支持的硬件元件

| 类别 | 元件 |
|------|------|
| 输出 | LED、蜂鸣器、继电器、舵机 |
| 输入 | 按钮、开关、电位器、光敏电阻、温度传感器 |
| 被动 | 电阻、电容 |
| 显示 | LCD1602、OLED |
| 通信 | I2C 设备 |

### 2.7 串口监视器

- 实时显示 Serial.print() 输出
- 支持多条输出记录
- 自动滚动到最新消息

---

## 三、项目结构

```
仿真测试/
├── integrated-source.html      # 主程序（一体化单文件，约 308KB）
│   ├── CSS 样式                # 内嵌样式表
│   ├── HTML 结构               # 页面布局
│   └── JavaScript              # 所有功能代码
│       ├── AIConfig            # AI 配置管理
│       ├── AIAdapter           # AI 适配器（预留接口）
│       ├── AppController       # 应用主控制器
│       ├── CanvasEngine        # 画布引擎
│       ├── ConnectionTool      # 连线工具
│       ├── HardwareLibrary     # 元件库
│       ├── AVR86Simulator      # AVR8 仿真器
│       ├── Compiler            # Arduino 编译器
│       ├── ExpressionEvaluator # 表达式求值器
│       ├── SimulationController# 仿真控制器
│       └── SerialMonitor       # 串口监视器
│
├── css/
│   └── common.css              # 共享样式（开发版）
│
├── js/                         # 独立 JS 模块（开发版）
│   ├── canvas-engine.js        # 画布引擎
│   ├── connection-tool.js      # 连线工具
│   ├── hardware-library.js     # 元件库
│   ├── hardware-storage.js     # 本地存储
│   ├── hardware-validator.js   # 电气规则校验
│   ├── ai-recommender.js       # AI 推演
│   ├── ai-bridge.js            # AI 适配层
│   ├── error-checker.js        # 逆向纠错
│   ├── grading-engine.js       # 批改引擎
│   ├── question-bank.js        # 题库管理
│   ├── calibration-page.js     # 校准页面
│   ├── component-tooltip.js    # 元件提示
│   ├── constraint-judge.js     # 约束判定
│   ├── demo-data.js            # 演示数据
│   ├── global-utils.js         # 全局工具
│   ├── nl-parser.js            # 自然语言解析
│   ├── permission-tool.js      # 权限工具
│   ├── resource-allocator.js   # 资源分配
│   ├── training-io.js          # 实训导入导出
│   └── wokwi-exporter.js       # Wokwi 导出
│
├── dist/                       # 打包后的独立文件
│   ├── student.html            # 学生端
│   └── teacher.html            # 教师端
│
├── build-standalone.ps1        # 打包脚本
├── wokwi-components.json       # Wokwi 元件定义
├── 项目说明文档.md              # 原项目说明
└── 外部AI对接说明.md            # AI 接口文档
```

---

## 四、使用方法

### 4.1 快速开始

1. 双击打开 `integrated-source.html`
2. 在代码编辑区编写 Arduino 代码（或使用示例代码）
3. 从左侧元件库拖拽元件到画布
4. 连接元件引脚到 Arduino 开发板引脚
5. 点击「运行仿真」按钮
6. 观察 LED 闪烁、串口输出等效果

### 4.2 示例代码：LED 闪烁

```cpp
#define LED_PIN 13

void setup() {
    pinMode(LED_PIN, OUTPUT);
}

void loop() {
    digitalWrite(LED_PIN, HIGH);
    delay(500);
    digitalWrite(LED_PIN, LOW);
    delay(500);
}
```

### 4.3 示例代码：按钮控制 LED

```cpp
#define BUTTON_PIN 2
#define LED_PIN 13

void setup() {
    pinMode(BUTTON_PIN, INPUT_PULLUP);
    pinMode(LED_PIN, OUTPUT);
}

void loop() {
    int state = digitalRead(BUTTON_PIN);
    
    if (state == LOW) {
        digitalWrite(LED_PIN, HIGH);  // 按下 → 亮
    } else {
        digitalWrite(LED_PIN, LOW);   // 松开 → 灭
    }
    
    delay(50);
}
```

### 4.4 示例代码：while 循环

```cpp
#define LED_PIN 2
int count = 0;

void setup() {
    pinMode(LED_PIN, OUTPUT);
}

void loop() {
    while (count < 2) {
        digitalWrite(LED_PIN, HIGH);
        delay(500);
        digitalWrite(LED_PIN, LOW);
        delay(500);
        count++;
    }
    delay(5000);  // 等待5秒后重新开始
}
```

### 4.5 元件交互操作

| 操作 | 方法 |
|------|------|
| 添加元件 | 从左侧元件库拖拽到画布 |
| 连接引脚 | 点击一个引脚，拖拽到目标引脚 |
| 删除连线 | 右键连线 → 删除 |
| 查看详情 | 右键元件 → 元件详情 |
| 控制按钮 | 右键按钮 → 元件详情 → 切换开关 |
| 调节电位器 | 右键电位器 → 元件详情 → 拖动滑块 |

---

## 五、安装与部署

### 5.1 零安装使用（推荐）

1. 获取项目文件夹
2. 双击打开 `integrated-source.html`
3. 开始使用

**无需安装任何依赖、无需联网、无需服务器。**

### 5.2 浏览器要求

| 浏览器 | 最低版本 | 推荐 |
|--------|----------|------|
| Chrome | 90+ | 推荐 |
| Edge | 90+ | 推荐 |
| Firefox | 88+ | 支持 |
| Safari | 14+ | 支持 |
| IE | - | 不支持 |

### 5.3 开发版运行

如需使用开发版（独立 JS/CSS 文件）：

1. 保留 `css/` 和 `js/` 目录结构
2. 使用 VS Code Live Server 或其他本地服务器
3. 打开 `dist/student.html` 或 `dist/teacher.html`

### 5.4 重新打包

如修改了源代码，重新生成独立 HTML：

```powershell
powershell -ExecutionPolicy Bypass -File build-standalone.ps1
```

---

## 六、技术架构

### 6.1 核心模块

```
┌─────────────────────────────────────────────────┐
│                 浏览器渲染层                       │
│         HTML + CSS + Canvas/SVG                   │
├─────────────────────────────────────────────────┤
│                 应用控制层                         │
│         AppController (主控制器)                   │
├─────────────────────────────────────────────────┤
│    画布引擎        │      仿真引擎                │
│  CanvasEngine      │  SimulationController        │
│  ConnectionTool    │  AVR86Simulator              │
│  HardwareLibrary   │  Compiler                    │
│                    │  ExpressionEvaluator         │
├─────────────────────────────────────────────────┤
│                 交互层                            │
│    右键菜单 / 元件详情 / 按钮切换 / 滑块控制       │
├─────────────────────────────────────────────────┤
│                 数据层                            │
│         LocalStorage (本地存储)                    │
└─────────────────────────────────────────────────┘
```

### 6.2 AVR8 仿真器

- 模拟 ATmega328P 寄存器（PORTB/PORTC/PORTD、DDRB/DDRC/DDRD）
- 支持 SBI/CBI/MOV/LDI 等 AVR 汇编指令
- 引脚状态实时同步到画布元件
- 外部输入支持（按钮、电位器）

### 6.3 编译器

- 词法分析：将 C++ 代码拆分为 token
- 语法分析：解析函数调用、变量声明、控制结构
- 指令生成：生成可执行的指令序列
- #define 常量替换
- 跳转目标计算

---

## 七、注意事项

### 7.1 使用限制

- 仅支持 Arduino UNO (ATmega328P) 的部分功能
- 不支持中断、定时器、SPI 等高级功能
- 不支持浮点运算（使用整数模拟）
- 串口输出仅用于显示，不支持接收

### 7.2 常见问题

**Q: 打开后白屏？**
A: 推荐使用 Chrome 或 Edge 浏览器，确保 JavaScript 已启用。

**Q: LED 一直亮/不亮？**
A: 检查引脚连接是否正确，确认代码中 pinMode 设置正确。

**Q: 按钮点击无反应？**
A: 右键按钮 → 元件详情 → 使用切换开关控制，而非直接点击画布上的按钮。

**Q: while 循环不执行？**
A: 检查循环条件和变量初始值，确保循环条件可达。

**Q: delay() 后不继续执行？**
A: 这是正常行为，delay() 会暂停执行指定时间后继续。

### 7.3 数据安全

- 所有数据存储在浏览器 LocalStorage 中
- 清除浏览器缓存会丢失数据
- 建议定期使用导出功能备份

---

## 八、版本信息

- **当前版本**：2.0.0（仿真增强版）
- **基础版本**：1.0.0（硬件可视化组态编程画布）
- **更新日期**：2026-07-26
- **文件大小**：约 308 KB（单文件）

### 更新日志

#### v2.0.0 (2026-07-26)
- 新增 Arduino 代码编译器
- 新增 AVR8 微控制器仿真引擎
- 新增 while/if 控制结构支持
- 新增元件交互功能（右键详情、按钮切换、滑块控制）
- 新增串口监视器
- 优化 delay() 中断处理
- 修复 #define 常量替换问题
- 修复 INPUT_PULLUP 默认状态

#### v1.0.0 (2026-07-20)
- 初始版本
- 硬件可视化画布
- 元件库和连线工具
- AI 推演和纠错
- 教师端题库和批改系统

---

## 九、许可证

本项目仅供教学使用。

---

## 十、联系方式

如有问题或建议，请联系项目维护者。
