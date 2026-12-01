// 小红书草稿脚本的公共安全与页面操作。所有脚本只可调用暂存按钮，绝不可调用发布按钮。
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const fail = message => { throw new Error('【中止】' + message); };

const markByText = (page, text, id) => page.evaluate(({ text: target, id: targetId }) => {
  const element = Array.from(document.querySelectorAll('button, div, span, a'))
    .find(el => (el.textContent || '').replace(/\s+/g, '').trim() === target &&
      el.children.length <= 2 && el.offsetParent !== null);
  if (!element) return false;
  element.scrollIntoView({ block: 'center' });
  element.id = targetId;
  return true;
}, { text, id });

async function closeBlockingModals(page) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const visible = await page.evaluate(() => !!document.querySelector('.d-modal-mask') ||
      Array.from(document.querySelectorAll('.d-modal')).some(el => el.offsetParent !== null));
    if (!visible) return;

    await page.keyboard.press('Escape').catch(() => {});
    await sleep(500);
    const action = await page.evaluate(() => {
      const activityTitle = Array.from(document.querySelectorAll('div, span, h2, h3')).find(el =>
        (el.innerText || '').trim() === '更多活动' && el.offsetParent !== null);
      const modal = Array.from(document.querySelectorAll('.d-modal')).find(el => el.offsetParent !== null) ||
        (activityTitle && activityTitle.closest('[class*=modal], [class*=dialog], [class*=drawer], [class*=popup]'));
      if (!modal) return 'escape';
      const close = modal.querySelector('[class*=close], .d-modal-close, [aria-label="关闭"]');
      if (close) { close.click(); return 'close'; }
      const safe = Array.from(modal.querySelectorAll('button')).find(button =>
        /^(取消|我知道了|关闭)$/.test((button.innerText || button.textContent || '').trim()));
      if (safe) { safe.click(); return 'safe-button'; }
      return 'no-safe-close';
    });
    console.log('关闭挡路弹窗:', action);
    await sleep(900);
  }

  const remains = await page.evaluate(() => !!document.querySelector('.d-modal-mask') ||
    Array.from(document.querySelectorAll('.d-modal')).some(el => el.offsetParent !== null));
  if (remains) fail('仍有挡路弹窗；不会点击“关联活动”、商品或发布，请人工关闭后重试');
}

async function enableOriginalDeclaration(page, { required = true } = {}) {
  const status = await page.evaluate(() => {
    const wrapper = document.querySelector('.original-wrapper');
    if (!wrapper) return { found: false, enabled: false };
    wrapper.scrollIntoView({ block: 'center' });
    const switcher = wrapper.querySelector('.d-switch-simulator');
    return { found: true, enabled: switcher ? !/unchecked/.test(switcher.className) : false };
  });
  if (!status.found) {
    if (required) fail('找不到原创声明控件');
    return false;
  }
  if (!status.enabled) {
    const hasSwitch = await page.evaluate(() => {
      const el = document.querySelector('.original-wrapper .d-switch');
      if (!el) return false;
      el.id = 'xhs-original-switch';
      return true;
    });
    if (!hasSwitch) fail('找不到原创声明开关');
    await page.click('#xhs-original-switch');
    await sleep(1200);
    const modal = await page.$('.d-modal');
    if (modal) {
      const hasCheckbox = await page.evaluate(() => {
        const el = document.querySelector('.d-modal .d-checkbox');
        if (!el) return false;
        el.id = 'xhs-original-checkbox';
        return true;
      });
      if (!hasCheckbox) fail('原创声明确认框缺少同意勾选项');
      await page.click('#xhs-original-checkbox');
      await sleep(300);
      if (!(await markByText(page, '声明原创', 'xhs-original-confirm'))) fail('找不到“声明原创”确认按钮');
      await page.click('#xhs-original-confirm');
      await sleep(1500);
    }
  }
  const enabled = await page.evaluate(() => {
    const el = document.querySelector('.original-wrapper .d-switch-simulator');
    return !!el && !/unchecked/.test(el.className);
  });
  if (!enabled && required) fail('原创声明未开启');
  return enabled;
}

async function getSaveDraftTarget(page) {
  const attrs = await page.evaluate(() => {
    const host = document.querySelector('xhs-publish-btn');
    if (!host) return null;
    const out = {};
    for (const attribute of host.attributes) out[attribute.name] = attribute.value;
    const rect = host.getBoundingClientRect();
    out._rect = { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) };
    return out;
  });
  console.log('按钮属性:', JSON.stringify(attrs));
  if (!attrs || attrs['is-save-draft'] !== 'true') fail('无可存草稿按钮');
  if ((attrs['save-text'] || '') !== '暂存离开') fail('保存按钮文案异常，拒绝操作: ' + (attrs['save-text'] || '空'));

  const cdp = await page.createCDPSession();
  await cdp.send('DOM.enable');
  await cdp.send('DOM.getDocument', { depth: 1, pierce: true });
  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const buttons = {};
  const y0 = Math.max(0, attrs._rect.y - 4);
  const y1 = Math.min(viewport.height - 2, attrs._rect.y + attrs._rect.h + 8);
  for (let y = y0; y <= y1; y += 4) {
    for (let x = 2; x < viewport.width - 2; x += 12) {
      try {
        const hit = await cdp.send('DOM.getNodeForLocation', { x, y, includeUserAgentShadowDOM: true });
        const node = (await cdp.send('DOM.describeNode', { nodeId: hit.nodeId, depth: 0, pierce: true })).node;
        if ((node.localName || '').toLowerCase() !== 'button') continue;
        const key = (node.attributes || []).join(' ');
        if (!/ce-btn/.test(key)) continue;
        if (!buttons[key]) buttons[key] = { xs: [], ys: [] };
        buttons[key].xs.push(x); buttons[key].ys.push(y);
      } catch (_) { /* 采样点可能落在页面边缘或短暂重绘，继续扫描。 */ }
    }
  }
  const list = Object.entries(buttons).map(([key, points]) => ({
    key,
    x1: Math.min(...points.xs), x2: Math.max(...points.xs),
    y1: Math.min(...points.ys), y2: Math.max(...points.ys),
    count: points.xs.length,
    red: /bg-red/.test(key)
  })).sort((a, b) => a.x1 - b.x1);
  console.log('扫描到 ce-btn:');
  list.forEach(button => console.log(`  x ${button.x1}~${button.x2} y ${button.y1}~${button.y2} 点${button.count} ${button.red ? '🔴发布（禁点）' : '⚪暂存离开'}`));
  const target = list.filter(button => !button.red && button.count >= 5).sort((a, b) => b.count - a.count)[0];
  if (!target) fail('未找到非红色的“暂存离开”按钮');
  if (target.red) fail('安全闸：选中了红色发布按钮，已中止');
  return { cdp, x: Math.round((target.x1 + target.x2) / 2), y: Math.round((target.y1 + target.y2) / 2) };
}

async function clickSaveDraft(target) {
  const { cdp, x, y } = target;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
  await sleep(250);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await sleep(100);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

module.exports = { sleep, fail, markByText, closeBlockingModals, enableOriginalDeclaration, getSaveDraftTarget, clickSaveDraft };
