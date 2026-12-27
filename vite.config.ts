import { existsSync, statSync, createReadStream } from 'node:fs';
import { resolve, extname, sep } from 'path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// dev / preview 环境下通过 /fonts/* 虚拟路径提供 src/fonts 内的字体文件。
// 打包后的 Electron 应用走 resources/fonts（由 utils/fontFace.ts 的 electron-prod 分支处理），
// 此中间件仅在 vite dev / preview 服务器生效，不参与 build，因此不会增大打包体积。
function createFontsMiddleware() {
  const fontsRoot = resolve(__dirname, 'src/fonts');
  return (req, res, next) => {
    const rel = (req.url || '').split('?')[0].replace(/^\/+/, '');
    const filePath = resolve(fontsRoot, rel);
    const withinRoot = filePath === fontsRoot || filePath.startsWith(fontsRoot + sep);
    if (!withinRoot || !existsSync(filePath) || !statSync(filePath).isFile()) {
      next();
      return;
    }
    const mimeByExt: Record<string, string> = {
      '.woff2': 'font/woff2',
      '.ttf': 'font/ttf',
      '.md': 'text/markdown; charset=utf-8',
    };
    res.setHeader(
      'Content-Type',
      mimeByExt[extname(filePath).toLowerCase()] || 'application/octet-stream',
    );
    res.setHeader('Access-Control-Allow-Origin', '*');
    createReadStream(filePath).pipe(res);
  };
}

export default defineConfig({
  base: './',
  define: {
    __FONTS_DIR__: JSON.stringify(resolve(__dirname, 'src/fonts')),
  },
  plugins: [
    react(),
    {
      name: 'serve-fonts',
      configureServer(server) {
        server.middlewares.use('/fonts', createFontsMiddleware());
      },
      configurePreviewServer(server) {
        server.middlewares.use('/fonts', createFontsMiddleware());
      },
    },
    {
      name: 'fix-crossorigin',
      generateBundle(
        _options: unknown,
        bundle: { [fileName: string]: { type: string; source: string | Uint8Array } },
      ) {
        const htmlFile = bundle['index.html'];
        if (htmlFile && htmlFile.type === 'asset') {
          // 更加健壮的替换逻辑，匹配 crossorigin, crossorigin="", crossorigin='anonymous' 等
          htmlFile.source = (htmlFile.source as string).replace(
            /crossorigin(="[^"]*"|='[^']*'|(?!\s*>))?/g,
            'crossorigin="anonymous"',
          );
        }
      },
    },
  ],
  root: resolve(__dirname, 'src/renderer'),
  build: {
    outDir: resolve(__dirname, 'dist/renderer'),
    emptyOutDir: true,
    target: 'es2022',
    minify: 'oxc',
    chunkSizeWarningLimit: 600,
    cssMinify: true,
    rolldownOptions: {
      output: {
        manualChunks(id) {
          // React 生态
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/'))
            return 'vendor-react';
          // Markdown 处理（独立 chunk，降低单 chunk 体积）
          if (id.includes('node_modules/markdown-it/')) return 'vendor-markdown';
          // 代码高亮（highlight.js 约 800kB+，独立 chunk）
          if (id.includes('node_modules/highlight.js/')) return 'vendor-highlightjs';
          // 基础工具库（体积小，合并 chunk）
          if (id.includes('node_modules/dompurify/') || id.includes('node_modules/zustand/'))
            return 'vendor-utils';
          // MathJax（数学公式渲染，内部使用 new Function()/eval，存在 CSP 安全风险）
          // 已知风险：mathjax 使用 new Function() 动态编译 TeX 表达式，在严格 CSP 环境下需要 unsafe-eval
          // 缓解措施：用户输入经 DOMPurify 净化，Electron 环境通过 CSP 白名单控制
          if (id.includes('node_modules/mathjax/')) return 'vendor-mathjax';
          // Mermaid 13（核心与全部图表插件位于 mermaid 与 @mermaid-js/*，按需加载）
          if (id.includes('node_modules/mermaid/') || id.includes('node_modules/@mermaid-js/'))
            return 'vendor-mermaid';
          // Paged.js（分页排版引擎）
          if (id.includes('node_modules/pagedjs/')) return 'vendor-pagedjs';
        },
        // 字体不再走打包链（运行时由 utils/fontFace.ts 从 resources/fonts 加载），
        // 因此不存在字体类资源，统一使用带 hash 的普通资源命名。
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
    // 启用 sourcemap 排除（生产环境不需要）
    sourcemap: false,
  },
  resolve: {
    conditions: ['browser', 'import', 'module', 'default'],
  },
  assetsInclude: ['**/*.ttf', '**/*.woff', '**/*.woff2'],
  // preview 使用项目根目录作为根目录，但需要手动切换到 dist/renderer
  preview: {
    port: 4173,
  },
});
