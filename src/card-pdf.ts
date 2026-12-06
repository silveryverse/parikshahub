import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
export async function renderCard(input:{id:string;name:string;candidateId:string;centre:string;sitting:string;photo:Buffer;verificationUrl:string;issuedAt:Date}){
 const qr=QRCode.create(input.verificationUrl,{errorCorrectionLevel:'M'});
 const doc=new PDFDocument({size:'A4',margin:45,compress:true,info:{Title:input.id,Creator:'ParikshaHub',CreationDate:input.issuedAt,ModDate:input.issuedAt}});const chunks:Buffer[]=[];
 const output=new Promise<Buffer>((resolve,reject)=>{doc.on('data',chunk=>chunks.push(chunk));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);});
 doc.fontSize(24).text('ParikshaHub');doc.fontSize(16).text('EXAMINATION ADMIT CARD');
 doc.moveDown().fontSize(11).text('Verify this card online before admitting the candidate.');
 doc.image(input.photo,420,145,{fit:[100,120]});
 doc.fontSize(12).text(input.name,45,155,{width:350});const top=Math.max(185,doc.y+12);
 doc.fontSize(11).text(`Candidate: ${input.candidateId}`,45,top,{width:350});
 doc.text(`Centre: ${input.centre}`,45,top+30,{width:350});doc.text(`Sitting: ${input.sitting}`,45,top+55,{width:350});
 const reference=Math.max(280,top+95);doc.text(`Card reference: ${input.id}`,45,reference,{width:480});
 // Draw runs of QR modules directly: avoids encoding and decoding a PNG for every card.
 const left=45,y=reference+45,size=150,quiet=4,unit=size/(qr.modules.size+quiet*2);
 for(let row=0;row<qr.modules.size;row++){let col=0;while(col<qr.modules.size){if(!qr.modules.data[row*qr.modules.size+col]){col++;continue;}const begin=col;while(col<qr.modules.size&&qr.modules.data[row*qr.modules.size+col])col++;doc.rect(left+(begin+quiet)*unit,y+(row+quiet)*unit,(col-begin)*unit,unit);}}
 doc.fill('black');
 doc.fontSize(10).text('Scan to check current validity. Replaced cards are invalid.',210,y+40,{width:280});
 doc.text('Bring this card and the identification required by the board.',45,Math.max(515,y+180));
 doc.end();return output;
}

