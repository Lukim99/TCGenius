'use strict';
const form=document.querySelector('form'),proof=document.querySelector('#proof'),error=document.querySelector('#error');
let method='password';
for(const btn of document.querySelectorAll('[data-method]'))btn.addEventListener('click',()=>{
  for(const el of form.querySelectorAll('[data-method]'))el.setAttribute('aria-pressed',String(el===btn));
  method=btn.dataset.method;
  proof.value='';
  proof.type=method==='password'?'password':'text';
  proof.autocomplete=method==='password'?'current-password':'one-time-code';
  proof.inputMode=method==='otp'?'numeric':'text';
  proof.placeholder={code:'게임에서 받은 로그인 코드',password:'비밀번호',otp:'인증 앱의 일회용 번호'}[method];
  document.querySelector('label[for=proof]').textContent=btn.textContent;
  error.textContent='';
  proof.focus();
});
form.addEventListener('submit',async e=>{
  e.preventDefault();
  const submit=document.querySelector('#enter');
  if(submit.disabled)return;
  submit.disabled=true;
  error.textContent='';
  try{
    const r=await fetch('/balance/api/login',{method:'POST',headers:{'Content-Type':'application/json','X-Balance-Lab':'1'},
      body:JSON.stringify({method,name:document.querySelector('#name').value.trim(),proof:proof.value})});
    const data=await r.json();
    if(!r.ok||!data.ok)throw Error(data.error||'로그인할 수 없습니다.');
    location.replace('/balance/');
  }catch(err){
    error.textContent=err instanceof SyntaxError?'잠시 후 다시 시도해 주세요.':err.message;
    proof.value='';proof.focus();
  }finally{submit.disabled=false;}
});
