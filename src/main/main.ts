import * as fs from 'fs';
import * as os from 'os';
import { join } from 'path';
import { app, BrowserWindow, ipcMain, dialog, shell, Menu } from 'electron';
import type { Locale } from '../shared/i18n';
import { logger } from './logger';
import { buildMenu } from './menu';
import {
  clearAllTemplates,
  ensureTemplatesDir,
  getTemplatesDir,
  listTemplates,
  removeTemplate,
  saveTemplate,
  type TemplateRecord,
} from './templateStore';

const isDev = process.env.NODE_ENV === 'development';

let mainWindow: BrowserWindow | null = null;

// 原生菜单当前使用的界面语言，随渲染层切换而更新
let currentLocale: Locale = 'zh';

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: 'Aimtp',
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  if (isDev) {
    await mainWindow.loadURL('http://localhost:5173');
  } else {
    await mainWindow.loadFile(join(app.getAppPath(), 'dist', 'renderer', 'index.html'));
  }

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
    logger.error('Window failed to load:', errorCode, errorDescription);
  });
}

/** 打开外部链接：失败时记录上下文，避免未处理的 Promise rejection */
function openExternalSafe(url: string): void {
  void shell.openExternal(url).catch((err) => {
    logger.error('Failed to open external URL:', url, err);
  });
}

ipcMain.handle('select-save-path', async () => {
  try {
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
      defaultPath: 'document.pdf',
    });
    if (result.canceled || !result.filePath) return null;
    return result.filePath;
  } catch (error) {
    logger.error('Error selecting save path:', error);
    throw error;
  }
});

ipcMain.handle('save-pdf-to-path', async (_, data: Uint8Array, filePath: string) => {
  try {
    if (!data || !filePath) throw new Error('Invalid data or file path');
    fs.writeFileSync(filePath, Buffer.from(data));
    return filePath;
  } catch (error) {
    logger.error('Error saving PDF:', error);
    // 只抛错误码，界面语言由渲染层翻译后再展示
    throw new Error('errors.fileWriteError', { cause: error });
  }
});

// 自定义模板：以 JSON 文件的形式存放在 userData/templates，
// 卸载程序不会删除该目录（deleteAppDataOnUninstall: false），重装后模板仍在。
ipcMain.handle('templates:list', () => listTemplates());

ipcMain.handle('templates:save', (_event, record: TemplateRecord) => saveTemplate(record));

ipcMain.handle('templates:remove', (_event, id: string) => removeTemplate(id));

ipcMain.handle('templates:clear', () => clearAllTemplates());

ipcMain.handle('templates:dir', () => getTemplatesDir());

ipcMain.handle('templates:openDir', async () => {
  await shell.openPath(ensureTemplatesDir());
});

// 渲染层切换界面语言时，重建原生菜单以匹配新的文案（文件/视图/帮助等）
ipcMain.on('app:locale-changed', (_event, locale: Locale) => {
  currentLocale = locale;
  Menu.setApplicationMenu(buildMenu(currentLocale, mainWindow));
});

// 读取内置「中文技术文档」MD（打包后位于 resourcesPath，开发期位于 src/assets）
function readDefaultDocContent(): string {
  const mdPath = app.isPackaged
    ? join(process.resourcesPath, 'zh-tech-doc.md')
    : join(app.getAppPath(), 'src/assets/zh-tech-doc.md');
  return fs.readFileSync(mdPath, 'utf-8');
}

// 渲染层请求以"类导入"方式打开内置「中文技术文档」：读取 MD 后推送到预览区
ipcMain.on('app:request-default-doc', () => {
  if (!mainWindow) return;
  try {
    const content = readDefaultDocContent();
    mainWindow.webContents.send('app:open-document', { content });
  } catch (err) {
    logger.error('Failed to read default doc:', err);
  }
});

function getPageDimensionsMm(size: string, landscape: boolean): { width: number; height: number } {
  let w: number, h: number;
  if (size === 'A3') {
    w = 297;
    h = 420;
  } else {
    w = 210;
    h = 297;
  }
  return landscape ? { width: h, height: w } : { width: w, height: h };
}

ipcMain.handle(
  'pdf:print-from-layout-html',
  async (
    _event,
    options: {
      layoutHtml: string;
      pageConfig: { size: string; orientation: string };
      metadata?: { title?: string; author?: string; subject?: string; keywords?: string[] };
    },
  ) => {
    let pdfWindow: BrowserWindow | null = null;
    let tmpFile = '';

    try {
      const pageSize = (options.pageConfig.size || 'A4') as 'A3' | 'A4';
      const isLandscape = options.pageConfig.orientation === 'landscape';
      const pageDims = getPageDimensionsMm(pageSize, isLandscape);
      const width = Math.round((pageDims.width * 96) / 25.4);
      const height = Math.round((pageDims.height * 96) / 25.4);

      pdfWindow = new BrowserWindow({
        width,
        height,
        show: false,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          webSecurity: false,
        },
      });

      // Use file:// URL instead of data:text/html so @font-face with file:///
      // paths can resolve correctly (data:text/html blocks cross-origin font loading)
      // webSecurity: false 允许临时 HTML 跨目录加载 woff2 字体文件
      tmpFile = join(os.tmpdir(), `aimtp-export-${Date.now()}.html`);
      fs.writeFileSync(tmpFile, options.layoutHtml, 'utf8');
      const tmpUrl = 'file:///' + tmpFile.replace(/\\/g, '/');

      await pdfWindow.loadURL(tmpUrl);

      await new Promise<void>((resolve) => {
        pdfWindow!.webContents.once('did-finish-load', () => resolve());
        setTimeout(resolve, 5000);
      });

      // 补充 margin box 可见性保障，确保页眉页脚在 print 上下文中正常显示
      await pdfWindow.webContents.insertCSS(`
      .pagedjs_margin,
      .pagedjs_margin-content {
        visibility: visible !important;
      }
      .aimtp-page-header,
      .aimtp-page-footer {
        position: static !important;
        visibility: visible !important;
        overflow: visible !important;
      }
      .pagedjs_margin-top-center,
      .pagedjs_margin-bottom-center,
      .pagedjs_margin-top-left,
      .pagedjs_margin-bottom-left,
      .pagedjs_margin-top-right,
      .pagedjs_margin-bottom-right {
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
      }
    `);

      await pdfWindow.webContents.executeJavaScript('document.fonts.ready');

      const pdfData = await pdfWindow.webContents.printToPDF({
        pageSize,
        landscape: isLandscape,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        printBackground: true,
        preferCSSPageSize: false,
      });

      // [PDF-METADATA] Chromium printToPDF only writes Title (taken from
      // document.title, which stays the app name) and does not support
      // Author/Subject/Keywords at all. Write the YAML Front Matter derived
      // document properties into the PDF Info dictionary via pdf-lib.
      let output: Uint8Array = pdfData;
      if (options.metadata) {
        try {
          const { PDFDocument } = await import('@cantoo/pdf-lib');
          const pdfDoc = await PDFDocument.load(pdfData);
          // Keep PDF 1.4: this fork preserves the original document header on save
          // (upstream pdf-lib forces %PDF-1.7), and Chromium printToPDF emits 1.4.
          // useObjectStreams must stay disabled: the default true would emit 1.5+
          // xref-stream structure that 1.4 readers cannot parse.
          const { title, author, subject, keywords } = options.metadata;
          if (title) pdfDoc.setTitle(title);
          if (author) pdfDoc.setAuthor(author);
          if (subject) pdfDoc.setSubject(subject);
          if (keywords?.length) pdfDoc.setKeywords(keywords);
          output = await pdfDoc.save({ useObjectStreams: false });
        } catch (metadataError) {
          logger.error('Failed to write PDF metadata:', metadataError);
        }
      }

      return output;
    } catch (error) {
      logger.error('Error in pdf:print-from-layout-html:', error);
      // 只抛错误码，界面语言由渲染层翻译后再展示
      throw new Error('errors.pdfGenerationError', { cause: error });
    } finally {
      if (pdfWindow && !pdfWindow.isDestroyed()) {
        pdfWindow.destroy();
      }
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        /* 临时文件清理失败可忽略 */
      }
    }
  },
);

app.on('web-contents-created', (event, contents) => {
  contents.on('will-navigate', (event, navigationUrl) => {
    const parsedUrl = new URL(navigationUrl);
    if (parsedUrl.origin !== 'http://localhost:5173' && !navigationUrl.startsWith('file://')) {
      event.preventDefault();
      openExternalSafe(navigationUrl);
    }
  });

  // will-frame-navigate 捕获 iframe 等子框架内的导航（will-navigate 仅对主框架生效）
  // 注意：Electron 回调签名为 (event, details)，preventDefault 在 event 上
  // Electron 44.5.1 的 d.ts 缺少该事件的重载（运行时 API 存在，见官方文档），故临时使用 @ts-expect-error
  contents.on(
    // @ts-expect-error 待 Electron 上游补齐类型后移除此指令
    'will-frame-navigate',
    (event: { preventDefault(): void }, details: { url: string }) => {
      const { url } = details;
      if (url.startsWith('http://localhost:5173') || url.startsWith('file://')) {
        return;
      }
      event.preventDefault();
      openExternalSafe(url);
    },
  );

  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://localhost:5173') || url.startsWith('file://')) {
      return { action: 'allow' };
    }
    openExternalSafe(url);
    return { action: 'deny' };
  });
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception in main process:', error);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled rejection in main process:', promise, reason);
});

app.commandLine.appendSwitch('disable-font-subsetting');

async function bootstrap(): Promise<void> {
  ensureTemplatesDir();
  await createWindow();
  Menu.setApplicationMenu(buildMenu(currentLocale, mainWindow));
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow().catch((err) => {
        logger.error('Failed to create window on activate:', err);
      });
    }
  });
}

app
  .whenReady()
  .then(bootstrap)
  .catch((err) => {
    logger.error('Startup failed:', err);
  });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
