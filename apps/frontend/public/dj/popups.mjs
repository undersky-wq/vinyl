export function installDjPopups(root){
  const popups=root.querySelectorAll('.wave-track-tempo');
  const listeners=new AbortController();
  const {signal}=listeners;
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
  return ()=>listeners.abort();
}
