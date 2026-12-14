import {complete} from '../complete.mjs'
// Only the production game server can issue a single-use request. Never accept input text or a callback URL from a caller.
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='POST'||req.headers.origin||!/^application\/json\b/i.test(req.headers['content-type']||''))return res.status(403).end()
  const ticket=req.body?.ticket
  if(typeof ticket!=='string'||!/^[a-zA-Z0-9_-]{43}$/.test(ticket))return res.status(403).end()
  try{
    const approval=await fetch('https://rpgenius.kro.kr/balance/api/redeem',{
      method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
      body:JSON.stringify({ticket}),signal:AbortSignal.timeout(4000)
    })
    if(!approval.ok)return res.status(403).end()
    const {prompt}=await approval.json()
    const text=await complete(prompt)
    return res.json({text})
  }catch(err){
    if(/^OpenAI HTTP \d+$/.test(err.message))console.warn(err.message)
    return res.status(503).end()
  }
}
