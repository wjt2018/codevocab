// 作答日志：每次听写作答追加一行 JSON 到 <globalStorageUri>/reviews-YYYY.jsonl，按年切分，只追加不修改。
// 用途：单词曲线上的历史点、易错词统计、快速阈值校准，以后训练 FSRS 个性化权重。不随 Settings Sync 同步。
// 这个文件不依赖 vscode 模块，目录由调用方传入。

import { promises as fs } from 'fs';
import * as path from 'path';
import type { Grade } from './scheduler';

/** listen：听音写词；read：看中文写英文；choice：听音选义 */
export type QuestionKind = 'listen' | 'read' | 'choice';

/** 一行日志：[时间戳, 单词, 题型, 评分, 用时毫秒, 提示档位, 用户答案] */
export type ReviewLogRow = [time: number, word: string, kind: QuestionKind, grade: Grade, elapsedMs: number, hintLevel: number, answer: string];

export function logFileName(time: number): string {
  return `reviews-${new Date(time).getFullYear()}.jsonl`;
}

export class ReviewLog {
  /** 串行写入，保证行的顺序 */
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly dir: string) {}

  append(row: ReviewLogRow): Promise<void> {
    const file = path.join(this.dir, logFileName(row[0]));
    const line = JSON.stringify(row) + '\n';
    this.writing = this.writing
      .catch(() => undefined)
      .then(async () => {
        await fs.mkdir(this.dir, { recursive: true });
        await fs.appendFile(file, line, 'utf8');
      });
    return this.writing;
  }

  /** 读出某一年的日志；文件不存在时返回空数组，坏行跳过 */
  async read(year: number): Promise<ReviewLogRow[]> {
    await this.writing.catch(() => undefined);
    let text: string;
    try {
      text = await fs.readFile(path.join(this.dir, `reviews-${year}.jsonl`), 'utf8');
    } catch {
      return [];
    }
    const rows: ReviewLogRow[] = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) {
        continue;
      }
      try {
        const row = JSON.parse(line);
        if (Array.isArray(row) && row.length === 7 && typeof row[0] === 'number' && typeof row[1] === 'string') {
          rows.push(row as ReviewLogRow);
        }
      } catch {
        // 写到一半断电之类留下的坏行，跳过
      }
    }
    return rows;
  }
}
