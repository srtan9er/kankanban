import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const read = path => readFileSync(resolve(here, path), 'utf8').replace(/^\uFEFF/, '');
const reveal = 'node_modules/reveal.js/';
const img = path => 'data:image/' + path.split('.').pop() + ';base64,' + readFileSync(resolve(here,path),'base64');
const script = path => read(path).replace(/<\/script/gi, '<\\/script');
const addImages = html => html.replace(/src="(screens\/[a-z]+\.png|art\/[a-z]+\.webp)"/g, (_,path)=>'src="'+img(path)+'"');
const out = resolve(here, '..');
mkdirSync(out, {recursive:true});
const source = read('slides.html');
const sections = source.trim().split(/\r?\n\r?\n(?=<section )/);
const names = ['简介','为什么要做','具体介绍','实战应用'];
let chapter = 0;
const slides = sections.map(section => {
  const start = section.match(/data-chapter="(\d+)"/);
  if (start) chapter = Number(start[1]);
  if (!chapter || start) return section;
  const back = '<a class="jump" href="#/1" aria-label="返回目录"><span>0'+chapter+'</span>'+names[chapter-1]+'</a>';
  return section.replace(/^(<section [^>]+>)/, '$1\n  '+back);
}).join('\n\n');
const count = (slides.match(/<section /g)||[]).length;
const html = `<!DOCTYPE html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>KankanBan · ${count} 页版 · 人机交互系统课程设计</title>
<!-- reveal.js
${read(reveal+'LICENSE')}
-->
<style>${read(reveal+'dist/reveal.css')}</style>
<style>.reveal-viewport{background:var(--paper)}${read('theme.css')}</style>
</head><body>
<main class="reveal"><div class="slides">
${addImages(slides)}
</div></main>
<dialog id="preview" aria-label="查看截图"><img alt=""><button type="button">关闭</button></dialog>
<div id="pager" aria-hidden="true"></div>
<script>${script(reveal+'dist/reveal.js')}</script>
<script>${script('present.js')}</script>
</body></html>`;
writeFileSync(resolve(out,'KankanBan.html'), html);
const manuscript = sections.map((section, index) => {
  const [,title] = section.match(/data-title="([^"]+)"/);
  const [,notes] = section.match(/<aside class="notes">([\s\S]+?)<\/aside>/);
  const paragraphs = notes.trim().split(/\r?\n\s*\r?\n/).map(p =>
    p.startsWith('【') ? `<p class="cue">${p}</p>` : `<p>${p}</p>`);
  return `<section id="p${index+1}"><h2><a href="KankanBan.html#/${index}" target="_blank" rel="noopener">第 ${index+1} 页</a>${title}</h2>${paragraphs.join('\n')}</section>`;
}).join('\n');
writeFileSync(resolve(out,'演讲稿.html'), read('notes.html').replace('<!-- notes -->', () => manuscript));
console.log('KankanBan.html', count,'slides');
