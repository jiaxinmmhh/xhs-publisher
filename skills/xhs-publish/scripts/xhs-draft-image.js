// 上传图文并填稿到小红书编辑页。默认不保存、不发布；保存交给 xhs-save-draft.js。
const fs = require('fs');
const path = require('path');
const { sleep, fail, closeBlockingModals, enableOriginalDeclaration } = require('./xhs-common');
const { resolveImages, validateImageDraft } = require('./xhs-image-lib');

const COPY = process.env.COPY;
const TITLE = process.env.TITLE;
const SHOT = process.env.SHOT || path.join(__dirname, '..', '.artifacts');
const DRY_RUN = process.env.DRY_RUN === '1';
const EDITOR = 'div.tiptap.ProseMirror[contenteditable="true"]';

async function chooseImageTab(page) {
  const found = await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('div.creator-tab')).filter(tab =>
      (tab.textContent || '').replace(/\s+/g, '').includes('上传图文') && tab.offsetParent !== null);
    const tab = tabs.find(item => !/\bactive\b/.test(item.className)) || tabs[0];
    if (!tab) return false;
    if (!/\bactive\b/.test(tab.className)) tab.click();
    return true;
  });
  if (!found) fail('找不到“上传图文”标签页');
  await sleep(1000);
}

async function getBlankPublishPage(browser) {
  for (const page of await browser.pages()) {
    if (!page.url().includes('creator.xiaohongshu.com/publish/publish') || page.url().includes('published=true')) continue;
    const blank = await page.evaluate(() => !!document.querySelector('input.upload-input') &&
      !document.querySelector('input[placeholder*="填写标题"]')).catch(() => false);
    if (blank) { console.log('复用空白发布页'); return page; }
  }
  const page = await browser.newPage();
  await page.goto('https://creator.xiaohongshu.com/publish/publish?source=image-draft', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(5000);
  return page;
}

async function selectTopics(page, topics) {
  const result = [];
  for (const topic of topics) {
    const keyword = topic.slice(1);
    let selected = false;
    for (let attempt = 1; attempt <= 2 && !selected; attempt++) {
      await page.evaluate(({ editor, keyword }) => {
        const el = document.querySelector(editor);
        el.focus();
        document.execCommand('insertText', false, '  #' + keyword);
      }, { editor: EDITOR, keyword });
      await sleep(1600);
      const candidates = await page.evaluate(() => {
        const boxes = Array.from(document.querySelectorAll('.items')).filter(box => box.offsetParent !== null);
        const box = boxes[boxes.length - 1];
        return box ? Array.from(box.querySelectorAll('.item')).map(item => (item.querySelector('.name') || {}).innerText || '').map(name => name.trim()) : [];
      });
      const index = candidates.indexOf(topic);
      if (index < 0) fail('话题下拉没有精确项: ' + topic + '；候选: ' + candidates.join('、'));
      for (let i = 0; i < index; i++) { await page.keyboard.press('ArrowDown'); await sleep(120); }
      await page.keyboard.press('Enter');
      await sleep(900);
      const chipTopics = await page.evaluate(editor => Array.from(document.querySelectorAll(editor + ' a.tiptap-topic')).map(chip => {
        try { return JSON.parse(chip.getAttribute('data-topic')).name; } catch (_) { return ''; }
      }), EDITOR);
      selected = chipTopics.includes(keyword);
      if (!selected) {
        await page.keyboard.down('Meta'); await page.keyboard.press('KeyZ'); await page.keyboard.up('Meta');
        await sleep(400);
        await page.keyboard.down('Meta'); await page.keyboard.press('KeyZ'); await page.keyboard.up('Meta');
        await sleep(400);
      }
    }
    if (!selected) fail('话题未能点选为 chip: ' + topic);
    result.push(topic);
  }
  return result;
}

(async () => {
  const images = resolveImages({});
  const copy = validateImageDraft({ copyFile: COPY, titleExpected: TITLE, images });
  console.log(`图文草稿 | ${copy.title} | 正文 ${copy.body.length} 字 | 话题 ${copy.topics.length} | 图片 ${images.length} 张`);
  if (DRY_RUN) {
    console.log('DRY_RUN=1：未连接 Chrome，未上传、未保存、未发布。');
    console.log('将执行：打开或复用空白发布页 → 上传图文 → 填标题/正文 → 下拉精确点选话题 → 声明原创 → 校验。');
    console.log('图片:', images.join(' | '));
    return;
  }

  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', protocolTimeout: 300000 });
  try {
    const page = await getBlankPublishPage(browser);
    await page.bringToFront();
    await chooseImageTab(page);
    const inputOk = await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll('input.upload-input'));
      const image = inputs.find(input => /image|jpg|jpeg|png|webp/i.test(input.getAttribute('accept') || '')) || inputs[0];
      if (!image) return false;
      image.id = 'xhs-image-upload';
      return true;
    });
    const uploadInput = inputOk ? await page.$('#xhs-image-upload') : null;
    if (!uploadInput) fail('找不到图文上传 input');
    await uploadInput.uploadFile(...images);
    console.log('已选择图片，等待编辑器…');
    for (let attempt = 1; attempt <= 80; attempt++) {
      if (await page.$('input[placeholder*="填写标题"]')) break;
      if (attempt === 80) fail('上传图文超时');
      await sleep(1000);
    }

    await page.evaluate(title => {
      const input = document.querySelector('input[placeholder*="填写标题"]');
      input.focus();
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, title);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, copy.title);
    await page.evaluate(({ editor, body }) => {
      const el = document.querySelector(editor);
      el.focus();
      document.execCommand('selectAll', false, null);
      document.execCommand('delete', false, null);
      document.execCommand('insertText', false, body);
    }, { editor: EDITOR, body: copy.body });
    await sleep(900);
    await selectTopics(page, copy.topics);
    await closeBlockingModals(page);
    const original = await enableOriginalDeclaration(page, { required: true });
    const final = await page.evaluate(editor => ({
      title: (document.querySelector('input[placeholder*="填写标题"]') || {}).value || '',
      body: (document.querySelector(editor) || {}).innerText || '',
      topics: Array.from(document.querySelectorAll(editor + ' a.tiptap-topic')).map(chip => {
        try { return JSON.parse(chip.getAttribute('data-topic')).name; } catch (_) { return ''; }
      })
    }), EDITOR);
    if (final.title !== copy.title) fail('标题校验失败');
    if (!final.body.includes(copy.body.slice(0, Math.min(copy.body.length, 20)))) fail('正文校验失败');
    if (copy.topics.some(topic => !final.topics.includes(topic.slice(1)))) fail('话题 chip 校验失败: ' + JSON.stringify(final.topics));
    if (!original) fail('原创声明校验失败');
    fs.mkdirSync(SHOT, { recursive: true });
    await page.screenshot({ path: path.join(SHOT, 'xhs-image-draft-ready.png') });
    console.log('✅ 图文内容已就绪，未保存、未发布。下一步：TITLE=' + JSON.stringify(copy.title) + ' node xhs-save-draft.js');
  } finally {
    browser.disconnect();
  }
})().catch(error => { console.error('FATAL: ' + error.message); process.exit(1); });
