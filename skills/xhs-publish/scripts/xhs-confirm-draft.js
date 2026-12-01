// 在草稿箱的“图文笔记”标签中核对指定标题。只读页面，不编辑、不发布。
const path = require('path');
const { sleep, fail } = require('./xhs-common');

const TITLE = process.env.TITLE;
const DRY_RUN = process.env.DRY_RUN === '1';

async function clickText(page, matcher, label) {
  const clicked = await page.evaluate(({ source, flags }) => {
    const regex = new RegExp(source, flags);
    const candidates = Array.from(document.querySelectorAll('div, span, button, a')).filter(el => {
      const text = (el.innerText || '').trim().replace(/\s+/g, '');
      return regex.test(text) && text.length < 20 && el.offsetParent !== null;
    });
    candidates.sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width);
    const el = candidates[0];
    if (!el) return false;
    el.click();
    return true;
  }, { source: matcher.source, flags: matcher.flags });
  if (!clicked) fail('找不到' + label);
}

(async () => {
  if (!TITLE) fail('请设置要核对的 TITLE');
  if (DRY_RUN) {
    console.log('DRY_RUN=1：未连接 Chrome。将打开新标签 → 草稿箱 → 图文笔记，并精确核对标题：' + TITLE);
    return;
  }
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', protocolTimeout: 120000 });
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto('https://creator.xiaohongshu.com/publish/publish?source=image-draft-check', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await sleep(5000);
    await clickText(page, /^草稿箱/, '草稿箱入口');
    await sleep(1800);
    await clickText(page, /^图文笔记$/, '“图文笔记”标签');
    await sleep(1500);
    const drafts = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('.draft-item'));
      const source = cards.length ? cards : Array.from(document.querySelectorAll('div')).filter(el =>
        /保存于\d{4}-\d{2}-\d{2}/.test((el.innerText || '').replace(/\s+/g, '')) && (el.innerText || '').length < 300);
      const unique = new Set();
      return source.map(card => {
        const raw = (card.innerText || '').replace(/\s+/g, ' ').trim();
        const saveAt = (raw.match(/保存于\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/) || [])[1] || '';
        const title = raw.replace(/图文笔记/g, '').replace(/保存于[\s\S]*$/, '').replace(/(编辑|删除)/g, '').trim();
        return { title, saveAt, raw };
      }).filter(item => item.raw && !unique.has(item.raw) && unique.add(item.raw));
    });
    console.log('图文草稿数:', drafts.length);
    drafts.forEach((draft, index) => console.log(`${String(index + 1).padStart(2)} | ${draft.saveAt || '-'} | ${draft.title}`));
    if (!drafts.some(draft => draft.raw.includes(TITLE))) fail('草稿箱图文笔记中未找到目标标题: ' + TITLE);
    console.log('✅ 已在图文草稿箱核对到:', TITLE);
  } finally {
    await page.close().catch(() => {});
    browser.disconnect();
  }
})().catch(error => { console.error('FATAL: ' + error.message); process.exit(1); });
