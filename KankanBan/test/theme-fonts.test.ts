import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {compileTheme} from '../src/themes/compiler.ts';
import {MONO_FONT_FAMILY} from '../src/themes/font-stacks.ts';
import {parse} from 'postcss';
const decode=(value:string)=>{for(let i=0;i<8;i++){const next=decodeURIComponent(value);if(next===value)break;value=next;}return value;};

test('theme-directory font defaults precede selected CSS and user overrides, including no selected theme',async()=>{
 const files:Record<string,string>={
  'default-fonts.css':'@import "fonts/mono/font.css"; :root{--kkb-ui-family:ThemeUI;--md-font-family:ThemeBody;--md-heading-family:ThemeHeading;--md-mono-family:ThemeMono}',
  'fonts/mono/font.css':'@font-face{font-family:ThemeMono;src:url("regular.woff2")}',
  'fonts/mono/regular.woff2':'data:font/woff2;base64,YQ==',
  'forest/theme.css':':root{--md-mono-family:ForestMono}',
  'base.user.css':':root{--md-font-family:PersonalBody}',
  'forest/theme.user.css':':root{--md-mono-family:PersonalMono}',
 };
 const read=async(path:string)=>path in files?{kind:path.endsWith('.css')?'css':'asset',content:files[path]!}:null;
 const css=decode(await compileTheme('forest/theme.css',read));
 assert.match(css,/data:font\/woff2;base64,YQ==/);assert.ok(css.indexOf('ThemeMono')<css.indexOf('ForestMono'));assert.ok(css.indexOf('ForestMono')<css.indexOf('PersonalMono'));
 const defaults=decode(await compileTheme('',read));assert.match(defaults,/ThemeUI/);assert.match(defaults,/ThemeHeading/);assert.ok(defaults.indexOf('ThemeBody')<defaults.indexOf('PersonalBody'));
});

test('large font resources do not consume the separate CSS source budget',async()=>{
 const files:Record<string,string>={'theme.css':'@import "fonts.css"; @import "layout.css";','fonts.css':'@font-face{font-family:Large;src:url("large.woff2")}','layout.css':'p{font-family:Large}','large.woff2':'data:font/woff2;base64,'+'A'.repeat(3*1024*1024)};
 const css=await compileTheme('theme.css',async path=>path in files?{kind:path.endsWith('.css')?'css':'asset',content:files[path]!}:null);assert.ok(css.length>3*1024*1024);
});

test('repeated font references still count toward the total resource budget',async()=>{
 const resource='data:font/woff2;base64,'+'A'.repeat(7*1024*1024),css=Array.from({length:5},(_,i)=>`@font-face{font-family:Face${i};src:url("large.woff2")}`).join('');
 await assert.rejects(compileTheme('theme.css',async path=>path==='theme.css'?{kind:'css',content:css}:path==='large.woff2'?{kind:'asset',content:resource}:null),/大小限制/);
});

test('business components only request theme font roles, without a fixed branded font or bundled font URL',()=>{
 const read=(path:string)=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
 assert.equal(MONO_FONT_FAMILY,'monospace');
 assert.doesNotMatch(read('themes/fonts.css'),/@font-face|url\(|Maple Mono/);
 assert.doesNotMatch(read('webview/RichImageBody.tsx'),/Inter,|Segoe UI|Microsoft YaHei|Maple Mono/);
 for(const name of readdirSync(new URL('../src/webview/',import.meta.url)).filter(name=>name.endsWith('.css'))){
  const css=read('webview/'+name);assert.doesNotMatch(css,/Consolas|Cascadia|Segoe UI|Microsoft YaHei|Maple Mono|font-family\s*:\s*Inter\b/,name);
 }
});

test('LightMind maps its original font aliases to the common role variables throughout the theme',()=>{
 const css=readFileSync(new URL('../src/themes/lightmind.css',import.meta.url),'utf8');
 assert.match(css,/--kkb-ui-family:var\(--font-body\)/);assert.match(css,/--md-heading-family:var\(--font-heading\)/);
 parse(css).walkDecls('font-family',decl=>assert.match(decl.value,/^var\(--(?:kkb-ui|md-font|md-heading|md-mono)-family\)$/));
});
