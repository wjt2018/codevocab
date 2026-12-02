// 用 esbuild 把 src/extension.ts 和运行时依赖（ts-fsrs）打包成单文件 out/extension.js。
// 类型检查由 `tsc --noEmit` 单独做，这里只负责打包。
//
//   node scripts/esbuild.js               开发构建：带 sourcemap，不压缩
//   node scripts/esbuild.js --production  发布构建：压缩，不带 sourcemap
//   node scripts/esbuild.js --watch       监听文件变化，持续构建

const fs = require('fs');
const esbuild = require('esbuild');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/** 按固定格式打印错误和开始/结束标记，供 .vscode/tasks.json 里的问题匹配器识别 */
const problemReporter = {
  name: 'problem-reporter',
  setup(build) {
    build.onStart(() => {
      if (watch) console.log('[watch] build started');
    });
    build.onEnd((result) => {
      for (const { text, location } of result.errors) {
        console.error(`✘ [ERROR] ${text}`);
        if (location) console.error(`    ${location.file}:${location.line}:${location.column}:`);
      }
      if (watch) console.log('[watch] build finished');
    });
  },
};

async function main() {
  // 清掉 0.3.0 时 tsc 逐文件编译留下的 out/*.js，免得被打进插件包
  fs.rmSync('out', { recursive: true, force: true });
  const ctx = await esbuild.context({
    entryPoints: ['src/extension.ts'],
    bundle: true,
    outfile: 'out/extension.js',
    format: 'cjs',
    platform: 'node',
    // VS Code 1.85 自带 Node 18
    target: 'node18',
    // vscode 模块由宿主提供，不能打进包里
    external: ['vscode'],
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    logLevel: 'warning',
    plugins: [problemReporter],
  });
  if (watch) {
    await ctx.watch();
  } else {
    await ctx.rebuild();
    await ctx.dispose();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
