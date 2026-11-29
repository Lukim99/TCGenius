// The combat log carries every digit. Floating numbers have less room.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.CombatAmounts = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const units = ['', '만', '억', '조', '경', '해', '자', '양', '구', '간', '정', '재', '극'];
    function compact(value) {
        const n = Math.round(Number(value) || 0);
        if (Math.abs(n) < 10000) return n.toLocaleString('ko-KR');
        let scaled = n, index = 0;
        while (Math.abs(scaled) >= 10000 && index < units.length - 1) { scaled /= 10000; index++; }
        const rounded = Number(scaled.toPrecision(4));
        if (Math.abs(rounded) >= 10000 && index < units.length - 1) return (rounded / 10000) + units[index + 1];
        return rounded.toLocaleString('ko-KR', { maximumSignificantDigits: 4 }) + units[index];
    }
    function exact(value) {
        const n = Math.round(Number(value) || 0);
        if (Math.abs(n) < 1000000000) return n.toLocaleString('ko-KR');
        const digits = Math.abs(n).toLocaleString('en-US', { useGrouping: false });
        const groups = digits.match(/\d{1,4}(?=(?:\d{4})*$)/g);
        if (groups.length > units.length) return digits;
        return (n < 0 ? '-' : '') + groups.flatMap((group, i) => Number(group) ? [Number(group) + units[groups.length - 1 - i]] : []).join(' ');
    }
    const unitChars = units.join('');
    const amount = '[\\d,]+(?:[' + unitChars + '](?:\\s+[\\d,]+[' + unitChars + ']?)*)?';
    const hitLine = new RegExp('(' + amount + ')(?:\\s+(운명|고정))?(?:\\s+(치명타))?(?:\\s*·\\s*(.+?))?\\s+피해를 (입혔습니다|입었습니다)');
    const shieldLine = new RegExp('보호막이 (' + amount + ') 피해를 흡수');
    function readAmount(text) {
        return text.split(/\s+/).reduce((sum, part) => {
            const index = units.indexOf(part.slice(-1));
            return sum + (index > 0 ? Number(part.slice(0, -1).replace(/,/g, '')) * 10000 ** index : Number(part.replace(/,/g, '')));
        }, 0);
    }
    function hits(message, incoming = false) {
        const result = [];
        for (const line of String(message || '').split(/\r?\n/)) {
            const shield = incoming && line.match(shieldLine);
            if (shield) { result.push({ damage: readAmount(shield[1]), type: 'absorbed' }); continue; }
            if (incoming ? !line.includes('❗') : !(line.includes('⚔️') || line.includes('에게 '))) continue;
            const match = line.match(hitLine);
            if (!match || (match[5] === '입었습니다') !== incoming) continue;
            const damage = readAmount(match[1]);
            if (damage > 0) result.push({ damage, critical: !!match[3], destiny: match[2] === '운명', label: match[4]?.trim() || null });
        }
        return result;
    }
    return { compact, exact, hits };
});
