const maxTagBytes=8*1024*1024;
const textEncodings=['windows-1252','utf-16le','utf-16be','utf-8'];
const ascii=new TextDecoder('windows-1252');

function readSize(bytes,offset,length,bits=8){
  let result=0;
  for(let i=offset;i<offset+length;i++){
    const byte=bytes[i];
    if(byte===undefined||byte>=2**bits)return -1;
    result=result*2**bits+byte;
  }
  return result;
}

function undoUnsync(bytes){
  const clean=new Uint8Array(bytes.length);
  let length=0;
  for(let i=0;i<bytes.length;i++){
    clean[length++]=bytes[i];
    if(bytes[i]===255&&bytes[i+1]===0)i++;
  }
  return clean.subarray(0,length);
}

function decodeText(bytes,encoding=0){
  const codec=textEncodings[encoding];
  if(!codec)return '';
  const text=bytes.subarray(0,4096);
  if(encoding===1&&text[0]===0xfe&&text[1]===0xff)encoding=2;
  return new TextDecoder(textEncodings[encoding]).decode(text).split('\0',1)[0].trim();
}

function pictureType(bytes){
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(bytes[0]===137&&ascii.decode(bytes.subarray(1,8))==='PNG\r\n\x1a\n')return 'image/png';
  if(/^GIF8[79]a$/.test(ascii.decode(bytes.subarray(0,6))))return 'image/gif';
  if(ascii.decode(bytes.subarray(0,4))==='RIFF'&&ascii.decode(bytes.subarray(8,12))==='WEBP')return 'image/webp';
}

function readPicture(bytes,version){
  const encoding=bytes[0];
  if(!textEncodings[encoding])return;
  const mimeEnd=version===2?4:bytes.indexOf(0,1);
  if(mimeEnd<0)return;
  if(ascii.decode(bytes.subarray(1,mimeEnd))==='-->')return;
  const typeIndex=mimeEnd+Number(version!==2);
  const width=encoding===1||encoding===2?2:1;
  for(let i=typeIndex+1;i+width<=bytes.length;i+=width){
    if(bytes[i]!==0||(width===2&&bytes[i+1]!==0))continue;
    const image=bytes.subarray(i+width);
    const type=pictureType(image);
    if(type)return {front:bytes[typeIndex]===3,blob:new Blob([image],{type})};
    break;
  }
}

function readFrames(bytes,version,flags){
  // v2.3 escapes the full tag; v2.4 escapes individual frame payloads.
  if(version<4&&(flags&0x80))bytes=undoUnsync(bytes);
  let offset=0;
  if(version>=3&&(flags&0x40)){
    const size=readSize(bytes,0,4,version===4?7:8);
    if(size<6)return {};
    offset=size+(version===3?4:0);
  }
  const idLength=version===2?3:4;
  const headerSize=version===2?6:10;
  const result={};
  let artwork;
  while(offset+headerSize<=bytes.length){
    const id=ascii.decode(bytes.subarray(offset,offset+idLength));
    if(!/^[A-Z0-9]+$/.test(id))break;
    const length=readSize(bytes,offset+idLength,idLength,version===4?7:8);
    const format=version===2?0:bytes[offset+9];
    const start=offset+headerSize;
    if(length<=0||start+length>bytes.length)break;
    offset=start+length;
    if(version===3&&(format&0xc0)||version===4&&(format&0x0c))continue;
    if(!['TIT2','TT2','TPE1','TP1','APIC','PIC'].includes(id))continue;
    let frame=bytes.subarray(start,offset);
    if(version===4&&((format&0x02)||(flags&0x80)))frame=undoUnsync(frame);
    if(version===3&&(format&0x20))frame=frame.subarray(1);
    if(version===4)frame=frame.subarray(Number(!!(format&0x40))+(format&0x01?4:0));
    if(id==='TIT2'||id==='TT2')result.title ||= decodeText(frame.subarray(1),frame[0]);
    else if(id==='TPE1'||id==='TP1')result.artist ||= decodeText(frame.subarray(1),frame[0]);
    else if(!artwork?.front){
      const picture=readPicture(frame,version);
      if(picture&&(!artwork||picture.front))artwork=picture;
    }
    if(result.title&&result.artist&&artwork?.front)break;
  }
  if(artwork)result.cover=artwork.blob;
  return result;
}

export async function readLocalTrackTags(file){
  const head=new Uint8Array(await file.slice(0,10).arrayBuffer());
  const version=head[3],flags=head[5];
  let tags={};
  if(head.length===10&&ascii.decode(head.subarray(0,3))==='ID3'&&[2,3,4].includes(version)&&!(version===2&&(flags&0x40))){
    const size=readSize(head,6,4,7);
    if(size>0){
      const bytes=new Uint8Array(await file.slice(10,10+Math.min(size,maxTagBytes)).arrayBuffer());
      tags=readFrames(bytes,version,flags);
    }
  }
  if((!tags.title||!tags.artist)&&file.size>=128){
    const tail=new Uint8Array(await file.slice(-128).arrayBuffer());
    if(ascii.decode(tail.subarray(0,3))==='TAG'){
      tags.title ||= decodeText(tail.subarray(3,33));
      tags.artist ||= decodeText(tail.subarray(33,63));
    }
  }
  return tags;
}
