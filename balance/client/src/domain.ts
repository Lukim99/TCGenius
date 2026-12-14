export type Kind='gear'|'avatar'|'card'|'passive'|'skill'|'other'|'shop'|'dungeon'|'item'|'pet'|'recipe'|'orb'|'title'|'draw'
export type Field={id:string,name:string,value:number,unit:string,step:number,min?:number,max?:number}
export type Item={id:string,kind:Kind,name:string,category:string,description:string,fields:Field[],equipped:number,owned?:number,canSwap?:boolean}
export type Character={id:string,name:string,gearIds?:string[],cardIds?:string[],gearLevel?:number,level:number,card:string,stars:number,form:string,gear:string,avatar:string,power:number|null,attack:number|null,hp:number|null,defense:number|null}
export type Patch={id:string,values:Record<string,number>,mode:'edit'|'swap'}
export type Stats={power:number,attack:number,hp:number,defense:number,crit?:number,hits?:number,gold?:number,field?:string,pen?:number,drop?:number,finalDamage?:number,recommended?:number,mp?:number,critDamage?:number,combo?:number,goldBonus?:number,penetrationRate?:number,takenDamage?:number,recovery?:number,shield?:number,damage?:number,basicDamage?:number,killChance?:number}
export type Row={id:string,before:Stats,after:Stats,applied:boolean,reason?:string}
export type Result={rows:Row[],notes:string[],asOf:string,revision:string,patch:Patch}
export type Snapshot={objects:Item[],characters:Character[],revision:string,asOf:string}
export type Answer={text:string,sources:{id:string,title:string,excerpt:string,objectId?:string}[],suggestion?:Patch,model:string,mode:'ai'|'search',warning?:string}

export type Entry={name:string,group:string,info:string,detail:string,rolls?:number,drops?:{name:string,count:string,weight?:number}[]}
export type Offer={id:string,group:string,kind:'shop'|'recipe',name:string,closed?:boolean,output:string,costs:{name:string,value:number}[]}
export type CostResult={rows:{id:string,name:string,owner:string,have:number[],before:number,after:number,cap:number|null}[],asOf:string}
export type Economy={offers:Offer[],market:{key:string,name:string,currency:string,total:number,count:number,volume:number,series:{at:number,price:number,qty:number}[]}[],accounts:number,gold:number,garnet:number,capped:number,limited:number}
export type Live=Snapshot&{etag:string,library:Entry[],economy:Economy,unchanged?:boolean}
