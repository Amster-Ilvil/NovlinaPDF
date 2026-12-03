// Conservative CFF1 Type2 outline interpreter, independent implementation.
// Exact fixed-point path + advance width; no approximate visual matching.
// Unknown operators, malformed programs, excess recursion/work -> null.
export function outlineKey(program, local=[], global=[], defaultWidth=0, nominalWidth=0,budget=null){
  try {
    let stack=[], path=[], x=0,y=0, width=null, hints=0, started=false, open=false, steps=0;
    const bad=()=>{throw Error('unsupported Type2')};
    const fixed=n=>{if(!Number.isSafeInteger(n)||Math.abs(n)>2**46)bad();return n};
    const bias=a=>a.length<1240?107:a.length<33900?1131:32768;
    const pop=()=>{if(!stack.length)bad();return stack.pop()};
    const take=()=>{const a=stack;stack=[];return a};
    const setWidth=extra=>{if(width===null){width=fixed(extra?nominalWidth*65536+stack.shift():defaultWidth*65536)}else if(extra)bad()};
    const xy=(dx,dy)=>{x=fixed(x+dx);y=fixed(y+dy);return [x,y]};
    const close=()=>{if(open){path.push(['Z']);open=false}};
    const move=(dx,dy)=>{close();path.push(['M',...xy(dx,dy)]);open=true;started=true};
    const line=(dx,dy)=>{if(!open)bad();path.push(['L',...xy(dx,dy)])};
    const curve=(a,b,c,d,e,f)=>{if(!open)bad();path.push(['C',...xy(a,b),...xy(c,d),...xy(e,f)])};
    const stems=()=>{setWidth(stack.length%2===1);if(stack.length%2)bad();hints+=stack.length/2;if(hints>96)bad();stack=[]};
    function run(bytes,depth){
      if(depth>10||!(bytes instanceof Uint8Array)||bytes.length>65536)bad();
      let p=0;const read=()=>{if(p>=bytes.length)bad();return bytes[p++]};
      while(p<bytes.length){if(budget&&--budget.steps<0){budget.exhausted=true;bad()}if(++steps>20000||path.length>4096)bad();const op=read();let n;
        if(op>=32&&op<=246)n=(op-139)*65536;
        else if(op>=247&&op<=250)n=((op-247)*256+read()+108)*65536;
        else if(op>=251&&op<=254)n=(-(op-251)*256-read()-108)*65536;
        else if(op===28){n=(read()*256+read());if(n>=32768)n-=65536;n*=65536}
        else if(op===255){n=read()*16777216+read()*65536+read()*256+read();if(n>=2147483648)n-=4294967296}
        if(n!==undefined){stack.push(n);if(stack.length>48)bad();continue}
        if(op===10||op===29){const a=op===10?local:global, v=pop()/65536;if(!Number.isInteger(v)||!a[v+bias(a)])bad();const r=run(a[v+bias(a)],depth+1);if(r==='end'){if(p!==bytes.length)bad();return r}continue}
        if(op===11){if(!depth||p!==bytes.length)bad();return 'return'}
        if(op===14){setWidth(stack.length===1);if(stack.length||p!==bytes.length||!started)bad();close();return 'end'}
        if([1,3,18,23].includes(op)){if(started)bad();stems();continue}
        if(op===19||op===20){if(started&&stack.length)bad();stems();const count=Math.ceil(hints/8);if(p+count>bytes.length||!hints)bad();p+=count;continue}
        if([4,21,22].includes(op)){const count=op===21?2:1;setWidth(stack.length===count+1);if(stack.length!==count)bad();const a=take();move(op===4?0:a[0],op===22?0:a.at(-1));continue}
        if(width===null||!open)bad();const a=take(),len=a.length;
        if(op===5){if(!len||len%2)bad();for(let i=0;i<len;i+=2)line(a[i],a[i+1])}
        else if(op===6||op===7){if(!len)bad();for(let i=0;i<len;i++)((i%2===0)===(op===6))?line(a[i],0):line(0,a[i])}
        else if(op===8){if(!len||len%6)bad();for(let i=0;i<len;i+=6)curve(...a.slice(i,i+6))}
        else if(op===24){if(len<8||(len-2)%6)bad();for(let i=0;i<len-2;i+=6)curve(...a.slice(i,i+6));line(...a.slice(-2))}
        else if(op===25){if(len<8||(len-6)%2)bad();for(let i=0;i<len-6;i+=2)line(a[i],a[i+1]);curve(...a.slice(-6))}
        else if(op===26||op===27){if(len<4||len%4>1)bad();let i=0,extra=len%4?a[i++]:0;for(;i<len;i+=4){if(op===26)curve(extra,a[i],a[i+1],a[i+2],0,a[i+3]);else curve(a[i],extra,a[i+1],a[i+2],a[i+3],0);extra=0}}
        else if(op===30||op===31){if(len<4||len%4>1)bad();let horiz=op===31;for(let i=0;i+3<len;i+=4){const extra=i+5===len?a[i+4]:0;if(horiz)curve(a[i],0,a[i+1],a[i+2],extra,a[i+3]);else curve(0,a[i],a[i+1],a[i+2],a[i+3],extra);horiz=!horiz}}
        else bad(); // escaped arithmetic, flex, composite endchar, reserved ops: reject
      }bad();
    }
    if(run(program,0)!=='end'||!path.some(s=>s[0]==='L'||s[0]==='C'))return null;
    return JSON.stringify([width,path]);
  }catch{return null}
}
