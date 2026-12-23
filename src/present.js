const $ = sel => document.querySelector(sel);
const pages = [...document.querySelectorAll('.slides>section')];
const preview = $('#preview');
preview.querySelector('button').onclick = () => preview.close();
preview.onclick = e => { if (e.target === preview) preview.close(); };
const showImage = shot => {
  const zoom = preview.querySelector('img');
  zoom.alt = shot.alt;
  zoom.src = shot.src;
  zoom.onclick = () => preview.close();
  preview.showModal();
};


// A same-origin blank window works when the single HTML is opened directly from disk.
let speaker, timer, started;
const clock = () => {
  const seconds = Math.floor((Date.now()-started)/1000);
  return [Math.floor(seconds/60), seconds%60].map(x=>String(x).padStart(2,'0')).join('∶');
};
function updateNotes() {
  if (!speaker || speaker.closed) return;
  const page = Reveal.getCurrentSlide(), index = pages.indexOf(page);
  const view = speaker.document;
  view.querySelector('h2').textContent = (index+1)+' / '+pages.length+'　'+page.dataset.title;
  view.querySelector('article').textContent = page.querySelector('aside').textContent;
  view.querySelector('footer').textContent = pages[index+1] ? '下一页　'+pages[index+1].dataset.title : '最后一页';
}
function openNotes() {
  if (speaker && !speaker.closed) return speaker.focus();
  speaker = window.open('', 'KankanBanTalkNotes','width=820,height=730');
  if(!speaker) {alert('请允许此页面打开弹窗，再按 S 打开讲者备注。');return;}
  const doc = speaker.document;
  doc.open();
  doc.write(`<!doctype html><html lang="zh-CN"><title>KankanBan · 讲者备注</title><style>
  body{background:#c4d1ca;color:#072f36;font:22px/1.7 "Microsoft YaHei",sans-serif;margin:34px}
  h2{font-size:1.2em;color:#8b3416}article{white-space:pre-line;margin:1.4em 0}
  footer{color:#04595b;margin:1em 0}time{float:right;font:32px Consolas,monospace}
  button{font:inherit;color:inherit;background:none;border:1px solid #04595b;padding:5px 20px;cursor:pointer;margin-right:12px}
  </style><time></time><h2></h2><article></article><footer></footer><button>上一步</button><button>下一步</button><button>重新计时</button></html>`);
  doc.close();
  const [prev,next,restart] = doc.querySelectorAll('button');
  prev.onclick = () => Reveal.prev(); next.onclick = () => Reveal.next();
  restart.onclick = () => { started=Date.now(); };
  speaker.onkeydown = e => {
    if(e.key === 'ArrowRight' || e.key===' ') { e.preventDefault();Reveal.next(); }
    if(e.key === 'ArrowLeft') Reveal.prev();
  };
  started=Date.now();
  doc.querySelector('time').textContent=clock();
  clearInterval(timer);
  timer=setInterval(()=>{if (speaker.closed) clearInterval(timer);else doc.querySelector('time').textContent=clock();},500);
  updateNotes();
}
function update() {
  const page=Reveal.getCurrentSlide(), index=pages.indexOf(page)+1;
  $('#pager').textContent = page.classList.contains('harbor')||Reveal.isOverview() ? '' : index+' / '+pages.length;
  updateNotes();
}
if (new URLSearchParams(location.search).has('handout')) {
  document.documentElement.classList.add('print','print-pdf');
} else {
  pages.forEach(page => {
    const shot=page.querySelectorAll('.screen');
    shot.forEach(img=>img.onclick=()=>{if(!Reveal.isOverview())showImage(img);});
  });
  document.querySelectorAll('a[data-jump],a.jump').forEach(a=>{
    a.onclick=e=>{
      e.preventDefault();
      if (Reveal.isOverview()) return;
      const target=a.dataset.jump ? document.querySelector('[data-chapter="'+a.dataset.jump+'"]') : $('.index');
      Reveal.slide(pages.indexOf(target), 0, -1);
    };
  });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Diagram shapes use fixed CSS coordinates in the 1440 × 810 slide.
  // A hidden or scaled slide has no reliable viewport bounding box.
  function moveDiagram({previousSlide, currentSlide}) {
    const from = previousSlide?.querySelector('.map');
    const to = currentSlide.querySelector('.map');
    const moving = !!(from && to && !reduced && !Reveal.isOverview());
    $('.slides').classList.toggle('changing-map', moving);
    if (!moving) return;
    for (const node of to.querySelectorAll('[data-id]')) {
      node.getAnimations().forEach(animation => animation.cancel());
      const previous = from.querySelector('[data-id="' + node.dataset.id + '"]');
      let start = {opacity:0};
      if (previous) {
        const {left, top, width, transform, opacity} = getComputedStyle(previous);
        start = {left, top, width, transform, opacity};
      }
      node.animate([{...start, offset:0}, {offset:1}], {duration:680, easing:'ease-in-out'});
    }
    for (const text of currentSlide.querySelectorAll('h2,.caption')) {
      text.animate([{opacity:0},{opacity:1}], {duration:340});
    }
  }
  Reveal.initialize({width:1440,height:810,margin:0,minScale:.1,maxScale:4,center:false,controls:false,
    progress:false,hash:true,history:false,transition:reduced?'none':'fade',transitionSpeed:'fast',
    disableLayout:false,autoAnimate:false,
    keyboardCondition:()=>!document.querySelector('dialog[open]'),
    keyboard:{77:()=>Reveal.slide(1),83:openNotes,
      90:()=>{const img=[...Reveal.getCurrentSlide().querySelectorAll('.screen')].find(el=>getComputedStyle(el).visibility!=='hidden');if(img)showImage(img);}}
  }).then(update);
  Reveal.on('slidechanged',moveDiagram);
  Reveal.on('slidechanged',update);
  Reveal.on('overviewshown',update);
  Reveal.on('overviewhidden',update);
  window.addEventListener('pagehide',()=>{if(speaker&&!speaker.closed)speaker.close();});
}

if (!document.documentElement.classList.contains('print')) {
  for (const gallery of document.querySelectorAll('.gallery')) {
    const views = [...gallery.querySelectorAll('.views img')];
    const options = [...gallery.querySelectorAll('.picks button')];
    options.forEach((button,index) => {
      button.onclick=()=>{
        if (Reveal.isOverview()) return;
        views.forEach((view,i)=>{
          view.style.visibility=i===index?'visible':'hidden';
          options[i].setAttribute('aria-pressed',String(i===index));
        });
      };
    });
  }
  // Demonstrate the window suffix gesture using screenshots. No desktop APIs.
  const stack=$('.stack');
  const windows=[...stack.querySelectorAll('img')];
  let drag;
  function drop(){
    if(!drag)return;
    windows.forEach(el=>{el.classList.remove('moving');el.style.transform='';});
    if(stack.hasPointerCapture(drag.pointer))stack.releasePointerCapture(drag.pointer);
    drag=null;
  }
  stack.onpointerdown=e=>{
    if(e.button!==0||drag||Reveal.isOverview()||!windows.includes(e.target))return;
    e.preventDefault();
    stack.setPointerCapture(e.pointerId);
    drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,index:windows.indexOf(e.target)};
    windows.slice(drag.index).forEach(el=>el.classList.add('moving'));
  };
  stack.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    const scale=Reveal.getScale();
    const dx=Math.max(-128,Math.min(128,(e.clientX-drag.x)/scale));
    const dy=Math.max(-61,Math.min(61,(e.clientY-drag.y)/scale));
    for(const el of windows.slice(drag.index))el.style.transform='translate('+dx+'px,'+dy+'px)';
  };
  stack.onpointerup=stack.onlostpointercapture=stack.onpointercancel=drop;
  stack.addEventListener('touchstart',e=>e.stopPropagation(),{passive:true});
  window.addEventListener('blur',drop);
  Reveal.on('slidechanged',drop);
}
