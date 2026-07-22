/* ==========================================================
 * 演示数据模块 - demo-data.js
 * 第六阶段：内置3套学生端演示工程 + 教师端演示模板 + 校准演示模板
 * ==========================================================
 * 说明：硬件参数为占位结构，后续由用户提供的JSON库覆盖
 * ========================================================== */

const DemoData = {
  /* ============ 学生端 3 套演示工程 ============ */
  studentDemos: [
    /* ① ESP32 LED 智能频闪项目 */
    {
      id: 'demo_esp32_led',
      name: 'ESP32 LED 智能频闪',
      description: '基于 ESP32 开发板，GPIO2 驱动 LED 实现 1Hz 智能频闪，含限流电阻',
      platform: 'esp32',
      boards: [{
        id: 'board_esp32_demo1', name: 'ESP32 DevKit', type: 'esp32',
        x: 300, y: 250, width: 200, height: 120,
        pins: [
          { id: 'p_3v3',  name: '3V3',  type: 'power',  x: 20,  y: 0, voltage: '3.3V' },
          { id: 'p_gnd',  name: 'GND',  type: 'ground', x: 50,  y: 0, voltage: 'GND'  },
          { id: 'p_gpio2',name: 'GPIO2',type: 'signal', x: 80,  y: 0, voltage: '3.3V' },
          { id: 'p_gpio4',name: 'GPIO4',type: 'signal', x: 110, y: 0, voltage: '3.3V' }
        ]
      }],
      components: [
        { id: 'led_d1', name: 'LED', type: 'led',
          x: 580, y: 230, width: 40, height: 40,
          pins: [
            { id: 'a', name: '+', type: 'input',  x: 0,  y: 20, voltage: '3.3V' },
            { id: 'k', name: '-', type: 'output', x: 40, y: 20, voltage: 'GND'  }
          ]},
        { id: 'r_d1', name: '限流电阻 220Ω', type: 'resistor',
          x: 580, y: 310, width: 40, height: 20,
          pins: [
            { id: 'r1', name: '1', type: 'input',  x: 0,  y: 10, voltage: '3.3V' },
            { id: 'r2', name: '2', type: 'output', x: 40, y: 10, voltage: '3.3V' }
          ]}
      ],
      wires: [
        { id: 'w1', from: 'board_esp32_demo1.p_gpio2', to: 'r_d1.r1',   type: 'normal', valid: true },
        { id: 'w2', from: 'r_d1.r2',                   to: 'led_d1.a',   type: 'normal', valid: true },
        { id: 'w3', from: 'led_d1.k',                  to: 'board_esp32_demo1.p_gnd', type: 'normal', valid: true }
      ],
      code:
`/* ESP32 LED 智能频闪 */
#define LED_PIN 2          // GPIO2

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(115200);
  Serial.println("[ESP32] LED 频闪启动");
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(500);
  digitalWrite(LED_PIN, LOW);
  delay(500);
}`
    },

    /* ② 51 单片机按键灯效 */
    {
      id: 'demo_51_button_led',
      name: '51 单片机按键灯效',
      description: 'STC89C52 + 按键 + LED，按键触发灯效切换（P1.0 输入 / P2.0 输出）',
      platform: 'mcs51',
      boards: [{
        id: 'board_51_demo2', name: 'STC89C52', type: 'mcs51',
        x: 280, y: 240, width: 220, height: 130,
        pins: [
          { id: 'p_vcc',  name: 'VCC',  type: 'power',  x: 20,  y: 0, voltage: '5V'   },
          { id: 'p_gnd',  name: 'GND',  type: 'ground', x: 50,  y: 0, voltage: 'GND'  },
          { id: 'p_p10',  name: 'P1.0', type: 'signal', x: 80,  y: 0, voltage: '5V'   },
          { id: 'p_p20',  name: 'P2.0', type: 'signal', x: 120, y: 0, voltage: '5V'   },
          { id: 'p_p21',  name: 'P2.1', type: 'signal', x: 160, y: 0, voltage: '5V'   }
        ]
      }],
      components: [
        { id: 'btn_d2', name: '按键', type: 'button',
          x: 580, y: 220, width: 50, height: 40,
          pins: [
            { id: 'b1', name: '1', type: 'output', x: 0,  y: 20, voltage: '5V'  },
            { id: 'b2', name: '2', type: 'input',  x: 50, y: 20, voltage: 'GND' }
          ]},
        { id: 'led_d2', name: 'LED', type: 'led',
          x: 580, y: 310, width: 40, height: 40,
          pins: [
            { id: 'a', name: '+', type: 'input',  x: 0,  y: 20, voltage: '5V'  },
            { id: 'k', name: '-', type: 'output', x: 40, y: 20, voltage: 'GND' }
          ]}
      ],
      wires: [
        { id: 'w1', from: 'board_51_demo2.p_p10',  to: 'btn_d2.b1',  type: 'normal', valid: true },
        { id: 'w2', from: 'btn_d2.b2',             to: 'board_51_demo2.p_gnd', type: 'normal', valid: true },
        { id: 'w3', from: 'board_51_demo2.p_p20',  to: 'led_d2.a',   type: 'normal', valid: true },
        { id: 'w4', from: 'led_d2.k',              to: 'board_51_demo2.p_gnd', type: 'normal', valid: true }
      ],
      code:
`/* 51 单片机按键灯效 */
#include <reg52.h>
sbit KEY = P1^0;        // 按键输入
sbit LED = P2^0;        // LED 输出

void delay_ms(unsigned int ms) {
  unsigned int i, j;
  for (i = 0; i < ms; i++)
    for (j = 0; j < 110; j++);
}

void main() {
  bit last = 1;
  while (1) {
    if (KEY == 0 && last == 1) {
      LED = !LED;       // 按键按下翻转 LED
      delay_ms(20);     // 消抖
    }
    last = KEY;
    delay_ms(10);
  }
}`
    },

    /* ③ 多传感器串口采集 */
    {
      id: 'demo_multi_sensor',
      name: '多传感器串口采集',
      description: 'ESP32 + 光敏 + 温湿度传感器，ADC 采集通过串口输出',
      platform: 'esp32',
      boards: [{
        id: 'board_esp32_demo3', name: 'ESP32 DevKit', type: 'esp32',
        x: 280, y: 250, width: 220, height: 130,
        pins: [
          { id: 'p_3v3',  name: '3V3',  type: 'power',  x: 20,  y: 0, voltage: '3.3V' },
          { id: 'p_gnd',  name: 'GND',  type: 'ground', x: 50,  y: 0, voltage: 'GND'  },
          { id: 'p_gpio34',name: 'GPIO34',type: 'analog',x: 80, y: 0, voltage: '3.3V' },
          { id: 'p_gpio35',name: 'GPIO35',type: 'analog',x: 120,y: 0, voltage: '3.3V' }
        ]
      }],
      components: [
        { id: 'light_d3', name: '光敏电阻', type: 'light_sensor',
          x: 600, y: 220, width: 50, height: 40,
          pins: [
            { id: 'v', name: 'V', type: 'input',  x: 0,  y: 20, voltage: '3.3V' },
            { id: 'g', name: 'G', type: 'output', x: 25, y: 20, voltage: 'GND'  },
            { id: 'a', name: 'A', type: 'output', x: 50, y: 20, voltage: '3.3V' }
          ]},
        { id: 'temp_d3', name: '温湿度 DHT11', type: 'temp_sensor',
          x: 600, y: 320, width: 50, height: 40,
          pins: [
            { id: 'v', name: 'V', type: 'input',  x: 0,  y: 20, voltage: '3.3V' },
            { id: 'g', name: 'G', type: 'output', x: 25, y: 20, voltage: 'GND'  },
            { id: 'd', name: 'D', type: 'output', x: 50, y: 20, voltage: '3.3V' }
          ]}
      ],
      wires: [
        { id: 'w1', from: 'board_esp32_demo3.p_3v3',  to: 'light_d3.v', type: 'normal', valid: true },
        { id: 'w2', from: 'light_d3.g',               to: 'board_esp32_demo3.p_gnd', type: 'normal', valid: true },
        { id: 'w3', from: 'light_d3.a',               to: 'board_esp32_demo3.p_gpio34', type: 'normal', valid: true },
        { id: 'w4', from: 'board_esp32_demo3.p_3v3',  to: 'temp_d3.v',  type: 'normal', valid: true },
        { id: 'w5', from: 'temp_d3.g',                to: 'board_esp32_demo3.p_gnd', type: 'normal', valid: true },
        { id: 'w6', from: 'temp_d3.d',                to: 'board_esp32_demo3.p_gpio35', type: 'normal', valid: true }
      ],
      code:
`/* ESP32 多传感器串口采集 */
#define LIGHT_PIN 34    // 光敏 ADC
#define DHT_PIN   35    // 温湿度数据脚

void setup() {
  Serial.begin(115200);
  Serial.println("[ESP32] 多传感器采集启动");
}

void loop() {
  int light = analogRead(LIGHT_PIN);
  Serial.printf("[采集] 光照=%d, ", light);
  // DHT11 读取略，实际项目中调用 DHT 库
  Serial.println("温度=25.3℃ 湿度=60%");
  delay(1000);
}`
    }
  ],

  /* ============ 教师端演示实训题目 ============ */
  teacherDemoTemplate: {
    id: 'qst_demo_esp32_led',
    title: 'ESP32 按键控制 LED（演示）',
    description: '使用 ESP32 开发板，按键连接 GPIO3，LED 连接 GPIO2，实现按键按下点亮 LED 的功能',
    platform: 'esp32',
    difficulty: '基础',
    timeLimit: 45,
    constraints: {
      requiredComponents: ['esp32', 'button', 'led'],
      requiredPins: ['GPIO2', 'GPIO3'],
      forbiddenPins: [],
      pinConstraints: [
        { component: 'LED',    pin: 'GPIO2', reason: 'LED 必须连接 GPIO2' },
        { component: '按键',   pin: 'GPIO3', reason: '按键必须连接 GPIO3' }
      ]
    },
    referenceAnswer: {
      platform: 'esp32',
      wires: [
        { id: 'w_ref_1', from: 'board.gpio3', to: 'btn.b1', type: 'normal', valid: true },
        { id: 'w_ref_2', from: 'btn.b2',       to: 'board.gnd', type: 'normal', valid: true },
        { id: 'w_ref_3', from: 'board.gpio2', to: 'led.a',  type: 'normal', valid: true },
        { id: 'w_ref_4', from: 'led.k',        to: 'board.gnd', type: 'normal', valid: true }
      ],
      code:
`/* 标准答案：ESP32 按键控制 LED */
#define LED_PIN 2
#define KEY_PIN 3

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(KEY_PIN, INPUT_PULLUP);
}
void loop() {
  if (digitalRead(KEY_PIN) == LOW) {
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(LED_PIN, LOW);
  }
}`
    },
    scoringRules: {
      wiringMatch: 40,    // 连线匹配度 40%
      codeLogic: 30,      // 代码逻辑 30%
      pinConstraint: 20,  // 引脚约束 20%
      style: 10           // 代码风格 10%
    }
  },

  /* ============ 校准演示模板：小众 ESP32 衍生板卡 ============ */
  calibrationDemoTemplate: {
    templateName: 'ESP32-S3-DevKit-Lite（自定义板卡）',
    description: '演示自主校准功能：新增小众 ESP32-S3 衍生板卡，自定义引脚电压与电气参数',
    boardType: 'esp32s3_lite',
    boardName: 'ESP32-S3 DevKit Lite',
    electricalParams: {
      operatingVoltage: '3.3V',
      maxOutputCurrent: 20,        // 单引脚最大输出电流 mA
      maxTotalCurrent:  400,       // 总输出电流 mA
      adcResolution:    12,        // ADC 位数
      pwmResolution:    16,        // PWM 位数
      flashSize:        '8MB',
      psramSize:        '2MB'
    },
    pins: [
      { id: '3v3',  name: '3V3',  type: 'power',  voltage: '3.3V', maxCurrent: 500 },
      { id: '5v',   name: '5V',   type: 'power',  voltage: '5V',   maxCurrent: 500 },
      { id: 'gnd1', name: 'GND1', type: 'ground', voltage: 'GND' },
      { id: 'gnd2', name: 'GND2', type: 'ground', voltage: 'GND' },
      { id: 'gpio2',  name: 'GPIO2',  type: 'signal', voltage: '3.3V', supported: ['digital', 'pwm', 'adc'] },
      { id: 'gpio3',  name: 'GPIO3',  type: 'signal', voltage: '3.3V', supported: ['digital', 'pwm'] },
      { id: 'gpio4',  name: 'GPIO4',  type: 'signal', voltage: '3.3V', supported: ['digital', 'pwm', 'adc'] },
      { id: 'gpio5',  name: 'GPIO5',  type: 'signal', voltage: '3.3V', supported: ['digital'] },
      { id: 'gpio6',  name: 'GPIO6',  type: 'signal', voltage: '3.3V', supported: ['digital', 'pwm'] },
      { id: 'gpio7',  name: 'GPIO7',  type: 'signal', voltage: '3.3V', supported: ['digital', 'pwm'] },
      { id: 'adc1', name: 'ADC1_0', type: 'analog', voltage: '3.3V', maxInput: 3.3 },
      { id: 'adc2', name: 'ADC1_3', type: 'analog', voltage: '3.3V', maxInput: 3.3 }
    ],
    notes: '该板卡为教学演示用，参数可由教师自主校准修改后保存为本地校准模板'
  },

  /* ============ 工具方法：加载演示工程到画布 ============ */
  /**
   * 加载学生端演示工程
   * @param {number} idx 0/1/2
   * @param {Object} ctx {engine, connTool, aiRec, trainingIO}
   */
  loadStudentDemo(idx, ctx) {
    const demo = this.studentDemos[idx];
    if (!demo) return false;
    const { engine, connTool, aiRec } = ctx;

    // 清空画布
    [...engine.components].forEach(c => engine.deleteObject(c));
    [...engine.boards].forEach(b => engine.deleteObject(b));
    connTool.clearAll();

    // 加载开发板
    demo.boards.forEach(b => engine.addBoard(b));
    // 加载元件
    demo.components.forEach(c => engine.addComponent(c));
    // 加载连线
    connTool.addAIWires(demo.wires.map(w => ({ from: w.from, to: w.to })));

    // 切换平台
    if (aiRec && demo.platform) aiRec.setPlatform(demo.platform);

    // 更新代码
    if (aiRec && aiRec.onCodeGenerated) {
      aiRec.onCodeGenerated(demo.code, { id: demo.id, name: demo.name });
    }

    if (window.globalUtils) {
      window.globalUtils.success('已加载演示：' + demo.name);
    }
    return true;
  },

  /**
   * 加载教师端演示题目到题库
   * @param {Object} qBank QuestionBank 实例
   */
  loadTeacherDemo(qBank) {
    if (!qBank) return false;
    // 避免重复添加
    const exists = qBank.list.find(q => q.id === this.teacherDemoTemplate.id);
    if (exists) {
      if (window.globalUtils) window.globalUtils.info('演示题目已存在');
      return true;
    }
    qBank.add({ ...this.teacherDemoTemplate });
    if (window.globalUtils) window.globalUtils.success('演示题目已加载：' + this.teacherDemoTemplate.title);
    return true;
  },

  /**
   * 加载校准演示模板到画布
   * @param {Object} calPage CalibrationPage 实例
   */
  loadCalibrationDemo(calPage) {
    if (!calPage) return false;
    calPage.openWithTemplate(this.calibrationDemoTemplate);
    if (window.globalUtils) window.globalUtils.success('已载入自定义板卡校准模板');
    return true;
  }
};

window.DemoData = DemoData;
