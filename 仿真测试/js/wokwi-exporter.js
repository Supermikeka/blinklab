/* ==========================================================
 * Wokwi 仿真导出模块 - wokwi-exporter.js
 * 将画布中的开发板、元件、连线、代码转换为 Wokwi 格式
 * 输出：diagram.json + sketch.ino → 打包为 zip 下载
 * ========================================================== */

class WokwiExporter {
  /**
   * @param {CanvasEngine} engine
   * @param {ConnectionTool} connTool
   * @param {AiRecommender} aiRec
   */
  constructor(engine, connTool, aiRec) {
    this.engine = engine;
    this.connTool = connTool;
    this.aiRec = aiRec;
  }

  /* ============ 类型映射表 ============ */

  /** 开发板类型 → Wokwi part type */
  static BOARD_TYPE_MAP = {
    esp32:   'wokwi-esp32-devkit-v1',
    arduino: 'wokwi-arduino-uno',
    // 暂不支持 mcs51 / stm32，导出时提示
  };

  /** 元件类型 → Wokwi part type + 引脚映射 + 属性提取 */
  static COMPONENT_MAP = {
    led: {
      wokwiType: 'wokwi-led',
      pinMap: { '+': 'A', '-': 'C' },
      attrs: (comp) => ({ color: comp.params?.color || 'red' })
    },
    resistor: {
      wokwiType: 'wokwi-resistor',
      pinMap: { '1': '1', '2': '2' },
      attrs: (comp) => {
        const match = comp.name?.match(/(\d+\.?\d*)\s*[KkMm]?Ω?/);
        return { resistance: comp.params?.resistance || (match ? match[1] : '220') };
      }
    },
    button: {
      wokwiType: 'wokwi-pushbutton',
      pinMap: { '1': '1.r', '2': '2.r' },  // 按钮: 1.l/1.r=触点1, 2.l/2.r=触点2
      attrs: () => ({ color: 'green', key: 'space' })
    },
    buzzer: {
      wokwiType: 'wokwi-buzzer',
      pinMap: { '+': '2', '-': '1' },  // 蜂鸣器: pin1=GND, pin2=信号
      attrs: () => ({})
    },
    light_sensor: {
      wokwiType: 'wokwi-photoresistor',
      pinMap: { 'V': 'VCC', 'G': 'GND', 'A': 'OUT' },
      attrs: () => ({ lux: '10' })
    },
    temp_sensor: {
      wokwiType: 'wokwi-dht22',
      pinMap: { 'V': 'VCC', 'G': 'GND', 'D': 'SDA' },
      attrs: () => ({})
    }
  };

  /**
   * ESP32 GPIO 名 → Wokwi 引脚名
   * Wokwi ESP32 引脚命名：D2, D4, D5, ..., D34, D35, 3V3, VIN, GND.1, GND.2 ...
   */
  static esp32PinName(name) {
    const gpio = name.match(/^GPIO(\d+)$/i);
    if (gpio) return 'D' + gpio[1];
    if (name === '5V' || name === 'VIN') return 'VIN';
    if (name === '3V3' || name === '3.3V') return '3V3';
    if (name === 'GND' || name === 'GND1') return 'GND.2';
    return name; // fallback
  }

  /**
   * Arduino 引脚名 → Wokwi 引脚名
   * Wokwi Arduino 引脚命名：0, 1, ..., 13, A0-A5, 5V, 3.3V, GND, VIN
   */
  static arduinoPinName(name) {
    const d = name.match(/^D(\d+)$/i);
    if (d) return d[1];
    return name; // A0-A5, 5V, GND, VIN 等直接同名
  }

  /* ============ 核心导出逻辑 ============ */

  /**
   * 执行导出，生成 Wokwi 格式数据
   * @returns {{ diagram: Object, sketch: string, warnings: string[] }}
   */
  export() {
    const warnings = [];
    const parts = [];
    const connections = [];
    const idMap = {}; // 原始 objId → Wokwi part id

    // 1. 导出开发板
    this.engine.boards.forEach((board, idx) => {
      const wokwiType = WokwiExporter.BOARD_TYPE_MAP[board.type];
      if (!wokwiType) {
        warnings.push(`开发板 "${board.name}" (类型: ${board.type}) 在 Wokwi 中暂无直接支持，已跳过`);
        return;
      }
      const partId = 'board' + (idx + 1);
      idMap[board.id] = partId;

      parts.push({
        type: wokwiType,
        id: partId,
        top: Math.round(board.y),
        left: Math.round(board.x),
        attrs: {}
      });
    });

    // 2. 导出元件
    this.engine.components.forEach((comp, idx) => {
      const mapping = WokwiExporter.COMPONENT_MAP[comp.type];
      if (!mapping) {
        warnings.push(`元件 "${comp.name}" (类型: ${comp.type}) 在 Wokwi 中暂无对应类型，已跳过`);
        return;
      }
      const partId = comp.type + (idx + 1);
      idMap[comp.id] = partId;

      parts.push({
        type: mapping.wokwiType,
        id: partId,
        top: Math.round(comp.y),
        left: Math.round(comp.x),
        attrs: mapping.attrs(comp)
      });
    });

    // 3. 导出连线
    this.connTool.wires.forEach(wire => {
      const fromObj = this.engine.findObj(wire.from.objId);
      const toObj = this.engine.findObj(wire.to.objId);
      if (!fromObj || !toObj) return;

      const fromPin = fromObj.pins.find(p => p.id === wire.from.pinId);
      const toPin = toObj.pins.find(p => p.id === wire.to.pinId);
      if (!fromPin || !toPin) return;

      const fromPartId = idMap[wire.from.objId];
      const toPartId = idMap[wire.to.objId];
      if (!fromPartId || !toPartId) return;

      // 转换引脚名
      const fromPinName = this._mapPinName(fromObj, fromPin);
      const toPinName = this._mapPinName(toObj, toPin);
      if (!fromPinName || !toPinName) {
        warnings.push(`连线引脚映射失败: ${fromObj.name}.${fromPin.name} → ${toObj.name}.${toPin.name}`);
        return;
      }

      const color = wire.valid ? (wire.type === 'ai' ? '#87ceeb' : 'green') : 'red';
      connections.push([fromPartId + ':' + fromPinName, toPartId + ':' + toPinName, color, '']);
    });

    // 4. 获取代码
    const codeEl = document.getElementById('code-preview');
    let sketch = codeEl ? codeEl.innerText : '';
    // 如果代码预览为空或只有占位文本，生成默认代码
    if (!sketch || sketch.includes('拖入元件') || sketch.includes('已清空')) {
      sketch = this._generateDefaultSketch();
    }

    return {
      diagram: {
        version: 1,
        author: '硬件可视化组态画布',
        editor: 'web',
        parts,
        connections
      },
      sketch,
      warnings
    };
  }

  /**
   * 映射引脚名到 Wokwi 格式
   * @param {Object} obj 元件或开发板
   * @param {Object} pin 引脚
   * @returns {string|null}
   */
  _mapPinName(obj, pin) {
    // 开发板引脚
    if (obj.info !== undefined) {
      if (obj.type === 'esp32') return WokwiExporter.esp32PinName(pin.name);
      if (obj.type === 'arduino') return WokwiExporter.arduinoPinName(pin.name);
      return pin.name; // fallback
    }
    // 元件引脚
    const mapping = WokwiExporter.COMPONENT_MAP[obj.type];
    if (mapping && mapping.pinMap) {
      return mapping.pinMap[pin.name] || pin.name;
    }
    return pin.name;
  }

  /** 生成默认 sketch（当无代码时） */
  _generateDefaultSketch() {
    const board = this.engine.boards[0];
    if (!board) return '// 请先添加开发板和元件\nvoid setup() {}\nvoid loop() {}\n';
    if (board.type === 'esp32' || board.type === 'arduino') {
      return '// 硬件可视化导出的项目\nvoid setup() {\n  Serial.begin(115200);\n}\n\nvoid loop() {\n  delay(1000);\n}\n';
    }
    return '// 该平台暂不支持自动生成代码\n';
  }

  /**
   * 下载 zip 包（需 JSZip）
   * @param {Object} exportData export() 方法的返回值
   * @param {string} [filename]
   */
  downloadZip(exportData, filename) {
    if (typeof JSZip === 'undefined') {
      // 降级：分别下载两个文件
      this._downloadJSON(exportData.diagram, 'diagram.json');
      this._downloadText(exportData.sketch, 'sketch.ino');
      return;
    }

    const zip = new JSZip();
    zip.file('diagram.json', JSON.stringify(exportData.diagram, null, 2));
    zip.file('sketch.ino', exportData.sketch);

    zip.generateAsync({ type: 'blob' }).then(blob => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || 'wokwi-project.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
  }

  _downloadJSON(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  _downloadText(text, filename) {
    const blob = new Blob([text], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }
}

window.WokwiExporter = WokwiExporter;