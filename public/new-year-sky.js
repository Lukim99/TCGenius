import { horizonRatio } from './new-year-sea.js';

const tau = Math.PI * 2;

const flare = document.createElement('canvas');
flare.width = flare.height = 128;
const pen = flare.getContext('2d');
const halo = pen.createRadialGradient(64,64,0,64,64,64);
halo.addColorStop(0,'#fffdf2'); halo.addColorStop(.07,'#fffbb7');
halo.addColorStop(.19,'#ffd98288'); halo.addColorStop(1,'#ff8c2a00');
pen.fillStyle = halo;
pen.fillRect(0,0,128,128);
pen.fillStyle = '#fffef0';
pen.fill(new Path2D('M64 2Q66 61 111 64Q66 67 64 126Q62 67 17 64Q62 61 64 2'));

// 육각 등롱의 각 면을 투영한 뒤 작은 회전 원화 24장으로 보관한다.
function lanterns() {
    return Array.from({ length: 24 }, (_, frame) => {
        const image = document.createElement('canvas');
        image.width = image.height = 128;
        const g = image.getContext('2d');
        g.translate(64,64);
        const glow = g.createRadialGradient(0,4,0,0,4,60);
        glow.addColorStop(0, '#fffecb'); glow.addColorStop(.34,'#ffb43f91'); glow.addColorStop(1,'#ff6c2100');
        g.fillStyle = glow; g.fillRect(-64,-64,128,128);
        const paper = g.createLinearGradient(0,-27,0,24);
        for (const [t,col] of [[0,'#aa3926'],[.23,'#fb7334'],[.61,'#ffcc54'],[.84,'#ffffd7'],[1,'#ffae27']]) paper.addColorStop(t,col);
        const yaw = frame*tau/24;
        function vertex(angle, r, y) {
            const z = Math.sin(angle)*r, scale = 150/(150-z);
            g.lineTo(Math.cos(angle)*r*scale, (y-z*.24)*scale);
        }
        for (let i=0; i<6; i++) {
            const a = i*tau/6+yaw, b = a+tau/6, mid = (a+b)*.5;
            const facing = Math.sin(mid);
            if (facing <= 0) continue;
            g.beginPath();
            vertex(a,14,23); vertex(a,21,-14); vertex(a,18,-24);
            vertex(b,18,-24); vertex(b,21,-14); vertex(b,14,23);
            g.closePath(); g.fillStyle = paper; g.fill();
            g.fillStyle = 'rgba(134,42,22,'+(.38-.33*facing)+')'; g.fill();
            g.strokeStyle = '#ffe480cf'; g.lineWidth = 1.1; g.stroke();
            // 격자 사이의 금박 별은 종이와 함께 돌아간다.
            if (i%2 === 0) {
                g.beginPath();
                vertex(mid,17,-11); vertex(mid+.25,16,-3);
                vertex(mid,15,5); vertex(mid-.25,16,-3);
                g.closePath(); g.fillStyle = '#fff7be'; g.fill();
            }
        }
        g.fillStyle = '#d37a21';
        g.beginPath(); g.ellipse(0,22,14,3,0,0,tau); g.fill();
        g.fillStyle = '#ffffd6';
        g.beginPath(); g.ellipse(0,21,10,2,0,0,tau); g.fill();
        g.strokeStyle = '#ffdc80';
        g.beginPath(); g.moveTo(-8,22); g.lineTo(0,32); g.lineTo(8,22); g.stroke();
        g.drawImage(flare,-9,15,18,18);
        return image;
    });
}

export function createSky(reduced) {
    const wishes = [];
    let lamps;
    function release(lantern) {
        if (reduced) return;
        lamps ??= lanterns();
        if (wishes.length === 24) wishes.shift();
        wishes.push(lantern);
    }
    function draw(ctx, time, w, h, stamp, projectX) {
        const t = reduced ? 4 : time / 1000;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        // 수면에서 올라오는 작은 빛과 발아래 빛이 서로 이어진다.
        for (let i=0;i<28;i++) {
            const life = (i*.371+t*.068)%1, r = 5+(i%5)*3;
            const u = (i*.618%1)*w+Math.sin(t*.47+i)*14, v = h*(.695-.28*life);
            ctx.globalAlpha = (.39+.29*Math.sin(i+t*2))*Math.sin(Math.PI*life);
            ctx.drawImage(flare,u,v,r,r);
        }
        ctx.restore();
        if (!reduced) {
            // 24개의 등만 유지한다. 기도 창이 열릴 때 접속자가 몰려도 그리는 비용은 일정하다.
            while (wishes.length && stamp-wishes[0].at > 26000) wishes.shift();
            wishes.forEach(({x,at}) => {
                const f = Math.max(0, (stamp-at)/26000);
                const r = Math.min(w*.19,h*.13)*(1-.76*f);
                const u = projectX(x)+(w*.5-projectX(x))*f*.48 + Math.sin(f*7+x)*f*64;
                const v = h*(.587-.64*Math.pow(f,.68));
                ctx.save();
                const brightness = Math.min(1, f*24);
                // 등불이 수면을 떠날 때 잔물결 사이로 반사광이 흩어진다.
                if (f < .35) {
                    ctx.fillStyle = '#ffbc55';
                    for (let j=1; j<=12; j++) {
                        const wave = Math.sin(6*t + j*21 + x);
                        ctx.globalAlpha = brightness*(1-f/.35)*(13-j)*.042;
                        ctx.fillRect(u + r*(wave*.1-.16), h*.6 + j*r*.043, r*(.24+wave*.16), 1.5);
                    }
                }
                ctx.translate(u,v); ctx.rotate(.13*Math.sin(f*15+x));
                ctx.globalAlpha = brightness;
                ctx.drawImage(lamps[Math.floor((f*108+x)%24)],-r/2,-r/2,r,r);
                ctx.restore();
            });
        }
    }

    // 보상 아이콘의 실제 화면 좌표까지 이동하므로 세로·가로에서 같은 별이 같은 보상에 닿는다.
    function celebrate(dialog) {
        if (reduced) return;
        const burst = performance.now();
        const sky = document.createElement('canvas');
        const {width:w,height:h} = dialog.getBoundingClientRect();
        sky.width = w; sky.height = h;
        sky.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:10';
        dialog.append(sky);
        const ctx = sky.getContext('2d'), box = sky.getBoundingClientRect();
        const x = w/2, y = h*horizonRatio;
        const stars = Array.from(dialog.querySelectorAll('figure'), node => {
            const rect = (node.querySelector('img') || node).getBoundingClientRect();
            return [rect.x+rect.width/2-box.left,rect.y+rect.height/2-box.top];
        });
        function travel(time) {
            const elapsed = time-burst;
            ctx.clearRect(0,0,w,h);
            ctx.globalCompositeOperation = 'lighter';
            stars.forEach(([tx,ty], i) => {
                const t = (elapsed-120*i)/800;
                if (t<0 || t>1.58) return;
                for (let j=15;j>=0;j--) {
                    const p = Math.min(1,Math.max(0,t-j*.013));
                    const arc = Math.sin(Math.PI*p);
                    const side = tx < x ? -1 : 1;
                    const u = x + (tx-x)*p + side*arc*Math.min(w,h)*.15;
                    const v = y + (ty-y)*p - h*arc*(.35 - .32*Math.abs(tx-x)/w);
                    const r = (j ? 23-j : 76)*(1+Math.max(0,t-1)*3);
                    ctx.globalAlpha = (1-j/16)*Math.min(1,(1.58-t)*1.73);
                    ctx.drawImage(flare,u-r/2,v-r/2,r,r);
                }
            });
            if (elapsed < 2000 && dialog.open) requestAnimationFrame(travel);
            else sky.remove();
        }
        requestAnimationFrame(travel);
    }
    return { draw, release, celebrate };
}
