// 在已填好的小红书发布页点击“暂存离开”。只存草稿，红色发布按钮永不点击。
const fs = require('fs');
const path = require('path');
const { sleep, fail, closeBlockingModals, enableOriginalDeclaration, getSaveDraftTarget, clickSaveDraft } = require('./xhs-common');

const EP = process.env.EP || '?';
const TITLE = process.env.TITLE || '';
const SHOT = process.env.SHOT || path.join(__dirname, '..', '.artifacts');
const DRY_RUN = process.env.DRY_RUN === '1';
const SCAN_ONLY = process.env.DRY === '1'; // 兼容旧用法：连接浏览器、扫描按钮但不点击。

(async () => {
  if (DRY_RUN) {
    console.log('DRY_RUN=1：未连接 Chrome，未保存、未发布。');
    console.log('将执行：定位已填稿发布页 → 关闭安全弹窗 → 声明原创 → CDP 扫描白色暂存按钮 → 保存并确认离开编辑器。');
    if (TITLE) console.log('目标标题:', TITLE);
    return;
  }

  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', protocolTimeout: 120000 });
  try {
    const candidates = [];
    for (const page of await browser.pages()) {
      if (!page.url().includes('creator.xiaohongshu.com/publish')) continue;
      const state = await page.evaluate(() => ({
        title: (document.querySelector('input[placeholder*="填写标题"]') || {}).value || '',
        inEditor: !!document.querySelector('div.tiptap.ProseMirror[contenteditable="true"]')
      })).catch(() => null);
      if (state && state.title.trim() && state.inEditor) candidates.push({ page, ...state });
    }
    const selected = TITLE ? candidates.find(candidate => candidate.title === TITLE) : candidates[0];
    if (!selected) fail(TITLE ? '找不到标题完全匹配的发布页: ' + TITLE : '没有已填内容的发布页；请设置 TITLE 降低误操作风险');
    if (!TITLE && candidates.length > 1) fail('检测到多个已填发布页；请设置 TITLE 精确指定要保存的草稿');
    const page = selected.page;
    console.log('使用页面 | 标题:', selected.title);
    await page.bringToFront();
    await sleep(700);
    await closeBlockingModals(page);
    if (!(await enableOriginalDeclaration(page, { required: true }))) fail('原创声明未开启');
    const target = await getSaveDraftTarget(page);
    console.log('暂存点击位置:', target.x, target.y);
    if (SCAN_ONLY) { console.log('DRY=1：已扫描，未点击。'); return; }
    await clickSaveDraft(target);
    console.log('>>> 已点击 暂存离开');

    let saved = false;
    for (let attempt = 1; attempt <= 14; attempt++) {
      await sleep(2500);
      const state = await page.evaluate(() => ({
        toast: ((document.body.innerText || '').match(/[^\n]*(保存成功|已保存|草稿|存入)[^\n]*/g) || []).slice(0, 2).join(' | '),
        inEditor: !!document.querySelector('div.tiptap.ProseMirror[contenteditable="true"]')
      }));
      if (state.toast) console.log('提示:', state.toast.slice(0, 160));
      if (!state.inEditor) { saved = true; break; }
    }
    fs.mkdirSync(SHOT, { recursive: true });
    await page.screenshot({ path: path.join(SHOT, 'xhs-save-draft-done.png') });
    if (!saved) fail('仍在编辑器，未确认保存成功');
    console.log('✅ 草稿已保存并离开编辑器');
  } finally {
    browser.disconnect();
  }
})().catch(error => { console.error('FATAL ep' + EP + ': ' + error.message); process.exit(1); });
