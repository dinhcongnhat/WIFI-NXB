export const DEFAULT_COUNTDOWN_SECONDS=5;
export const DEFAULT_COUNTDOWN_TEXT='Bỏ qua quảng cáo sau {seconds}s';
export const MAX_COUNTDOWN_SECONDS=300;
type CountdownInput={countdownEnabled?:unknown;countdownSeconds?:unknown;countdownText?:unknown};
export function readConnectCountdown(value:CountdownInput){
 const seconds=value.countdownSeconds;
 return {enabled:value.countdownEnabled===true,seconds:typeof seconds==='number'&&Number.isInteger(seconds)&&seconds>=1&&seconds<=MAX_COUNTDOWN_SECONDS?seconds:DEFAULT_COUNTDOWN_SECONDS,text:typeof value.countdownText==='string'&&value.countdownText.trim()&&value.countdownText.length<=160?value.countdownText.trim():DEFAULT_COUNTDOWN_TEXT};
}
export function countdownLabel(text:string,seconds:number):string{
 return text.includes('{seconds}')?text.split('{seconds}').join(String(seconds)):`${text} (${seconds}s)`;
}
export function validateConnectCountdown(value:CountdownInput):string[]{
 const errors:string[]=[];
 if(value.countdownEnabled!==undefined&&typeof value.countdownEnabled!=='boolean')errors.push('Chế độ đếm ngược phải là bật hoặc tắt.');
 if(value.countdownSeconds!==undefined&&(typeof value.countdownSeconds!=='number'||!Number.isInteger(value.countdownSeconds)||value.countdownSeconds<1||value.countdownSeconds>MAX_COUNTDOWN_SECONDS))errors.push('Thời gian đếm ngược phải là số nguyên từ 1 đến 300 giây.');
 if(value.countdownText!==undefined&&(typeof value.countdownText!=='string'||!value.countdownText.trim()||value.countdownText.length>160))errors.push('Nội dung đếm ngược cần từ 1 đến 160 ký tự.');
 return errors;
}
