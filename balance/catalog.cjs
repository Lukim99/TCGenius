'use strict';
const path=require('node:path');
const {createHash}=require('node:crypto');
const engine=require('./engine.cjs');
const label={gold:'골드',garnet:'가넷',point:'포인트',mileage:'마일리지',atk:'공격력',def:'방어력',hp:'체력',crit:'치명 확률',mp:'마나',pnt:'관통',cmb:'연격',critMul:'치명 배율',critDef:'치명 저항',exp:'경험치',bossDmg:'보스 피해'};
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('base64url').slice(0,24);
const list=x=>Array.isArray(x)?x:[];
const number=v=>Number(v||0).toLocaleString('ko-KR',{maximumFractionDigits:6});
const clean=x=>typeof x==='string'?x.replace(/[·ㅡ]/g,' ').trim().slice(0,650):'';
const desc=(...pieces)=>pieces.filter(Boolean).join(' / ');
function context(rpg,users,gameRoot){
    const disk=name=>require(path.join(gameRoot,'DB','RPGenius',name+'.json'));
    const defs={CharacterCards:disk('CharacterCards'),Orb:disk('Orb').orbs,Titles:disk('titles').titles};
    for(const key of ['Equipment','Fashion','Item','Recipe','Pet','Shop','Bundle','Pack','Quest','TradeLog'])
        defs[key]=rpg.getDataCache(key,null);
    if(!defs.Equipment?.weapon || !Array.isArray(defs.Item) || !Array.isArray(defs.Recipe) || !users.length)throw Error('not ready');
    defs.Fashion=list(defs.Fashion);
    return {rpg,users,defs,gameRoot};
}
function name(x,d){
    return clean(x.fashion)||clean(x.item_name)||clean(d.Item[x.item_id]?.name)||
        Object.keys(d.Equipment).map(k=>d.Equipment[k]?.[x[k+'_id']]?.name).find(Boolean)||
        clean(d.Pet?.[x.pet_id]?.name)||clean(d.CharacterCards[x.card_id]?.name)||clean(x.name)||clean(x.type)||'보상';
}
function offers(ctx){
    const d=ctx.defs, rows=[];
    for(const [group,items] of Object.entries(d.Shop||{}))list(items).forEach((item,index)=>{
        const price=item?.price;
        if(!price || !['gold','garnet','point','mileage','item'].includes(price.goods) || !(price.amount>0))return;
        const material=price.goods==='item'?d.Item[price.item_id]?.name:label[price.goods];
        if(!material)return;
        const id='s:'+hash([group,index,item]);
        rows.push({id,group,name:name(item,d),kind:'shop',output:String(item.count||1)+'개',
            closed:ctx.rpg.isClosedEventProduct(item),costs:[{name:material,value:Number(price.amount)}],item,index});
    });
    d.Recipe.forEach((item,index)=>{
        if(!item?.name||!item.materials?.length)return;
        const costs=item.materials.map(m=>({name:name(m,d),value:Number(m.count||1)}));
        if(!costs.every(x=>Number.isSafeInteger(x.value)&&x.value>0))return;
        const output=list(item.crafted).map(x=>name(x,d)+' × '+(x.count||1)).join(', ');
        rows.push({id:'r:'+hash([index,item]),group:'제작',name:clean(item.name),kind:'recipe',output,costs,item,index});
    });
    return rows;
}
function market(d){
    const groups=new Map();
    for(const [key,series] of Object.entries(d.TradeLog?.prices||{})){
        const [kind,id,slot]=key.split(':');
        const card=d.CharacterCards[id];
        const itemName=kind==='a'?key.slice(2):kind==='i'?d.Item[id]?.name:kind==='p'?d.Pet?.[id]?.name:
            kind==='e'?d.Equipment[id]?.[slot]?.name:kind==='c'&&card?card.name+' '+(Number(slot)+1)+'성':'';
        if(!itemName)continue;
        for(const event of list(series)){
            if(!Array.isArray(event))continue;
            const [at,price,qty,unit]=event;
            if(!Number.isFinite(at)||!Number.isFinite(price)||!Number.isFinite(qty)||price<=0||qty<=0||!['gold','garnet'].includes(unit))continue;
            const group=key+':'+unit;
            const row=groups.get(group)||{key:group,name:clean(itemName),currency:label[unit],volume:0,total:0,count:0,series:[]};
            row.volume+=qty;row.total+=qty*price;row.count++;row.series.push({at,price,qty});
            groups.set(group,row);
        }
    }
    return [...groups.values()].sort((a,b)=>b.series.at(-1).at-a.series.at(-1).at);
}
function economy(ctx){
    const accounts=new Map();
    for(const u of ctx.users){
        const key=u.accountId||u.id;
        if(!accounts.has(key))accounts.set(key,{gold:Number(u.gold||0),garnet:Number(u.garnet||0),
            hunting:u.accountId?ctx.rpg.getAccountGoldState(u):null});
    }
    const all=[...accounts.values()];
    return {offers:offers(ctx).map(({item,index,...data})=>data),market:market(ctx.defs),
        accounts:all.length,gold:all.reduce((s,x)=>s+x.gold,0),garnet:all.reduce((s,x)=>s+x.garnet,0),
        capped:all.filter(a=>a.hunting?.remaining===0).length,limited:all.filter(a=>a.hunting).length};
}
function capacity(ctx,request){
    const offer=offers(ctx).find(o=>o.id===request?.id);
    const values=request?.values;
    if(!offer||offer.closed||!Array.isArray(values)||values.length!==offer.costs.length||
        !values.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=1000000000000))
        throw Object.assign(Error('상품과 소모량을 다시 확인하세요.'),{status:400});
    const {rpg}=ctx,now=new Date(),rows=[];
    for(const user of ctx.users){
        let have,before,after,cap=null;
        if(offer.kind==='recipe'){
            const materials=offer.item.materials;
            have=materials.map(m=>rpg.getCraftMaterialStatus(user,m).have);
            before=rpg.getMaxCraftableCount(user,materials);
            after=rpg.getMaxCraftableCount(user,materials.map((m,i)=>({...m,count:values[i]})));
        }else{
            const {goods,item_id,amount}=offer.item.price;
            have=[goods==='item'?rpg.getInventoryItemCount(user,item_id):Number(user[goods]||0)];
            // The game normalizes purchase records in place. Give it a private copy of both scopes.
            const isolated={accountId:user.accountId,shopPurchases:structuredClone(user.shopPurchases),characterShopPurchases:structuredClone(user.characterShopPurchases)};
            const rem=rpg.getShopRemainingLimits(isolated,offer.group,offer.index,offer.item,now).remaining;
            const limits=Object.values(rem);
            if(limits.length)cap=Math.min(...limits);
            const max=price=>Math.max(0,Math.min(cap??Infinity,Math.floor(have[0]/price)));
            before=max(amount);after=max(values[0]);
        }
        rows.push({id:engine.characterId(user),name:user.name,owner:user.accountName||user.name,have,before,after,cap});
    }
    return {rows,asOf:now.toISOString()};
}
function library(ctx){
    const d=ctx.defs,out=[],stat=obj=>Object.entries(obj||{}).filter(([,v])=>typeof v==='number'&&v).map(([k,v])=>(label[k]||k)+' '+number(v)).join(', ');
    const add=(group,title,info,detail='',drops,rolls)=>{if(title)out.push({group,name:clean(title),info,detail:clean(detail),drops,rolls});};
    for(const it of d.Item){
        if(!it?.name)continue;
        const pack=it.type==='가챠'?d.Pack?.[it.pack]:it.type==='번들'?d.Bundle?.[it.pack]:null;
        const drops=list(pack).map(x=>({name:name(x,d)+(x.display_star?' '+x.display_star+'성':''),count:typeof x.count==='object'?number(x.count.min)+'~'+number(x.count.max):number(x.count||1),
            weight:it.type==='가챠'?Number(x.roll||0):undefined}));
        add(it.type==='가챠'?'뽑기':it.type==='번들'?'꾸러미':'아이템',it.name,desc(it.type,it.rarity,it.no_trade?'거래 제한':'',it.sellPrice?'판매 '+number(it.sellPrice):''),desc(it.desc,typeof it.pack==='object'&&it.pack?desc(it.pack.type,it.pack.rarity,Array.isArray(it.pack.range)?it.pack.range.join('~'):''):''),drops.length?drops:undefined,it.type==='가챠'?Math.max(1,Math.floor(Number(it.num||1))):undefined);
    }
    for(const x of ctx.rpg.getRegularFieldDungeons()){
        add('사냥터',x.name,desc('레벨 '+x.requireLevel,'권장 전투력 '+number(ctx.rpg.getDungeonRecommendedCP(x))),
            desc('체력 '+number(x.hp),'공격력 '+number(x.atk),'방어력 '+number(x.def),'경험치 '+number(x.reward?.exp),x.reward?.gold?'골드 '+number(x.reward.gold.min)+'~'+number(x.reward.gold.max):''));
    }
    for(const [group,arr] of [['펫',d.Pet],['보주',d.Orb],['칭호',d.Titles]])
        for(const x of list(arr))if(x)add(group,x.name,desc(x.rarity,x.set,stat(x.stat)),desc(x.desc||x.description,stat(x.plusStat)&&'추가 계수 '+stat(x.plusStat)));
    for(const x of list(d.Quest))if(x)add('퀘스트',x.name,desc(x.enabled===false?'중지':'',x.minLevel?'최소 레벨 '+x.minLevel:'',x.maxLevel?'최대 레벨 '+x.maxLevel:''),desc(x.desc,list(x.rewards).map(v=>name(v,d)).join(', ')));
    return out;
}
module.exports={context,economy,capacity,library,hash};
