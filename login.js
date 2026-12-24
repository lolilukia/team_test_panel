'use strict';
if (window.top !== window.self) {
  document.body.replaceChildren('请在独立标签页中打开看板。');
  throw new Error('Standalone page required');
}

// Draw a wireframe surface in the space above the title.
const canvas = document.querySelector('canvas');
new ResizeObserver(() => {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const d = Math.min(2, devicePixelRatio);
  canvas.width = w * d;
  canvas.height = h * d;
  const g = canvas.getContext('2d');
  g.scale(d,d);
  const cx = w * (h < 300 ? .86 : .56), cy = h * .42;
  const s = Math.min(w * .7, h * .56);
  for (let i=0; i<w; i+=23) for (let j=0; j<h*.76; j+=23) {
    g.fillStyle = 'rgba(176,217,255,.18)';
    g.fillRect(i,j,1.25,1.25);
  }
  const project = (u,v) => {
    const z = .48*Math.exp(-4*(u*u+v*v)) + .1*Math.sin(4*u+1.2)*Math.cos(4*v+1.4);
    return [cx + (u-v)*s*.56, cy + s*(.225*(u+v) - z + .08)];
  };
  for(let row=0;row<2;row++){
    for(let i=-36;i<=36;i++){
      g.beginPath();
      for(let j=-90;j<=90;j++){
        const [x,y]=row ? project(i/36,j/90) : project(j/90,i/36);
        g.lineTo(x,y);
      }
      g.strokeStyle = row ? '#9fdfff' : '#7faaff';
      g.globalAlpha = (.25 + .48 * (1-Math.abs(i)/36)) * (i%6 ? .7 : 1);
      g.lineWidth = i%6 ? .8 : 1.3;
      g.stroke();
    }
  }
  g.globalAlpha=1;
  for(const [u,v] of [[0,0],[.5,-.5],[-.5,.5],[.5,.5],[0,1],[-.5,-.5],[1,0]]){
    const [x,y]=project(u,v);
    g.fillStyle='#a2faff';
    g.shadowColor='#5efaff';g.shadowBlur=10;
    g.beginPath();g.arc(x,y,3,0,Math.PI*2);g.fill();
  }
}).observe(canvas);

const form = document.querySelector('form');
const user = document.querySelector('#user');
const password = document.querySelector('#password');
const eye = document.querySelector('#eye');
const submit = document.querySelector('#submit');
const message = document.querySelector('#message');
function reveal(visible) {
  password.type = visible ? 'text' : 'password';
  eye.setAttribute('aria-pressed', String(visible));
  eye.setAttribute('aria-label', visible ? '隐藏密码' : '显示密码');
}
eye.addEventListener('click', () => reveal(password.type === 'password'));
form.addEventListener('input', () => { message.textContent = ''; });

const decode64 = s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function openBox(bytes,key){
  return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,bytes.slice(12));
}
async function unlock(init,username,passphrase){
  const encoded=new TextEncoder().encode(JSON.stringify([username,passphrase]));
  const material=await crypto.subtle.importKey('raw',encoded,'PBKDF2',false,['deriveKey']);
  encoded.fill(0);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,
    salt:decode64(init.salt)},material,{name:'AES-GCM',length:256},false,['decrypt']);
  const clear=await Promise.any(init.boxes.map(b=>openBox(decode64(b),key)));
  return JSON.parse(new TextDecoder().decode(clear));
}
const gateway='https://enhancements-compaq-organized-differences.trycloudflare.com';
const login = document.querySelector('#login');
let session;
async function call(path, options = {}) {
  return fetch(gateway+path,{cache:'no-store',redirect:'error',credentials:'omit',
    signal:AbortSignal.timeout(180000), ...options});
}
async function authenticate({id,key},challenge) {
  const signingKey = await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(key), c=>c.charCodeAt(0)),
    {name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const proof = await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signingKey,
    new TextEncoder().encode('panel/v2/enhancements-compaq-organized-differences.trycloudflare.com/'+challenge));
  const signature = btoa(String.fromCharCode(...new Uint8Array(proof)));
  const response = await call('/session',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id,challenge,signature}),signal:AbortSignal.timeout(15000)});
  if(!response.ok) throw new Error();
  return response.json();
}

function logout(reason='') {
  if(!session) return;
  const {token,timer,workspace} = session;
  session=null;
  clearTimeout(timer);
  workspace.remove();
  login.hidden=false;
  form.reset();
  message.textContent=reason;
  user.focus();
  call('/logout',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:'{}',keepalive:true,signal:AbortSignal.timeout(5000)}).catch(()=>{});
}
window.addEventListener('pagehide',()=>logout());
window.addEventListener('message',async event=>{
  const current = session;
  if(!current || event.source!==current.frame.contentWindow || event.origin!=='null') return;
  const port = event.ports[0];
  if(!port) return;
  try {
    const {path,method,body}=event.data;
    if(typeof path!=='string'||!/^\/api\/[a-z/]+(?:\?|$)/.test(path)||!['GET','POST'].includes(method)) throw new Error();
    const headers = {Authorization:'Bearer '+current.token};
    if(method==='POST') headers['Content-Type']='application/json';
    const res=await call(path,{method,headers,body});
    if(session!==current) return;
    if(res.status===401) return logout('登录已过期，请重新登录。');
    const bytes=await res.arrayBuffer();
    port.postMessage({body:bytes,status:res.status,type:res.headers.get('Content-Type')},[bytes]);
  } catch {
    port.postMessage({error:'无法连接看板，请刷新网页，或联系管理员检查临时隧道。'});
  } finally {
    port.close();
  }
});

function showDashboard(html,{token,ttl,name,role}) {
  const workspace=document.createElement('div');
  workspace.id='workspace';
  const bar=document.createElement('header');
  const close=document.createElement('button');
  close.type='button';
  close.textContent='退出登录';
  close.onclick=()=>logout();
  bar.append('KLENS　/　'+name+'　·　'+(role==='admin'?'管理员':'成员'),close);
  const frame=document.createElement('iframe');
  frame.title='评测看板';
  frame.setAttribute('sandbox','allow-scripts allow-modals allow-popups allow-popups-to-escape-sandbox');
  frame.srcdoc=html;
  workspace.append(bar,frame);
  const timer=setTimeout(()=>logout('登录已过期，请重新登录。'),ttl*1000);
  session={frame,workspace,token,timer};
  login.hidden=true;
  document.body.append(workspace);
}
form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(submit.disabled || session) return;
  submit.disabled=true;
  submit.textContent='正在登录…';
  message.textContent='';
  reveal(false);
  let failure='无法加载看板，请刷新页面后重试。';
  try {
    failure='临时服务无法连接。请刷新页面重试，或联系管理员。';
    const init=await call('/challenge',{signal:AbortSignal.timeout(20000)});
    if(init.status===429)failure='登录过于频繁，请稍后重试。';
    if(!init.ok)throw new Error();
    const setup=await init.json();
    failure='用户名或密码错误，或账号已停用。';
    const credential=await unlock(setup,user.value.trim(),password.value);
    password.value='';
    failure='会话验证失败，请重新登录。';
    const auth=await authenticate(credential,setup.challenge);
    failure='无法加载看板，请刷新页面重试。';
    try {
      const res=await fetch('./panel.bin',{cache:'no-store',credentials:'omit'});
      if(!res.ok)throw new Error();
      const key=await crypto.subtle.importKey('raw',decode64(auth.contentKey),'AES-GCM',false,['decrypt']);
      const html=new TextDecoder().decode(await openBox(new Uint8Array(await res.arrayBuffer()),key));
      showDashboard(html,auth);
    } catch(err) {
      await call('/logout',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.token},body:'{}'}).catch(()=>{});
      throw err;
    }
  } catch {
    message.textContent=failure;
    password.value='';
    password.focus();
  } finally {
    submit.disabled=false;
    submit.textContent='登录';
  }
});
