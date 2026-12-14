'use strict';
const path=require('node:path');
const {access}=require('./access.cjs');
const engine=require('./engine.cjs');
const catalog=require('./catalog.cjs');
const {answer}=require('./rag.cjs');
const {relay}=require('./relay.cjs');
const web=path.join(__dirname,'web');
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
function createLab(deps){
    const {express,rpg,gameRoot,getPatchnoteList}=deps;
    const router=express.Router(),auth=access(deps),bridge=relay(auth);
    router.use((req,res,next)=>{
        res.set({'Cache-Control':'no-store, private','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
            'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'});
        res.vary('Cookie');
        if(process.env.BALANCE_DISABLED==='1')return res.sendStatus(503);
        if(req.baseUrl===req.originalUrl.split('?')[0]&&req.method==='GET')return res.redirect(302,'/balance/');
        next();
    });
    router.use('/api',express.json({limit:'12kb'}));
    router.post('/api/redeem',asyncRoute(bridge.redeem));
    router.use('/api',(req,res,next)=>{
        if(req.get('X-Balance-Lab')!=='1'||(req.get('Sec-Fetch-Site')&&req.get('Sec-Fetch-Site')!=='same-origin')||
            (req.method==='POST'&&!req.is('application/json')))return res.status(403).json({error:'연구소에서 다시 요청하세요.'});
        next();
    });
    router.post('/api/login',asyncRoute(auth.login));
    router.post('/api/logout',(req,res)=>{auth.exit(req,res);res.json({ok:true});});
    router.get('/',asyncRoute(async(req,res)=>{
        const session=await auth.check(req);
        res.sendFile(path.join(web,session?'index.html':'access.html'));
    }));
    for(const file of ['access.css','access.js'])router.get('/'+file,(req,res)=>res.sendFile(path.join(web,file)));
    for(const dir of ['fonts','art'])router.use('/'+dir,express.static(path.join(web,dir),{index:false,redirect:false}));
    router.use(asyncRoute(async(req,res,next)=>{
        const session=await auth.check(req);
        if(!session)return res.status(401).json({error:'관리자 로그인이 필요합니다.'});
        res.locals.session=session;
        next();
    }));
    router.use('/assets',express.static(path.join(web,'assets'),{index:false,redirect:false}));
    let active=0;
    const load=fn=>asyncRoute(async(req,res)=>{
        const session=res.locals.session,now=Date.now();
        if(!session.window||now-session.window>=60000){session.window=now;session.hits=0;}
        if(++session.hits>55||active>=3)return res.status(429).json({error:'계산이 밀려 있습니다. 잠시 후 다시 시도하세요.'});
        active++;
        try{
            const users=await rpg.getAllRPGUsers();
            const ctx=catalog.context(rpg,users,gameRoot);
            const result=await fn(req,ctx,new Date().toISOString());
            if(!await auth.check(req))return res.status(401).json({error:'다시 로그인하세요.'});
            res.json(result);
        }finally{active--;}
    });
    async function snapshot(ctx){
        const data=await engine.snapshot(ctx);
        data.revision=catalog.hash([data.revision,data.objects,data.characters]);
        return data;
    }
    router.get('/api/data',load(async(req,ctx,asOf)=>{
        const economy=catalog.economy(ctx),library=catalog.library(ctx);
        const data=await snapshot(ctx);
        const etag=catalog.hash([data.revision,economy,library]);
        if(req.get('X-Lab-State')===etag)return {unchanged:true,asOf};
        return {...data,asOf,etag,economy,library};
    }));
    router.post('/api/cost',load((req,ctx)=>catalog.capacity(ctx,req.body)));
    async function simulate(ctx,data,body,asOf){
        if(body.revision!==data.revision)throw Object.assign(Error('기준 데이터가 바뀌었습니다. 새로고침 후 다시 계산하세요.'),{status:409});
        const p=body.patch;
        if(!p||typeof p.id!=='string'||!p.values||typeof p.values!=='object')throw Object.assign(Error('변경안을 확인하세요.'),{status:400});
        const patch={id:p.id,mode:p.mode,values:p.values};
        const result=await engine.simulate(ctx,patch);
        return {...result,revision:data.revision,asOf,patch};
    }
    router.post('/api/preview',load(async(req,ctx,asOf)=>simulate(ctx,await snapshot(ctx),req.body,asOf)));
    router.post('/api/ask',load(async(req,ctx,asOf)=>{
        const question=req.body?.question;
        if(typeof question!=='string'||!question.trim()||question.length>600)throw Object.assign(Error('질문은 600자 이내로 입력하세요.'),{status:400});
        const data=await snapshot(ctx);
        const report=req.body.patch?await simulate(ctx,data,req.body,asOf):null;
        const history=rpg.getDataCache('Patchnote',null)?
            (await getPatchnoteList()).filter(Boolean).map(({title,date,id,textbody})=>({title,date,id,textbody})):[];
        const result=await answer({question,objects:data.objects,library:catalog.library(ctx),report,history,gameRoot,
            generate:p=>bridge.generate(req,p),modelName:'GPT-5.4 mini',ollamaModel:process.env.BALANCE_OLLAMA_MODEL});
        return {...result,asOf,revision:data.revision};
    }));
    router.use((req,res)=>res.sendStatus(404));
    router.use((err,req,res,next)=>{
        if(res.headersSent)return next(err);
        if(err.type==='entity.too.large'||err.type==='entity.parse.failed')return res.status(400).json({error:'요청 형식을 확인하세요.'});
        if([400,409].includes(err.status))return res.status(err.status).json({error:err.message});
        console.warn('[balance]',req.method,err.name,err.stack?.split('\n')[1]?.match(/(\w+\.cjs:\d+:\d+)/)?.[1]||'request failed');
        res.status(503).json({error:'게임 데이터를 불러오지 못했습니다. 잠시 후 다시 시도하세요.'});
    });
    return router;
}
module.exports={createLab};
