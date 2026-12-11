import {randomBytes} from 'node:crypto';
import {readFileSync,openSync,writeSync,closeSync,renameSync,unlinkSync,constants} from 'node:fs';
import {dirname,join,basename} from 'node:path';
const target=process.env.NETWORK_ENV_FILE||'.env';
let content='';try{content=readFileSync(target,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
const match=content.match(/^[ \t]*NETWORK_CREDENTIALS_KEY[ \t]*=[ \t]*(.*)$/m);
const existing=match?.[1]?.trim().replace(/^(['"])(.*)\1$/,'$2');
if(existing){
 if(!/^[a-f\d]{64}$/i.test(existing))throw new Error(`Khóa mã hóa trong ${target} không hợp lệ. Giữ bản sao khóa cũ trước khi thay đổi.`);
 console.log(`NETWORK_CREDENTIALS_KEY đã tồn tại trong ${target}; giữ nguyên để đọc được dữ liệu đã mã hóa.`);
}else{
 const assignment=`NETWORK_CREDENTIALS_KEY=${randomBytes(32).toString('hex')}`;
 const updated=match?content.replace(match[0],assignment):`${content}\n# Device credentials encryption; retain this key in protected backups.\n${assignment}\n`;
 // New 0600 file created exclusively, then atomically renamed over the target: the key is never
 // written into an inode other users may already be able to read (F-61d40c5ea5).
 const temporary=join(dirname(target),`.${basename(target)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
 const fd=openSync(temporary,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL,0o600);
 try{writeSync(fd,updated);closeSync(fd);renameSync(temporary,target);}catch(error){try{closeSync(fd);}catch{}try{unlinkSync(temporary);}catch{}throw error;}
 console.log(`Đã tạo khóa mã hóa trong ${target}. Khởi động lại frontend/backend/collector để áp dụng. Không đưa khóa vào Git.`);
}
