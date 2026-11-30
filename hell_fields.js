'use strict';

// 가중치 단위는 0.1%다. 추가 장비는 별도로 당첨된 경우에만 추첨한다.
module.exports = {
    '부타게임[H]': {
        base: '부타게임', eliteName: '부타', maxLevel: 300, cost: 30,
        background: '부타게임H.png', eliteImage: 'hfield-buta.png',
        guaranteed: { 일반: 420, 레어: 440, 유니크: 90, 초월: 50 },
        extra: { 일반: 419, 레어: 440, 유니크: 90, 초월: 50, 신화: 1 }
    },
    '란도랜드2[H]': {
        base: '란도랜드2', cost: 40, background: '란도랜드2.png',
        pillarImage: '란도랜드2H-기둥.png',
        rareElite: {
            name: 'SCG - 503 시계의 주인', chance: .01, defenseMultiplier: 1.30, equipment: { 유니크: 100, 초월: 890, 신화: 10 },
            media: { background: '란도랜드2-시계의 주인.png', bgm: '시계의 주인.mp3' }
        },
        equipmentLevel: 181, eliteImage: '몬스터/글렀노젠H.png', bgm: '란도랜드2H.mp3',
        guaranteed: { 일반: 300, 레어: 450, 유니크: 140, 레전더리: 10, 초월: 100 },
        extra: { 일반: 347, 레어: 440, 유니크: 100, 레전더리: 10, 초월: 100, 신화: 3 }
    }
};
