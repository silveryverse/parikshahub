import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import jsQR from 'jsqr';
import {PNG} from 'pngjs';
const pdf=process.argv[2] ?? 'tmp/cards/sample.pdf',prefix=pdf.replace(/\.pdf$/,'')+'-rendered';
execFileSync('pdftoppm',['-scale-to','1400','-png','-singlefile',pdf,prefix],{stdio:'pipe'});
const image=PNG.sync.read(await readFile(prefix+'.png'));const left=Math.floor(image.width*30/595.28),top=Math.floor(image.height*310/841.89),width=Math.ceil(image.width*180/595.28),height=Math.ceil(image.height*210/841.89);const pixels=new Uint8ClampedArray(width*height*4);
for(let y=0;y<height;y++)for(let x=0;x<width;x++){const source=((top+y)*image.width+left+x)*4,target=(y*width+x)*4;pixels.set(image.data.subarray(source,source+4),target);}
const qr=jsQR(pixels,width,height,{inversionAttempts:'dontInvert'});assert.ok(qr,'Rendered PDF verification QR must decode');assert.match(qr.data,/^http[s]?:\/\/.+\/api\/cards\/verify\/[a-f0-9-]{36}$/);if(process.argv[3])assert.equal(qr.data,process.argv[3]);console.log('PASS rendered PDF QR',qr.data);
