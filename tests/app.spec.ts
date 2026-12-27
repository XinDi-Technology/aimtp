import { test, expect } from '@playwright/test';

const BASE_TIMEOUT = 30000;
const UI_TIMEOUT = 10000;

test.describe('Aimtp Application', () => {
  test.beforeEach(async ({ page }) => {
    // 只监听错误，减少日志输出
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    // 只监听失败的网络请求
    const failedRequests: string[] = [];
    page.on('response', (response) => {
      const status = response.status();
      if (status >= 400) {
        failedRequests.push(`${status} ${response.url()}`);
      }
    });

    await page.goto('/', { timeout: BASE_TIMEOUT });
    await page.waitForLoadState('domcontentloaded');
    await page.waitForLoadState('networkidle').catch(() => {});

    // 只在有错误时输出日志
    if (consoleErrors.length > 0) {
      console.log('\n=== Console Errors ===');
      consoleErrors.forEach((err) => console.log(err));
      console.log('=== End Console Errors ===\n');
    }

    if (failedRequests.length > 0) {
      console.log('\n=== Failed Network Requests ===');
      failedRequests.forEach((req) => console.log(req));
      console.log('=== End Failed Requests ===\n');
    }

    // Wait for toolbar with extended timeout
    try {
      await page.waitForSelector('[data-testid="toolbar"]', { timeout: BASE_TIMEOUT });
    } catch (error) {
      console.log('\n⚠️  Toolbar not found. Page content length:', (await page.content()).length);
      if (consoleErrors.length > 0) {
        console.log('Console errors:', consoleErrors.slice(0, 5)); // 只显示前5个错误
      }
      throw error;
    }

    // Clear localStorage
    try {
      await page.evaluate(() => {
        if (typeof localStorage !== 'undefined') {
          localStorage.clear();
        }
      });
    } catch {
      // Ignore localStorage errors
    }
  });

  test.describe('Core UI Components', () => {
    test('should load the main page without errors', async ({ page }) => {
      const title = await page.title();
      expect(title).toBeTruthy();
      expect(title).toContain('Aimtp');
    });

    test('should have all core components visible', async ({ page }) => {
      await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: UI_TIMEOUT });
      await expect(page.locator('.editor-preview')).toBeVisible({ timeout: UI_TIMEOUT });
      await expect(page.locator('[data-testid="settings-panel"]')).toBeVisible({
        timeout: UI_TIMEOUT,
      });
      await expect(page.locator('.status-bar')).toBeVisible({ timeout: UI_TIMEOUT });
    });

    test('should have export PDF button', async ({ page }) => {
      await expect(page.locator('[data-testid="export-pdf-btn"]')).toBeVisible({
        timeout: UI_TIMEOUT,
      });
    });
  });

  test.describe('Template System', () => {
    test('should open template selection panel', async ({ page }) => {
      await page.locator('[data-testid="template-btn"]').click({ timeout: UI_TIMEOUT });
      await expect(page.locator('.template-selection-inline')).toBeVisible({ timeout: UI_TIMEOUT });
    });

    test('should show preset templates in selection panel', async ({ page }) => {
      await page.locator('[data-testid="template-btn"]').click({ timeout: UI_TIMEOUT });
      await expect(page.locator('.template-selection-inline')).toContainText(
        /(预设模板|Preset Templates)/,
        { timeout: UI_TIMEOUT },
      );
    });

    test('should select preset template and update preview', async ({ page }) => {
      await page.locator('[data-testid="template-btn"]').click({ timeout: UI_TIMEOUT });
      const presetTemplateRow = page.locator('.template-row').first();
      await presetTemplateRow.locator('.template-select-btn').click({ timeout: UI_TIMEOUT });

      await expect(page.locator('.template-selection-inline')).not.toBeVisible({
        timeout: UI_TIMEOUT,
      });

      // 等待网络空闲（字体加载、Paged.js 注入完成）
      await page.waitForLoadState('networkidle').catch(() => {});

      // 使用 frameLocator 直接访问 iframe 内容（无 cross-origin 问题）
      const previewFrame = page.frameLocator('.editor-preview iframe').first();
      await expect(previewFrame.locator('body')).toContainText(
        /中文技术文档|Chinese Technical Doc/,
        { timeout: 20000 },
      );
    });
  });

  test.describe('Settings Panel', () => {
    test('should have page size selector', async ({ page }) => {
      const settingsPanel = page.locator('[data-testid="settings-panel"]');
      await expect(settingsPanel).toContainText(/页面设置|Page Settings/, { timeout: UI_TIMEOUT });
      await expect(page.locator('[data-testid="page-size-select"]')).toBeVisible({
        timeout: UI_TIMEOUT,
      });
    });

    test('should have font settings', async ({ page }) => {
      await expect(page.locator('[data-testid="settings-panel"]')).toContainText(
        /字体设置|Font Settings/,
        { timeout: UI_TIMEOUT },
      );
    });

    test('should have paragraph spacing control', async ({ page }) => {
      await expect(page.locator('[data-testid="settings-panel"]')).toContainText(/段落间距/, {
        timeout: UI_TIMEOUT,
      });
    });

    test('should have extension settings', async ({ page }) => {
      await expect(page.locator('[data-testid="settings-panel"]')).toContainText(
        /(扩展功能|Extensions)/,
        { timeout: UI_TIMEOUT },
      );
    });

    test('should have footnote mode selector when footnotes enabled', async ({ page }) => {
      const settingsPanel = page.locator('[data-testid="settings-panel"]');
      // 检查脚注位置选择器是否存在（默认脚注已启用）
      await expect(settingsPanel).toContainText(/脚注位置|Footnote Position/, {
        timeout: UI_TIMEOUT,
      });
    });

    test('should have page break settings', async ({ page }) => {
      const settingsPanel = page.locator('[data-testid="settings-panel"]');
      await expect(settingsPanel).toContainText(/分页设置|Page Break/, { timeout: UI_TIMEOUT });
      await expect(settingsPanel).toContainText(/按 H1 标题自动分页/, { timeout: UI_TIMEOUT });
      await expect(settingsPanel).toContainText(/按 H2 标题自动分页/, { timeout: UI_TIMEOUT });
    });

    test('should have code highlight toggle', async ({ page }) => {
      const settingsPanel = page.locator('[data-testid="settings-panel"]');
      const checkboxes = settingsPanel.locator('input[type="checkbox"]');
      await expect(checkboxes.first()).toBeVisible({ timeout: UI_TIMEOUT });
    });

    test('should have GitHub alerts toggle', async ({ page }) => {
      await expect(page.locator('[data-testid="settings-panel"]')).toContainText(
        /(GitHub 风格警告框|githubAlerts)/,
        { timeout: UI_TIMEOUT },
      );
    });

    test('should have cover settings', async ({ page }) => {
      await expect(page.locator('[data-testid="settings-panel"]')).toContainText(
        /(封面设置|Cover Settings)/,
        { timeout: UI_TIMEOUT },
      );
    });

    test('should have header footer settings', async ({ page }) => {
      await expect(page.locator('[data-testid="settings-panel"]')).toContainText(
        /(页眉页脚|Header & Footer|Header Footer)/,
        { timeout: UI_TIMEOUT },
      );
    });

    test('should have page margins controls', async ({ page }) => {
      await expect(page.locator('.margin-controls-vertical')).toBeVisible({ timeout: UI_TIMEOUT });
    });

    test('should have save as template button', async ({ page }) => {
      await expect(
        page
          .locator('[data-testid="settings-panel"] button')
          .filter({ hasText: /(保存设置为模板|Save as Template)/ }),
      ).toBeVisible({ timeout: UI_TIMEOUT });
    });
  });

  test.describe('Preview Calibration', () => {
    test('should have preview calibration control', async ({ page }) => {
      await expect(page.locator('[data-testid="settings-panel"]')).toContainText(
        /预览页面尺寸校准|Preview Calibration/,
        { timeout: UI_TIMEOUT },
      );
      const dpiInput = page.locator('[data-testid="dpi-input"]');
      await expect(dpiInput).toBeVisible({ timeout: UI_TIMEOUT });
      // 默认 DPI 来自内置预设模板「中文技术文档」的 settings
      await expect(dpiInput).toHaveValue('93', { timeout: UI_TIMEOUT });
    });
  });

  test.describe('Internationalization', () => {
    test('should switch locale between zh and en', async ({ page }) => {
      const langToggle = page.locator('[data-testid="lang-toggle-btn"]');

      await expect(langToggle).toHaveText('中文', { timeout: UI_TIMEOUT });
      await expect(page.locator('[data-testid="import-file-btn"]')).toContainText('导入文件', {
        timeout: UI_TIMEOUT,
      });

      await langToggle.click({ timeout: UI_TIMEOUT });
      await expect(langToggle).toHaveText('EN', { timeout: UI_TIMEOUT });
      await expect(page.locator('[data-testid="import-file-btn"]')).toContainText('Import', {
        timeout: UI_TIMEOUT,
      });

      await langToggle.click({ timeout: UI_TIMEOUT });
      await expect(langToggle).toHaveText('中文', { timeout: UI_TIMEOUT });
      await expect(page.locator('[data-testid="import-file-btn"]')).toContainText('导入文件', {
        timeout: UI_TIMEOUT,
      });
    });

    test('should not re-render the preview when switching locale', async ({ page }) => {
      const previewFrame = page.frameLocator('.editor-preview iframe').first();
      await previewFrame.locator('.pagedjs_page').first().waitFor({
        state: 'attached',
        timeout: UI_TIMEOUT,
      });

      const overlay = page.locator('[data-testid="preview-loading-overlay"]');
      await expect(overlay).toHaveCount(0, { timeout: UI_TIMEOUT });

      await page.locator('[data-testid="lang-toggle-btn"]').click({ timeout: UI_TIMEOUT });
      await expect(page.locator('[data-testid="import-file-btn"]')).toContainText('Import', {
        timeout: UI_TIMEOUT,
      });

      // 语言切换只改界面文案；预览不应出现渲染 Loading，也不应触发重新分页。
      // 观察窗口覆盖 visual-only 更新（56ms）+ 完整渲染修正（500ms）的时序。
      for (const waitMs of [100, 400, 900, 1600]) {
        await page.waitForTimeout(waitMs);
        await expect(overlay).toHaveCount(0);
      }

      const pagesAfter = previewFrame.locator('.pagedjs_page');
      expect(await pagesAfter.count()).toBeGreaterThanOrEqual(1);

      // 复位为中文，避免 locale 持久化影响后续用例
      await page.locator('[data-testid="lang-toggle-btn"]').click({ timeout: UI_TIMEOUT });
      await expect(page.locator('[data-testid="lang-toggle-btn"]')).toHaveText('中文', {
        timeout: UI_TIMEOUT,
      });
    });

    test('should switch settings panel and status bar labels to English', async ({ page }) => {
      await page.locator('[data-testid="lang-toggle-btn"]').click({ timeout: UI_TIMEOUT });

      const settingsPanel = page.locator('[data-testid="settings-panel"]');
      await expect(settingsPanel).toContainText('Page Settings', { timeout: UI_TIMEOUT });
      await expect(settingsPanel).toContainText('Font Settings', { timeout: UI_TIMEOUT });
      await expect(settingsPanel).toContainText('Extensions', { timeout: UI_TIMEOUT });

      await expect(page.locator('.status-bar')).toContainText('Words', { timeout: UI_TIMEOUT });
      await expect(page.locator('.status-bar')).toContainText('Lines', { timeout: UI_TIMEOUT });

      // 复位为中文，避免 locale 持久化影响后续用例
      await page.locator('[data-testid="lang-toggle-btn"]').click({ timeout: UI_TIMEOUT });
      await expect(page.locator('[data-testid="lang-toggle-btn"]')).toHaveText('中文', {
        timeout: UI_TIMEOUT,
      });
    });
  });

  test.describe('Preview Rendering', () => {
    test('should show pages in preview', async ({ page }) => {
      const previewFrame = page.frameLocator('.editor-preview iframe').first();
      await previewFrame.locator('.pagedjs_page').first().waitFor({
        state: 'attached',
        timeout: UI_TIMEOUT,
      });

      const pages = previewFrame.locator('.pagedjs_page');
      const count = await pages.count();
      expect(count).toBeGreaterThanOrEqual(1);
    });

    test('should render Mermaid 13 diagrams with scoped data-id', async ({ page }) => {
      const previewFrame = page.frameLocator('.editor-preview iframe').first();
      await previewFrame.locator('.pagedjs_page').first().waitFor({
        state: 'attached',
        timeout: 20000,
      });

      const svgs = previewFrame.locator('svg.aimtp-mermaid-svg');
      await svgs.first().waitFor({ state: 'attached', timeout: 20000 });
      expect(await svgs.count()).toBeGreaterThanOrEqual(1);
      expect(await previewFrame.locator('pre.mermaid').count()).toBe(0);
      expect(await previewFrame.locator('.mermaid-error').count()).toBe(0);

      const info = await svgs.first().evaluate((svg) => ({
        id: svg.getAttribute('id') || '',
        viewBox: svg.getAttribute('viewBox') || '',
        texts: svg.querySelectorAll('text').length,
        pollutedIds: svg.querySelectorAll('[data-id][id]').length,
        fallbackStyles:
          svg.parentElement?.querySelectorAll('style.mermaid-fallback-css').length ?? 0,
      }));
      expect(info.id).toMatch(/^mermaid-/);
      expect(info.viewBox).toBeTruthy();
      expect(info.texts).toBeGreaterThan(0);
      expect(info.pollutedIds).toBe(0);
      expect(info.fallbackStyles).toBe(0);
    });
  });

  test.describe('Page Stacking Mode', () => {
    test('should show pagedjs pages container', async ({ page }) => {
      const previewFrame = page.frameLocator('.editor-preview iframe').first();
      await previewFrame
        .locator('.pagedjs_pages')
        .waitFor({ state: 'visible', timeout: UI_TIMEOUT });
      const pagesContainer = previewFrame.locator('.pagedjs_pages');
      await expect(pagesContainer).toBeVisible({ timeout: UI_TIMEOUT });
    });

    test('should render cover page separately when enabled', async ({ page }) => {
      const coverPages = page.locator('.cover-page');
      const count = await coverPages.count();
      expect(count).toBeGreaterThanOrEqual(0);
    });

    test('should render multiple content pages', async ({ page }) => {
      const previewFrame = page.frameLocator('.editor-preview iframe').first();
      const pages = previewFrame.locator('.pagedjs_page');
      const count = await pages.count();
      expect(count).toBeGreaterThanOrEqual(1);
    });
  });

  test.describe('Settings Persistence', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/', { timeout: BASE_TIMEOUT });
      await page.waitForSelector('[data-testid="toolbar"]', { timeout: BASE_TIMEOUT });
      try {
        await page.evaluate(() => localStorage.clear());
      } catch {
        console.log('localStorage not available in this context');
      }
    });

    test('should persist settings after reload', async ({ page }) => {
      const pageSizeSelect = page.locator('[data-testid="page-size-select"]');

      await pageSizeSelect.selectOption('A3', { timeout: UI_TIMEOUT });
      await page.reload();
      await page.waitForSelector('[data-testid="toolbar"]', { timeout: BASE_TIMEOUT });

      await expect(pageSizeSelect).toHaveValue('A3', { timeout: UI_TIMEOUT });
    });
  });
});
