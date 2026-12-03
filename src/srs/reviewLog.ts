// 作答日志：每次听写作答追加一行 JSON 到 <globalStorageUri>/reviews-YYYY.jsonl，按年切分，只追加不修改。
// 用途：单词曲线上的历史点、易错词统计、快速阈值校准，以后训练 FSRS 个性化权重。不随 Settings Sync 同步。
// 这个文件不依赖 vscode 模块，目录由调用方传入。

import { promises as fs } from 'fs';
import * as path from 'path';
import type { Grade } from './scheduler';

/**
 * listen：听音写词；read：看中文写英文；choice：听音选义；
 * wordChoice：看英文选中文（听音选义在静音或没有英文语音时改出这个）；pronounce：选正确读音（0.6.0）
 */
export type QuestionKind = 'listen' | 'read' | 'choice' | 'wordChoice' | 'pronounce';

/** 一行日志：[时间戳, 单词, 题型, 评分, 用时毫秒, 提示档位, 用户答案] */
export type ReviewLogRow = [time: number, word: string, kind: QuestionKind, grade: Grade, elapsedMs: number, hintLevel: number, answer: string];

export function logFileName(time: number): string {
  return `reviews-${new Date(time).getFullYear()}.jsonl`;
}

const KINDS: readonly unknown[] = ['listen', 'read', 'choice', 'wordChoice', 'pronounce'];

/** 检查一行日志的格式；坏行（写到一半断电、手动改坏、导入的文件有问题）直接丢掉 */
export function isValidLogRow(row: unknown): row is ReviewLogRow {
  return (
    Array.isArray(row) &&
    row.length === 7 &&
    typeof row[0] === 'number' &&
    Number.isFinite(row[0]) &&
    typeof row[1] === 'string' &&
    KINDS.includes(row[2]) &&
    [1, 2, 3, 4].includes(row[3]) &&
    typeof row[4] === 'number' &&
    typeof row[5] === 'number' &&
    typeof row[6] === 'string'
  );
}

export class ReviewLog {
  /** 串行写入，保证行的顺序 */
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly dir: string) {}

  append(row: ReviewLogRow): Promise<void> {
    return this.appendMany([row]);
  }

  /**
   * 追加多行，按年份写到各自的文件里。导入学习记录时用：
   * 导入的旧记录会追加在文件末尾，所以文件里的行不保证按时间排序，读的人要自己排。
   */
  appendMany(rows: readonly ReviewLogRow[]): Promise<void> {
    const byFile = new Map<string, string>();
    for (const row of rows) {
      const file = path.join(this.dir, logFileName(row[0]));
      byFile.set(file, (byFile.get(file) ?? '') + JSON.stringify(row) + '\n');
    }
    this.writing = this.writing
      .catch(() => undefined)
      .then(async () => {
        if (!byFile.size) {
          return;
        }
        await fs.mkdir(this.dir, { recursive: true });
        for (const [file, text] of byFile) {
          await fs.appendFile(file, text, 'utf8');
        }
      });
    return this.writing;
  }

  /** 有日志的年份，从早到晚 */
  async years(): Promise<number[]> {
    await this.writing.catch(() => undefined);
    let names: string[];
    try {
      names = await fs.readdir(this.dir);
    } catch {
      return [];
    }
    return names
      .map((name) => /^reviews-(\d{4})\.jsonl$/.exec(name))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => Number(m[1]))
      .sort((a, b) => a - b);
  }

  /** 读出所有年份的日志，按时间排序 */
  async readAll(): Promise<ReviewLogRow[]> {
    const rows: ReviewLogRow[] = [];
    for (const year of await this.years()) {
      rows.push(...(await this.read(year)));
    }
    return rows.sort((a, b) => a[0] - b[0]);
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
        const row: unknown = JSON.parse(line);
        if (isValidLogRow(row)) {
          rows.push(row);
        }
      } catch {
        // 写到一半断电之类留下的坏行，跳过
      }
    }
    return rows;
  }
}
