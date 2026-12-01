const fs = require('fs');
const path = require('path');
const { fail } = require('./xhs-common');

const HEAD = '(?:##\\s*标题|【标题】)';
const BODY = '(?:##\\s*正文|【正文】)';
const TAGS = '(?:##\\s*话题标签|【话题标签】)';
const imagePattern = /\.(png|jpe?g|webp)$/i;

function parseCopy(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const title = ((text.match(new RegExp(HEAD + '\\s*\\n([^\\n]+)')) || [])[1] || '').trim();
  const body = ((text.match(new RegExp(BODY + '\\s*\\n([\\s\\S]*?)\\n\\s*' + TAGS)) || [])[1] || '').trim();
  const tagBlock = ((text.match(new RegExp(TAGS + '\\s*\\n([\\s\\S]*)$')) || [])[1] || '');
  const topics = [...new Set(tagBlock.split(/[\s\n]+/).map(item => item.trim()).filter(item => /^#[^#\s]+$/.test(item)))];
  return { title, body, topics };
}

function resolveImages({ images = process.env.IMAGES, imagesDir = process.env.IMAGES_DIR }) {
  if (images && imagesDir) fail('IMAGES 与 IMAGES_DIR 只能设置一个');
  let files = [];
  if (images) files = images.split(/[\n,]/).map(item => item.trim()).filter(Boolean);
  else if (imagesDir) {
    if (!fs.existsSync(imagesDir) || !fs.statSync(imagesDir).isDirectory()) fail('图片目录不存在: ' + imagesDir);
    files = fs.readdirSync(imagesDir).filter(name => imagePattern.test(name)).sort((a, b) => a.localeCompare(b, 'zh-CN'))
      .map(name => path.join(imagesDir, name));
  } else fail('请设置 IMAGES（逗号分隔文件）或 IMAGES_DIR（图片目录）');
  return files.map(file => path.resolve(file));
}

function validateImageDraft({ copyFile, titleExpected, images }) {
  if (!copyFile || !fs.existsSync(copyFile)) fail('文案不存在: ' + copyFile);
  const copy = parseCopy(copyFile);
  if (!copy.title) fail('文案缺少【标题】或 ## 标题');
  if (!copy.body) fail('文案缺少【正文】或 ## 正文');
  if (!copy.topics.length) fail('文案缺少以 # 开头的话题标签');
  if ([...copy.title].length > 20) fail('标题超过 20 字: ' + [...copy.title].length);
  if (titleExpected && titleExpected !== copy.title) fail('TITLE 与文案标题不一致');
  if (!images.length || images.length > 9) fail('图文笔记图片数量必须为 1 到 9 张，当前: ' + images.length);
  images.forEach(file => {
    if (!imagePattern.test(file)) fail('不支持的图片格式: ' + file);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) fail('图片不存在: ' + file);
  });
  return copy;
}

module.exports = { parseCopy, resolveImages, validateImageDraft };
