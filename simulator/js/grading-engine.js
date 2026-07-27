/* ==========================================================
 * 作业批改AI引擎 - grading-engine.js
 * 负责：导入学生作业、AI双向校验、生成批改报告、人工复核
 * ==========================================================
 * 批改报告数据结构：
 *   {
 *     "type": "grading_report",
 *     "homeworkFile": "原始文件名",
 *     "student": { "id": "...", "name": "..." },
 *     "questionId": "q_xxx",
 *     "questionTitle": "实训标题",
 *     "aiScore": { totalScore, wiringScore, codeScore, constraintScore },
 *     "aiErrors": [ {category, type, msg, suggestion} ],
 *     "teacherReview": {
 *       "adjustedScore": 85,
 *       "comment": "教师评语",
 *       "reviewer": "教师名",
 *       "reviewedAt": "时间"
 *     },
 *     "gradedAt": "批改时间"
 *   }
 * ========================================================== */

class GradingEngine {
  /**
   * @param {HardwareStorage} storage
   * @param {QuestionBank} questionBank
   * @param {ConstraintJudge} judge
   */
  constructor(storage, questionBank, judge) {
    this.storage = storage;
    this.questionBank = questionBank;
    this.judge = judge;
    // 当前批改队列
    this.queue = [];
    // 当前正在复核的作业索引
    this.currentIndex = -1;
    // 批改报告本地存储
    this.REPORT_KEY = 'hw_grading_reports';
  }

  /* ============ 批量作业导入 ============ */
  /**
   * 导入学生作业JSON（支持单份或多份）
   * @returns {Promise<number>} 导入数量
   */
  async importHomeworks() {
    try {
      const data = await this.storage.pickJSONFile();
      const list = Array.isArray(data) ? data : [data];
      let count = 0;
      list.forEach(hw => {
        if (hw.type === 'student_homework') {
          this.queue.push({
            file: 'homework.json',
            homework: hw,
            aiResult: null,
            teacherReview: { adjustedScore: null, comment: '', reviewer: '', reviewedAt: null }
          });
          count++;
        }
      });
      return count;
    } catch (e) {
      alert('导入失败：' + e.message);
      return 0;
    }
  }

  /* ============ AI 批量批改 ============ */
  /**
   * 对队列中所有未批改作业执行AI批改
   * @param {Function} onProgress 进度回调 (current, total) => {}
   */
  async batchGrade(onProgress) {
    const total = this.queue.length;
    for (let i = 0; i < total; i++) {
      const item = this.queue[i];
      if (item.aiResult) continue; // 已批改跳过

      // 匹配题目：按 templateTitle 或 questionId
      const question = this._matchQuestion(item.homework);
      if (!question) {
        item.aiResult = {
          error: '未匹配到对应实训题目',
          totalScore: 0,
          wiringScore: 0, codeScore: 0, constraintScore: 0,
          wiringErrors: [], codeErrors: [], constraintErrors: [],
          passed: false
        };
      } else {
        item.aiResult = this.judge.judgeAll(item.homework, question);
        item.questionId = question.id;
        item.questionTitle = question.title;
      }

      if (onProgress) onProgress(i + 1, total);
      // 让出主线程
      await new Promise(r => setTimeout(r, 10));
    }
    this._saveReports();
  }

  /** 匹配实训题目 */
  _matchQuestion(homework) {
    const questions = this.questionBank.getAll();
    // 优先按标题匹配
    if (homework.templateTitle) {
      let q = questions.find(q => q.title === homework.templateTitle);
      if (q) return q;
    }
    // 兜底：取第一道题（如果只有一道）
    if (questions.length === 1) return questions[0];
    return questions[0] || null;
  }

  /* ============ 教师人工复核 ============ */
  /**
   * 保存教师复核结果
   * @param {number} index 队列索引
   * @param {Object} review {adjustedScore, comment, reviewer}
   */
  saveReview(index, review) {
    if (!this.queue[index]) return false;
    this.queue[index].teacherReview = {
      adjustedScore: review.adjustedScore,
      comment: review.comment || '',
      reviewer: review.reviewer || '教师',
      reviewedAt: new Date().toISOString()
    };
    return this._saveReports();
  }

  /* ============ 报告导出 ============ */
  /**
   * 导出单份批改报告
   */
  exportReport(index) {
    const item = this.queue[index];
    if (!item) return;
    const report = this._buildReport(item);
    const filename = `批改报告_${item.homework.student?.id || 'anon'}_${item.questionTitle || 'practice'}.json`;
    this.storage.downloadJSON(report, filename);
  }

  /**
   * 导出全部批改报告（打包JSON数组）
   */
  exportAllReports() {
    const reports = this.queue.map(item => this._buildReport(item));
    const filename = `批改报告汇总_${new Date().toISOString().slice(0, 10)}.json`;
    this.storage.downloadJSON(reports, filename);
  }

  /** 构建标准批改报告 */
  _buildReport(item) {
    return {
      type: 'grading_report',
      homeworkFile: item.file,
      student: item.homework.student || { id: '', name: '' },
      questionId: item.questionId || '',
      questionTitle: item.questionTitle || item.homework.templateTitle || '',
      aiScore: {
        totalScore: item.aiResult?.totalScore || 0,
        wiringScore: item.aiResult?.wiringScore || 0,
        codeScore: item.aiResult?.codeScore || 0,
        constraintScore: item.aiResult?.constraintScore || 0,
        passed: item.aiResult?.passed || false
      },
      aiErrors: [
        ...(item.aiResult?.wiringErrors || []).map(e => ({ ...e, category: 'wiring' })),
        ...(item.aiResult?.codeErrors || []).map(e => ({ ...e, category: 'code' })),
        ...(item.aiResult?.constraintErrors || []).map(e => ({ ...e, category: 'constraint' }))
      ],
      teacherReview: item.teacherReview,
      gradedAt: new Date().toISOString()
    };
  }

  /* ============ 本地持久化 ============ */
  _saveReports() {
    const reports = this.queue.map(item => this._buildReport(item));
    return this.storage.write(this.REPORT_KEY, reports);
  }
  loadReports() {
    const data = this.storage.read(this.REPORT_KEY);
    if (Array.isArray(data)) {
      this.queue = data.map(report => ({
        file: report.homeworkFile,
        homework: { student: report.student, templateTitle: report.questionTitle },
        aiResult: {
          totalScore: report.aiScore.totalScore,
          wiringScore: report.aiScore.wiringScore,
          codeScore: report.aiScore.codeScore,
          constraintScore: report.aiScore.constraintScore,
          passed: report.aiScore.passed,
          wiringErrors: report.aiErrors.filter(e => e.category === 'wiring'),
          codeErrors: report.aiErrors.filter(e => e.category === 'code'),
          constraintErrors: report.aiErrors.filter(e => e.category === 'constraint')
        },
        questionId: report.questionId,
        questionTitle: report.questionTitle,
        teacherReview: report.teacherReview
      }));
    }
  }

  /* ============ 队列管理 ============ */
  clearQueue() { this.queue = []; this.currentIndex = -1; }
  getQueue() { return this.queue; }
  getByIndex(index) { return this.queue[index]; }
}

// 暴露到全局
window.GradingEngine = GradingEngine;
