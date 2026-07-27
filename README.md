# AI MCU Simulab

基于 AI Agent 的单片机仿真平台，支持自然语言对话式电路搭建与仿真。

## 功能特性

- **AI Agent 对话** - 通过自然语言与 AI 交互，自动创建电路、添加元件、连接线路
- **可视化画布** - 拖拽式电路搭建，支持缩放、平移、框选操作
- **单片机仿真** - 支持 AVR86 架构仿真，包含多种外设元件
- **串口监视器** - 实时查看仿真输出，支持串口通信
- **工程管理** - 保存、加载、历史记录管理

## 快速开始

1. 克隆仓库
```bash
git clone https://github.com/Supermikeka/ai-mcu-simulab.git
```

2. 打开 `simulator/integrated-source.html`

3. 配置 AI API（点击右上角设置图标）
   - 支持 OpenAI、Deepseek、自定义 API
   - 也可使用内置模拟 AI 模式

4. 开始对话
   - 输入自然语言描述电路需求
   - AI 会自动创建工程、添加元件、连接线路

## 技术栈

- **前端**: HTML5 Canvas, CSS3, JavaScript
- **仿真**: 自研 AVR86 模拟器
- **AI**: OpenAI Compatible API

## 项目结构

```
simulator/
├── integrated-source.html    # 主入口
├── styles.css               # 样式
└── js/
    ├── app-controller.js    # 应用主控制器
    ├── ai-adapter.js        # AI 适配层
    ├── agent-runner.js      # AI Agent 执行器
    ├── canvas-engine.js     # 画布引擎
    ├── simulation.js        # 仿真引擎
    └── ...                  # 其他模块
```

## License

MIT License
