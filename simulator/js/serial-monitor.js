/* ============================================================
 * 串口监视器模块 - SerialMonitor
 * ============================================================
 * 功能说明：
 *   - 实时显示串口输出数据
 *   - 支持多种波特率
 *   - 区分TX/RX数据方向
 *   - 支持发送数据到串口
 * ============================================================ */
class SerialMonitor {
  constructor() {
    this.isOpen = false;
    this.baudRate = 9600;
    this.buffer = '';
    this.lineCount = 0;
    this.maxLines = 1000;
    
    // 批量渲染相关
    this._pendingLines = [];
    this._flushScheduled = false;
    
    // DOM元素
    this.elements = {
      monitor: document.getElementById('serial-monitor'),
      output: document.getElementById('serial-output'),
      input: document.getElementById('serial-input'),
      sendBtn: document.getElementById('serial-send'),
      clearBtn: document.getElementById('serial-clear'),
      closeBtn: document.getElementById('serial-close'),
      baudSelect: document.getElementById('serial-baud'),
      openBtn: document.getElementById('sim-serial-btn')
    };
    
    // 回调函数
    this.onSend = null;
    
    this._bindEvents();
  }

  /**
   * 绑定事件
   * @private
   */
  _bindEvents() {
    // 打开串口监视器
    if (this.elements.openBtn) {
      this.elements.openBtn.addEventListener('click', () => this.open());
    }
    
    // 关闭串口监视器
    if (this.elements.closeBtn) {
      this.elements.closeBtn.addEventListener('click', () => this.close());
    }
    
    // 清空输出
    if (this.elements.clearBtn) {
      this.elements.clearBtn.addEventListener('click', () => this.clear());
    }
    
    // 发送数据
    if (this.elements.sendBtn) {
      this.elements.sendBtn.addEventListener('click', () => this._sendData());
    }
    
    // 回车发送
    if (this.elements.input) {
      this.elements.input.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
          this._sendData();
        }
      });
    }
    
    // 波特率变更
    if (this.elements.baudSelect) {
      this.elements.baudSelect.addEventListener('change', (e) => {
        this.baudRate = parseInt(e.target.value);
        this.log(`波特率已切换到 ${this.baudRate}`, 'system');
      });
    }
  }

  /**
   * 打开串口监视器
   */
  open() {
    this.isOpen = true;
    if (this.elements.monitor) {
      this.elements.monitor.style.display = '';
    }
    if (this.elements.openBtn) {
      this.elements.openBtn.classList.add('active');
    }
    this.log('串口监视器已打开', 'system');
  }

  /**
   * 关闭串口监视器
   */
  close() {
    this.isOpen = false;
    if (this.elements.monitor) {
      this.elements.monitor.style.display = 'none';
    }
    if (this.elements.openBtn) {
      this.elements.openBtn.classList.remove('active');
    }
  }

  /**
   * 清空输出
   */
  clear() {
    if (this.elements.output) {
      this.elements.output.innerHTML = '<div class="serial-line system">串口已清空</div>';
    }
    this.lineCount = 0;
  }

  /**
   * 记录串口数据
   * @param {string} data - 数据内容
   * @param {string} type - 数据类型 (tx/rx/system/error)
   */
  log(data, type = 'tx') {
    if (!this.elements.output) return;
    
    const now = new Date();
    const timestamp = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}.${now.getMilliseconds().toString().padStart(3, '0')}`;
    
    // 将行数据添加到待处理队列
    this._pendingLines.push({ data, type, timestamp });
    
    // 调度批量刷新
    if (!this._flushScheduled) {
      this._flushScheduled = true;
      requestAnimationFrame(() => this._flushLogQueue());
    }
  }
  
  /**
   * 批量刷新日志队列
   * @private
   */
  _flushLogQueue() {
    if (!this.elements.output || this._pendingLines.length === 0) {
      this._flushScheduled = false;
      return;
    }
    
    const fragment = document.createDocumentFragment();
    
    this._pendingLines.forEach(({ data, type, timestamp }) => {
      const line = document.createElement('div');
      line.className = `serial-line ${type}`;
      
      const timestampSpan = document.createElement('span');
      timestampSpan.className = 'timestamp';
      timestampSpan.textContent = timestamp;
      
      const directionSpan = document.createElement('span');
      directionSpan.className = `direction ${type}`;
      directionSpan.textContent = type === 'tx' ? '→' : type === 'rx' ? '←' : '•';
      
      const textSpan = document.createElement('span');
      textSpan.textContent = data;
      
      line.appendChild(timestampSpan);
      line.appendChild(directionSpan);
      line.appendChild(textSpan);
      
      fragment.appendChild(line);
      this.lineCount++;
    });
    
    // 批量插入DOM
    this.elements.output.appendChild(fragment);
    
    // 限制行数
    while (this.lineCount > this.maxLines) {
      this.elements.output.removeChild(this.elements.output.firstChild);
      this.lineCount--;
    }
    
    // 自动滚动到底部
    this.elements.output.scrollTop = this.elements.output.scrollHeight;
    
    // 清空队列
    this._pendingLines = [];
    this._flushScheduled = false;
  }

  /**
   * 记录Serial.print输出
   * @param {string} data - 输出数据
   * @param {boolean} newLine - 是否换行
   */
  serialPrint(data, newLine = false) {
    if (newLine) {
      this.log(data, 'tx');
    } else {
      this.buffer += data;
      if (this.buffer.includes('\n')) {
        const lines = this.buffer.split('\n');
        for (let i = 0; i < lines.length - 1; i++) {
          this.log(lines[i], 'tx');
        }
        this.buffer = lines[lines.length - 1];
      }
    }
  }

  /**
   * 发送数据
   * @private
   */
  _sendData() {
    if (!this.elements.input) return;
    
    const data = this.elements.input.value;
    if (!data) return;
    
    this.log(data, 'rx');
    this.elements.input.value = '';
    
    // 触发回调
    if (this.onSend) {
      this.onSend(data);
    }
  }

  /**
   * 获取波特率
   * @returns {number}
   */
  getBaudRate() {
    return this.baudRate;
  }

  /**
   * 检查是否打开
   * @returns {boolean}
   */
  isMonitorOpen() {
    return this.isOpen;
  }
}
