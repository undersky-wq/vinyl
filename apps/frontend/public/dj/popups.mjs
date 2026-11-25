function wrapSelect(select){
  const picker=document.createElement('details');
  picker.className='dj-choice';
  const trigger=document.createElement('summary');
  const label=select.dataset.control==='loop-size'?'Длина лупа':'Привязка перемотки';
  trigger.setAttribute('aria-label',label);
  trigger.title=label;
  const menu=document.createElement('div');
  menu.className='dj-choice-menu';
  menu.setAttribute('role','group');
  menu.setAttribute('aria-label',label);
  const options=Array.from(select.options,option=>({value:option.value,label:option.textContent}));
  const buttons=options.map(option=>{
    const button=document.createElement('button');
    button.type='button';
    button.textContent=option.label;
    button.onclick=()=>{
      select.value=option.value;
      select.dispatchEvent(new Event('input',{bubbles:true}));
      select.dispatchEvent(new Event('change',{bubbles:true}));
      picker.open=false;
      trigger.focus();
    };
    menu.append(button);
    return button;
  });
  const sync=()=>{
    const option=options[select.selectedIndex];
    if(option&&trigger.dataset.value!==option.value){
      trigger.dataset.value=option.value;
      trigger.textContent=option.label;
    }
    trigger.tabIndex=select.disabled?-1:0;
    trigger.setAttribute('aria-disabled',String(select.disabled));
    if(select.disabled)picker.open=false;
    buttons.forEach((button,index)=>button.setAttribute('aria-pressed',String(index===select.selectedIndex)));
  };
  select.before(picker);
  select.hidden=true;
  picker.append(trigger,select,menu);
  trigger.onclick=event=>{if(select.disabled)event.preventDefault();};
  select.addEventListener('input',sync);
  select.addEventListener('change',sync);
  const observer=new MutationObserver(sync);
  observer.observe(select,{attributes:true,attributeFilter:['disabled']});
  picker.onkeydown=event=>{
    if(select.disabled||!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
    event.preventDefault();
    const focus=buttons.indexOf(event.target);
    const direction=event.key==='ArrowUp'?-1:1;
    const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:
      focus<0?select.selectedIndex:(focus+direction+buttons.length)%buttons.length;
    picker.open=true;
    buttons[next]?.focus();
  };
  sync();
  const position=()=>{
    if(!picker.open)return;
    const anchor=trigger.getBoundingClientRect();
    const viewport=window.visualViewport;
    const top=viewport?.offsetTop??0;
    const above=anchor.top-top-8;
    const below=top+(viewport?.height??window.innerHeight)-anchor.bottom-8;
    const fullHeight=menu.scrollHeight+menu.offsetHeight-menu.clientHeight;
    const openAbove=below<fullHeight&&above>below;
    menu.classList.toggle('opens-above',openAbove);
    menu.style.setProperty('--dj-choice-space',Math.max(0,openAbove?above:below)+'px');
  };
  return {picker,position,dispose:()=>observer.disconnect()};
}

export function installDjPopups(root){
  const controls=Array.from(root.querySelectorAll('[data-control=loop-size],[data-control=snap-size]'),wrapSelect);
  const popups=[...controls.map(({picker})=>picker),...root.querySelectorAll('.wave-track-tempo')];
  const listeners=new AbortController();
  const {signal}=listeners;
  for(const {picker,position} of controls)picker.addEventListener('toggle',position,{signal});
  window.addEventListener('resize',()=>{for(const {position} of controls)position();},{signal});
  for(const popup of popups){
    popup.addEventListener('toggle',()=>{
      if(popup.open)for(const other of popups)if(other!==popup)other.open=false;
    },{signal});
  }
  document.addEventListener('pointerdown',event=>{
    const path=event.composedPath();
    for(const popup of popups)if(popup.open&&!path.includes(popup))popup.open=false;
  },{signal,capture:true});
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.defaultPrevented)return;
    for(const popup of popups){
      if(!popup.open)continue;
      popup.open=false;
      if(event.composedPath().includes(popup))popup.querySelector('summary')?.focus();
    }
  },{signal});
  return ()=>{
    listeners.abort();
    for(const control of controls)control.dispose();
  };
}
