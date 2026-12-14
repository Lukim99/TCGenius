'use strict';
const {randomBytes}=require('node:crypto');

// An authorized request can be redeemed once by a server-side callback. No cookies or user questions leave the server.
function relay(access) {
    const pending = new Map();
    let day='', calls=0, available=0;
    async function generate(req,prompt) {
        if(typeof prompt!=='string'||!prompt.trim()||prompt.length>2000) throw Error('prompt');
        const now=Date.now(), today=new Date(now+9*3600000).toISOString().slice(0,10);
        if(day!==today){ day=today; calls=0; }
        if(pending.size>=2||calls>=100||now<available) throw Error('budget');
        const ticket=randomBytes(32).toString('base64url');
        pending.set(ticket,{req,prompt,until:now+12000});
        calls++;
        available=now+2500;
        try {
            const r=await fetch('https://balance-lab-studio.vercel.app/api/explain',{
                method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket}),
                redirect:'error',signal:AbortSignal.timeout(24500)
            });
            if(!r.ok||pending.has(ticket))throw Error('unavailable');
            return (await r.json()).text;
        }finally{pending.delete(ticket);}
    }
    async function redeem(req,res) {
        if(req.headers.origin) return res.sendStatus(403);
        const ticket=req.body?.ticket;
        const grant=pending.get(ticket);
        if(!grant)return res.sendStatus(403);
        pending.delete(ticket);
        if(Date.now()>=grant.until||!await access.check(grant.req))return res.sendStatus(403);
        res.json({prompt:grant.prompt});
    }
    return {generate,redeem};
}
module.exports={relay};
