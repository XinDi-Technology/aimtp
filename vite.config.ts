import {
  existsSync,
  statSync,
  createReadStream,
  mkdirSync,
  readdirSync,
  readFileSync,
  copyFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve, extname, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// 使用 import.meta.url 而非 __dirname，兼容 Vite 8 未来默认的原生配置加载器。
const __dirname = dirname(fileURLToPath(import.meta.url));
const NODE_MODULES = resolve(__dirname, 'node_modules');
const OUT_VENDOR_DIR = resolve(__dirname, 'dist/renderer/vendor');

const FONT_EXTENSIONS = ['mhchem', 'dsfont', 'bbm', 'bboldx'] as const;
const FONT_ASSET_SOURCES = [
  {
    name: 'mathjax-newcm-font',
    dir: resolve(NODE_MODULES, '@mathjax/mathjax-newcm-font/svg/dynamic'),
  },
  ...FONT_EXTENSIONS.map((ext) => ({
    name: `mathjax-${ext}-font-extension`,
    dir: resolve(NODE_MODULES, `@mathjax/mathjax-${ext}-font-extension/svg/dynamic`),
  })),
];

// dev / preview 环境下通过 /fonts/* 虚拟路径提供 src/fonts 内的字体文件。
// 打包后的 Electron 应用走 resources/fonts（由 utils/fontFace.ts 的 electron-prod 分支处理），
// 此中间件仅在 vite dev / preview 服务器生效，不参与 build，因此不会增大打包体积。
function createFontsMiddleware() {
  const fontsRoot = resolve(__dirname, 'src/fonts');
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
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
    createReadStream(filePath).on('error', () => {
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }).pipe(res);
  };
}

// dev / preview 环境下从 node_modules 提供 MathJax 4 本地动态字体分片，
// 与打包产物 dist/renderer/vendor/ 的路径完全对应，保证离线零外网。
function createMathJaxVendorMiddleware() {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rel = (req.url || '').split('?')[0].replace(/^\/+/, '');
    const match = /^vendor\/([a-z0-9-]+)\/svg\/dynamic\/([A-Za-z0-9_-]+\.js)$/.exec(rel);
    if (!match) {
      next();
      return;
    }
    const source = FONT_ASSET_SOURCES.find((s) => s.name === match[1]);
    if (!source) {
      next();
      return;
    }
    const filePath = resolve(source.dir, match[2]);
    if (
      !filePath.startsWith(source.dir + sep) ||
      !existsSync(filePath) ||
      !statSync(filePath).isFile()
    ) {
      next();
      return;
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    createReadStream(filePath).on('error', () => {
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }).pipe(res);
  };
}

// 构建期复制 MathJax 4.1.3 本地字体分片并生成版本清单，不依赖 npm 之外的构建工具。
function createMathJaxOfflineAssetsPlugin(): Plugin {
  return {
    name: 'mathjax-offline-assets',
    configureServer(server) {
      server.middlewares.use(createMathJaxVendorMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createMathJaxVendorMiddleware());
    },
    closeBundle() {
      const srcPkgPath = resolve(NODE_MODULES, '@mathjax/src/package.json');
      const version = existsSync(srcPkgPath)
        ? (JSON.parse(readFileSync(srcPkgPath, 'utf-8')) as { version: string }).version
        : 'unknown';
      const manifest: { version: string; packages: Record<string, { files: number }> } = {
        version,
        packages: {},
      };

      for (const source of FONT_ASSET_SOURCES) {
        if (!existsSync(source.dir)) continue;
        const targetDir = resolve(OUT_VENDOR_DIR, source.name, 'svg/dynamic');
        mkdirSync(targetDir, { recursive: true });
        const files = readdirSync(source.dir).filter((f) => f.endsWith('.js'));
        for (const file of files) {
          copyFileSync(resolve(source.dir, file), resolve(targetDir, file));
        }
        manifest.packages[source.name] = { files: files.length };
      }

      mkdirSync(OUT_VENDOR_DIR, { recursive: true });
      writeFileSync(
        resolve(OUT_VENDOR_DIR, 'mathjax-assets.json'),
        JSON.stringify(manifest, null, 2),
        'utf-8',
      );
    },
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
    createMathJaxOfflineAssetsPlugin(),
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
        // Vite 8 已弃用 manualChunks，改用 Rolldown codeSplitting.groups。
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/]react(?:-dom)?[\\/]/, priority: 20 },
            { name: 'vendor-markdown', test: /node_modules[\\/]markdown-it[\\/]/, priority: 20 },
            { name: 'vendor-highlightjs', test: /node_modules[\\/]highlight\.js[\\/]/, priority: 20 },
            {
              name: 'vendor-utils',
              test: /node_modules[\\/](?:dompurify|zustand)[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-mathjax',
              test: /node_modules[\\/](?:@mathjax[\\/]|mhchemparser[\\/])/,
              priority: 20,
            },
            {
              name: 'vendor-mermaid',
              test: /node_modules[\\/](?:mermaid|@mermaid-js[\\/])/,
              priority: 20,
            },
            { name: 'vendor-pagedjs', test: /node_modules[\\/]pagedjs[\\/]/, priority: 20 },
          ],
        },
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
    sourcemap: false,
  },
  resolve: {
    // 保留 Vite 8 默认 conditions（含 development|production），仅补齐 MathJax 私有子路径导入。
    alias: [
      {
        find: /^#mhchem\/(.*)$/,
        replacement: resolve(NODE_MODULES, 'mhchemparser/esm/$1'),
      },
    ],
  },
  assetsInclude: ['**/*.ttf', '**/*.woff', '**/*.woff2'],
  // preview 使用项目根目录作为根目录，但需要手动切换到 dist/renderer
  preview: {
    port: 4173,
  },
});
