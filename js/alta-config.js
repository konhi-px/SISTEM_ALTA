        /* ==========================================================================
           ALTA MASTER KV CATALOG SYNC (CLOUDFLARE WORKERS KV SINGLE SOURCE OF TRUTH)
           ========================================================================== */
        const ALTA_KV_CATALOG = (() => {
            const KV_BASE_URL = 'https://alta-social-backend.opguwehmc.workers.dev';
            const KV_KEY_PREFIX = 'catalog:item:';
            const CACHE_STORAGE_KEY = 'ALTA_KV_CATALOG_CACHE_V1';
            const ARMOR_GEAR_IDS = new Set(['a5', 'A06', 'A09', 'A12', 'A14', 'A17', 'A22', 'A24', 'A32', 'A39', 'A42', 'A46']);
            const VALID_CATEGORIES = new Set(['ITEM', 'POTION', 'SKILL', 'WEAPON', 'ARMOR']);
            const VALID_STATUSES = new Set(['active', 'disabled', 'deleted']);

            let kvRecordsById = Object.create(null);
            let disabledGearById = Object.create(null);
            let legacySeedMap = null;
            let deletedIds = new Set();
            let disabledIds = new Set();
            let catalogEmptyMode = false;
            let syncedOnce = false;
            let syncPromise = null;
            let lastSyncAt = 0;
            let lastSyncError = null;

            function getFallbackItemMeta(id, slotHint = '') {
                const cleanId = String(id || '').trim();
                if (!cleanId) return null;
                const fromBase = (typeof BASE_ITEM_CATALOG !== 'undefined' && Array.isArray(BASE_ITEM_CATALOG))
                    ? BASE_ITEM_CATALOG.find(x => x && x.id === cleanId)
                    : null;
                if (fromBase) return deepClone(fromBase);
                const inferredSlot = slotHint || (ARMOR_GEAR_IDS.has(cleanId) || /^(a\d+|A\d+|art)/i.test(cleanId) ? 'artifact' : 'weapon');
                return {
                    id: cleanId,
                    code: cleanId,
                    slot: inferredSlot,
                    category: inferredSlot === 'weapon' ? 'WEAPON' : 'ARMOR',
                    tier: 'Arsip',
                    tierCode: '',
                    name: `Relik Tersimpan (${cleanId})`,
                    icon: inferredSlot === 'weapon' ? '⚔️' : '🧿',
                    stats: inferredSlot === 'weapon' ? { atk: 12, luk: 4 } : { def: 10, vit: 6 },
                    statLabel: inferredSlot === 'weapon' ? '+12 ATK, +4 LUK' : '+10 DEF, +6 VIT',
                    price: 0,
                    desc: 'Perlengkapan tersimpan di tas pemain (arsip lokal aman).'
                };
            }

            const deepClone = (v) => {
                if (v == null || typeof v !== 'object') return v;
                try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
            };

            function inferGearEffectValue(item) {
                if (!item) return 0;
                const stats = item.stats && typeof item.stats === 'object' ? item.stats : {};
                const statVals = Object.values(stats).map(v => Number(v) || 0);
                if (statVals.length > 0) return statVals.reduce((a, b) => a + b, 0);
                const bonus = item.bonus && typeof item.bonus === 'object' ? item.bonus : {};
                const bonusVals = Object.values(bonus).map(v => Number(v) || 0);
                if (bonusVals.length > 0) {
                    const top = bonusVals[0];
                    return top > 0 && top < 1 ? Math.round(top * 100) : Math.round(top);
                }
                return 0;
            }

            function inferSkillEffectMeta(sk) {
                if (!sk) return { effectType: 'dmg_phys', effectValue: 100, activeDurationSec: 0 };
                if (sk.type === 'Pasif') {
                    let ev = Number(sk.passiveVal) || 0;
                    if (!ev && sk.spec) {
                        if (sk.spec.statMultAll) ev = Math.round(sk.spec.statMultAll * 100);
                        else if (sk.spec.statMultMap) ev = Math.round(Math.max(...Object.values(sk.spec.statMultMap).map(v => Number(v) || 0)) * 100);
                        else if (sk.spec.maxHpMultBonus) ev = Math.round(sk.spec.maxHpMultBonus * 100);
                        else if (sk.spec.critRateBonus) ev = Number(sk.spec.critRateBonus) || 0;
                        else if (sk.spec.goldMultBonus) ev = Math.round(sk.spec.goldMultBonus * 100);
                        else if (sk.spec.cdrPct) ev = Math.round(sk.spec.cdrPct * 100);
                        else if (sk.spec.bossDmgBonus) ev = Math.round(sk.spec.bossDmgBonus * 100);
                        else if (sk.spec.towerDmgBonus) ev = Math.round(sk.spec.towerDmgBonus * 100);
                        else if (sk.spec.mpRegenPerSec) ev = Math.round(sk.spec.mpRegenPerSec * 100);
                    }
                    return { effectType: 'passive', effectValue: ev || 10, activeDurationSec: 0 };
                }
                const ek = sk.effectKind || 'dmg_phys';
                const sp = sk.spec || {};
                let ev = 100;
                let dur = 0;
                if (ek === 'heal') {
                    ev = sp.healPct ? Math.round(sp.healPct * 100) : 25;
                    dur = sp.hotTurns ? Number(sp.hotTurns) : 0;
                } else if (ek === 'buff' || sk.skillKind === 'Buff') {
                    if (sp.statMultMap) ev = Math.round(Math.max(...Object.values(sp.statMultMap).map(v => Number(v) || 0)) * 100);
                    else if (sp.shieldMaxHpPct) ev = Math.round(sp.shieldMaxHpPct * 100);
                    else if (sp.dmgReductionPct) ev = Math.round(sp.dmgReductionPct * 100);
                    else if (sp.reflectPct) ev = Math.round(sp.reflectPct * 100);
                    else ev = 20;
                    dur = (Number(sp.buffTurns) || 3) * 3;
                } else {
                    ev = sp.atkMult ? Math.round(sp.atkMult * 100) : (sk.tier === 'Ultimate Skill' ? 260 : (sk.tier === 'Unique Skill' ? 180 : 130));
                    if (sp.burnTurns) dur = Number(sp.burnTurns) * 2;
                    else if (sp.poisonTurns) dur = Number(sp.poisonTurns) * 2;
                    else if (sp.stunTurns) dur = Number(sp.stunTurns);
                }
                return { effectType: ek, effectValue: ev, activeDurationSec: dur };
            }

            function buildLegacyCatalogSeedList() {
                const nowIso = '2026-01-01T00:00:00.000Z';
                const list = [];

                BASE_POTIONS.forEach(p => {
                    list.push({
                        id: p.id,
                        name: p.name,
                        icon: p.icon || '🧪',
                        category: 'POTION',
                        price: Number(p.price) || 0,
                        effect: p.desc || '',
                        effectType: p.effectType || (p.id === 'hp' ? 'hp_pct' : 'mp_pct'),
                        effectValue: Number(p.effectValue) || 40,
                        activeDurationSec: 0,
                        cooldownSec: 0,
                        status: 'active',
                        updatedAt: nowIso,
                        sourceGroup: 'potion'
                    });
                });

                BASE_ALCHEMY_POTIONS.forEach(p => {
                    list.push({
                        id: p.id,
                        name: p.name,
                        icon: p.icon || '⚗️',
                        category: 'POTION',
                        price: Number(p.price) || 0,
                        effect: p.desc || '',
                        effectType: p.effectType || 'heal',
                        effectValue: Number(p.effectValue) || 25,
                        activeDurationSec: Number(p.activeDurationSec) || 0,
                        cooldownSec: 0,
                        status: 'active',
                        updatedAt: nowIso,
                        sourceGroup: 'alchemy'
                    });
                });

                BASE_SKILL_CATALOG.forEach(sk => {
                    const meta = inferSkillEffectMeta(sk);
                    list.push({
                        id: sk.id,
                        name: sk.name,
                        icon: sk.type === 'Pasif' ? '💠' : (sk.effectKind === 'heal' ? '💚' : (sk.effectKind === 'buff' ? '🔰' : '⚡')),
                        category: 'SKILL',
                        price: Number(sk.price) || 0,
                        effect: sk.desc || '',
                        effectType: meta.effectType,
                        effectValue: meta.effectValue,
                        activeDurationSec: meta.activeDurationSec,
                        cooldownSec: Number(sk.cdSec) || 0,
                        status: 'active',
                        updatedAt: nowIso,
                        sourceGroup: 'skill',
                        code: sk.code,
                        tier: sk.tier,
                        tierCode: sk.tierCode,
                        skillKind: sk.skillKind,
                        type: sk.type,
                        effectKind: sk.effectKind,
                        mp: Number(sk.mp) || 0,
                        passiveStat: sk.passiveStat,
                        passiveVal: sk.passiveVal,
                        meta: sk.meta,
                        spec: sk.spec ? deepClone(sk.spec) : undefined
                    });
                });

                BASE_ITEM_CATALOG.forEach(it => {
                    const cat = it.slot === 'weapon' ? 'WEAPON' : (ARMOR_GEAR_IDS.has(it.id) ? 'ARMOR' : 'ITEM');
                    list.push({
                        id: it.id,
                        name: it.name,
                        icon: cat === 'WEAPON' ? '⚔️' : (cat === 'ARMOR' ? '🛡️' : '🧿'),
                        category: cat,
                        price: Number(it.price) || 0,
                        effect: it.desc || '',
                        effectType: 'stats',
                        effectValue: inferGearEffectValue(it),
                        activeDurationSec: 0,
                        cooldownSec: 0,
                        status: 'active',
                        updatedAt: nowIso,
                        sourceGroup: 'gear',
                        code: it.code,
                        slot: it.slot,
                        tier: it.tier,
                        tierCode: it.tierCode,
                        statLabel: it.statLabel,
                        stats: it.stats ? deepClone(it.stats) : {},
                        bonus: it.bonus ? deepClone(it.bonus) : undefined
                    });
                });

                BASE_EXCLUSIVE_SCROLL_CATALOG.forEach(sc => {
                    list.push({
                        id: sc.id,
                        name: sc.name,
                        icon: sc.icon || '⚡',
                        category: 'ITEM',
                        price: 0,
                        effect: sc.desc || '',
                        effectType: 'atk_flat',
                        effectValue: Number(sc.atkFlat) || 500,
                        activeDurationSec: Number(sc.durationSec) || 120,
                        cooldownSec: 0,
                        status: 'active',
                        updatedAt: nowIso,
                        sourceGroup: 'scroll',
                        element: sc.element || 'Petir',
                        shortDesc: sc.shortDesc || '',
                        exclusiveRedeemOnly: Boolean(sc.exclusiveRedeemOnly),
                        noSell: Boolean(sc.noSell),
                        protected: Boolean(sc.protected)
                    });
                });

                BASE_BLACK_MARKET_CATALOG.forEach(bm => {
                    list.push({
                        id: bm.id,
                        name: bm.name,
                        icon: '🕶️',
                        category: 'ITEM',
                        price: Number(bm.basePrice) || 0,
                        effect: bm.desc || '',
                        effectType: 'special',
                        effectValue: Number(bm.qty) || 1,
                        activeDurationSec: 0,
                        cooldownSec: 0,
                        status: 'active',
                        updatedAt: nowIso,
                        sourceGroup: 'blackmarket',
                        rewardKind: bm.rewardKind,
                        key: bm.key,
                        qty: Number(bm.qty) || 1,
                        maxStock: Number(bm.maxStock) || 1
                    });
                });

                BASE_LEGACY_SHOP_ITEMS.forEach(lg => {
                    list.push({
                        id: lg.id,
                        name: lg.name,
                        icon: '🏛️',
                        category: 'ITEM',
                        price: Number(lg.cost) || 0,
                        effect: lg.desc || '',
                        effectType: 'special',
                        effectValue: Number(lg.qty) || 1,
                        activeDurationSec: 0,
                        cooldownSec: 0,
                        status: 'active',
                        updatedAt: nowIso,
                        sourceGroup: 'legacy',
                        kind: lg.kind,
                        className: lg.className,
                        key: lg.key,
                        qty: lg.qty
                    });
                });

                return list;
            }

            function getLegacySeedMap() {
                if (!legacySeedMap) {
                    legacySeedMap = Object.create(null);
                    buildLegacyCatalogSeedList().forEach(item => {
                        legacySeedMap[item.id] = item;
                    });
                }
                return legacySeedMap;
            }

            function normalizeKvRecord(raw, fallbackId = '') {
                if (!raw || typeof raw !== 'object') return null;
                const id = String(raw.id || fallbackId || '').trim();
                if (!id) return null;
                const seed = getLegacySeedMap()[id] || null;
                const catRaw = String(raw.category || (seed && seed.category) || 'ITEM').trim().toUpperCase();
                const category = VALID_CATEGORIES.has(catRaw) ? catRaw : 'ITEM';
                const statusRaw = String(raw.status || 'active').trim().toLowerCase();
                const status = VALID_STATUSES.has(statusRaw) ? statusRaw : 'active';
                const merged = seed ? { ...deepClone(seed), ...deepClone(raw) } : deepClone(raw);
                merged.id = id;
                merged.name = String(merged.name || id).trim() || id;
                merged.icon = String(merged.icon || (category === 'POTION' ? '🧪' : (category === 'SKILL' ? '⚡' : (category === 'WEAPON' ? '⚔️' : (category === 'ARMOR' ? '🛡️' : '📦'))))).trim();
                merged.category = category;
                merged.price = Math.max(0, Math.round(Number(merged.price) || 0));
                merged.effect = String(merged.effect != null ? merged.effect : (merged.desc || '')).trim();
                merged.effectType = String(merged.effectType || 'special').trim();
                merged.effectValue = Number.isFinite(Number(merged.effectValue)) ? Number(merged.effectValue) : 0;
                merged.activeDurationSec = Math.max(0, Number(merged.activeDurationSec) || 0);
                merged.cooldownSec = Math.max(0, Number(merged.cooldownSec) || 0);
                merged.status = status;
                merged.updatedAt = typeof merged.updatedAt === 'string' && merged.updatedAt ? merged.updatedAt : new Date().toISOString();
                if (seed && !merged.sourceGroup) merged.sourceGroup = seed.sourceGroup;
                return merged;
            }

            function inferStatsFromKvRecord(rec, seed) {
                const stats = (rec.stats && typeof rec.stats === 'object' && Object.keys(rec.stats).length > 0)
                    ? deepClone(rec.stats)
                    : (seed && seed.stats ? deepClone(seed.stats) : {});
                const seedVal = seed ? Number(seed.effectValue) || 0 : 0;
                const newVal = Number(rec.effectValue) || 0;
                const hasExplicitCustomStats = Boolean(rec.stats && typeof rec.stats === 'object' && seed && JSON.stringify(rec.stats) !== JSON.stringify(seed.stats || {}));

                if (!hasExplicitCustomStats && newVal > 0 && (!seed || newVal !== seedVal)) {
                    const keys = Object.keys(stats);
                    if (keys.length === 1) {
                        stats[keys[0]] = Math.max(1, Math.round(newVal));
                    } else if (keys.length > 1 && seedVal > 0) {
                        const ratio = newVal / seedVal;
                        keys.forEach(k => {
                            stats[k] = Math.max(1, Math.round((Number(stats[k]) || 1) * ratio));
                        });
                    } else if (keys.length === 0) {
                        if (rec.effectType === 'atk_flat' || rec.category === 'WEAPON') stats.atk = Math.max(1, Math.round(newVal));
                        else if (rec.category === 'ARMOR') stats.def = Math.max(1, Math.round(newVal));
                        else stats.atk = Math.max(1, Math.round(newVal));
                    }
                } else if (Object.keys(stats).length === 0 && (!rec.bonus || Object.keys(rec.bonus).length === 0) && newVal > 0) {
                    if (rec.category === 'WEAPON' || rec.effectType === 'atk_flat') stats.atk = Math.max(1, Math.round(newVal));
                    else if (rec.category === 'ARMOR') stats.def = Math.max(1, Math.round(newVal));
                    else stats.vit = Math.max(1, Math.round(newVal));
                }
                return stats;
            }

            function resolveTierAndCode(rawTierVal, fallbackTier = 'Klasik') {
                const tStr = String(rawTierVal != null ? rawTierVal : '').trim();
                if (!tStr) return { tier: fallbackTier, tierCode: '' };
                const lower = tStr.toLowerCase();
                const map = {
                    'tier i': { tier: 'Tier I', tierCode: 't1' },
                    't1': { tier: 'Tier I', tierCode: 't1' },
                    'tier ii': { tier: 'Tier II', tierCode: 't2' },
                    't2': { tier: 'Tier II', tierCode: 't2' },
                    'tier iii': { tier: 'Tier III', tierCode: 't3' },
                    't3': { tier: 'Tier III', tierCode: 't3' },
                    'tier iv': { tier: 'Tier IV', tierCode: 't4' },
                    't4': { tier: 'Tier IV', tierCode: 't4' },
                    'tier v': { tier: 'Tier V', tierCode: 't5' },
                    't5': { tier: 'Tier V', tierCode: 't5' },
                    'klasik': { tier: 'Klasik', tierCode: '' },
                    'classic': { tier: 'Klasik', tierCode: '' }
                };
                if (map[lower]) return map[lower];
                return { tier: tStr, tierCode: '' };
            }

            function toSkillCatalogEntry(rec, seed) {
                const base = seed ? BASE_SKILL_CATALOG.find(s => s.id === rec.id) : null;
                const explicitEffectTypes = ['passive', 'dmg_phys', 'dmg_mag', 'heal', 'buff'];
                const hasExplicitSkillEffect = explicitEffectTypes.includes(rec.effectType);
                const isPassive = hasExplicitSkillEffect
                    ? rec.effectType === 'passive'
                    : (rec.type === 'Pasif' || rec.skillKind === 'Pasif');
                const skillType = isPassive ? 'Pasif' : 'Aktif';
                const effectKind = isPassive
                    ? 'dmg_phys'
                    : (['dmg_phys', 'dmg_mag', 'heal', 'buff'].includes(rec.effectType)
                        ? rec.effectType
                        : (['dmg_phys', 'dmg_mag', 'heal', 'buff'].includes(rec.effectKind) ? rec.effectKind : 'dmg_phys'));
                const cdSec = isPassive ? 0 : Math.max(0, Number(rec.cooldownSec != null ? rec.cooldownSec : (base ? base.cdSec : 0)) || 0);
                const mpVal = skillType === 'Pasif' ? 0 : Math.max(0, Math.round(Number(rec.mp != null ? rec.mp : (base ? base.mp : 0)) || 0));
                const skillKind = isPassive
                    ? 'Pasif'
                    : (effectKind === 'heal'
                        ? 'Heal'
                        : (effectKind === 'buff'
                            ? 'Buff'
                            : ((rec.skillKind && rec.skillKind !== 'Pasif') ? rec.skillKind : 'Aktif')));
                const tierRaw = rec.tier !== undefined ? rec.tier : (base ? base.tier : '');
                const { tier, tierCode } = resolveTierAndCode(tierRaw, 'Klasik');

                const typeChangedFromSeed = Boolean(seed && String(rec.effectType) !== String(seed.effectType));
                let spec = typeChangedFromSeed
                    ? null
                    : (rec.spec ? deepClone(rec.spec) : (base && base.spec ? deepClone(base.spec) : null));
                let passiveStat = rec.passiveStat || (base && base.passiveStat) || 'atk';
                let passiveVal = Math.max(1, Math.round(Number(rec.passiveVal != null ? rec.passiveVal : (base && base.passiveVal ? base.passiveVal : rec.effectValue || 10)) || 1));
                const customStats = (rec.stats && typeof rec.stats === 'object' && Object.keys(rec.stats).length > 0)
                    ? deepClone(rec.stats)
                    : null;

                const seedChanged = !seed || Number(rec.effectValue) !== Number(seed.effectValue) || Number(rec.activeDurationSec) !== Number(seed.activeDurationSec) || typeChangedFromSeed || Boolean(customStats);
                if (seedChanged) {
                    const ev = Number(rec.effectValue) || 0;
                    const durSec = Number(rec.activeDurationSec) || 0;
                    if (isPassive) {
                        if (spec && typeof spec === 'object') {
                            if (spec.statMultAll != null && ev > 0) spec.statMultAll = ev / 100;
                            else if (spec.statMultMap && ev > 0) {
                                const firstK = Object.keys(spec.statMultMap)[0];
                                if (firstK) spec.statMultMap[firstK] = ev / 100;
                            } else if (spec.maxHpMultBonus != null && ev > 0) spec.maxHpMultBonus = ev / 100;
                            else if (spec.critRateBonus != null && ev > 0) spec.critRateBonus = ev;
                            else if (spec.goldMultBonus != null && ev > 0) spec.goldMultBonus = ev / 100;
                            else if (spec.cdrPct != null && ev > 0) spec.cdrPct = Math.min(0.6, ev / 100);
                            else if (spec.bossDmgBonus != null && ev > 0) spec.bossDmgBonus = ev / 100;
                            else if (spec.towerDmgBonus != null && ev > 0) spec.towerDmgBonus = ev / 100;
                            else if (spec.mpRegenPerSec != null && ev > 0) spec.mpRegenPerSec = ev / 100;
                        } else if (ev > 0) {
                            passiveVal = Math.round(ev);
                        }
                    } else if (effectKind === 'heal') {
                        spec = spec || {};
                        if (ev > 0) spec.healPct = ev > 1 ? ev / 100 : ev;
                        if (durSec > 0) { spec.hotTurns = durSec; spec.hotPct = spec.hotPct || 0.05; }
                    } else if (effectKind === 'buff') {
                        spec = spec || {};
                        spec.buffTurns = durSec > 0 ? Math.max(1, Math.round(durSec / 3)) : (spec.buffTurns || 3);
                        if (customStats) {
                            const nextMultMap = {};
                            Object.keys(customStats).forEach(k => {
                                const v = Number(customStats[k]) || 0;
                                if (v > 0) nextMultMap[k] = v > 1 ? v / 100 : v;
                            });
                            if (Object.keys(nextMultMap).length > 0) spec.statMultMap = nextMultMap;
                        } else if (ev > 0) {
                            const pct = ev > 1 ? ev / 100 : ev;
                            if (spec.statMultMap) {
                                const keys = Object.keys(spec.statMultMap);
                                if (keys.length > 0) spec.statMultMap[keys[0]] = pct;
                            } else if (spec.shieldMaxHpPct != null) {
                                spec.shieldMaxHpPct = pct;
                            } else if (spec.dmgReductionPct != null) {
                                spec.dmgReductionPct = Math.min(0.85, pct);
                            } else if (spec.reflectPct != null) {
                                spec.reflectPct = pct;
                            } else {
                                spec.statMultAll = pct;
                            }
                        }
                    } else {
                        spec = spec || {};
                        if (!base || !base.spec || typeChangedFromSeed) spec.scaleByEffectKind = true;
                        if (ev > 0) spec.atkMult = ev >= 10 ? ev / 100 : Math.max(0.1, ev);
                    }
                }

                const meta = isPassive
                    ? 'Pasif • Permanen'
                    : `Aktif • ${mpVal} MP${cdSec > 0 ? ` • CD ${cdSec}s` : ''}`;

                return {
                    id: rec.id,
                    code: rec.code || rec.id,
                    tierCode,
                    tier,
                    skillKind,
                    type: skillType,
                    effectKind,
                    mp: mpVal,
                    cdSec,
                    price: rec.price,
                    name: rec.name,
                    icon: rec.icon || '⚡',
                    meta,
                    desc: rec.effect || (base ? base.desc : ''),
                    passiveStat,
                    passiveVal,
                    stats: customStats || undefined,
                    spec: spec || undefined
                };
            }

            function rebuildActiveCatalogsFromKv() {
                const seedMap = getLegacySeedMap();
                const ecoObj = (typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.getEcosystem === 'function')
                    ? ALTA_ECOSYSTEM.getEcosystem()
                    : null;
                const isAntiRespawn = Boolean(catalogEmptyMode || (ecoObj && ecoObj.antiRespawnAll));
                const mergedIds = (isAntiRespawn || Object.keys(kvRecordsById).length > 0)
                    ? new Set([...Object.keys(kvRecordsById)])
                    : new Set([...Object.keys(seedMap)]);

                const nextPotions = [];
                const nextAlchemy = [];
                const nextSkills = [];
                const nextItems = [];
                const nextDisabledGear = Object.create(null);
                const nextScrolls = [];
                const nextBm = [];
                const nextLegacy = [];
                const nextCustomConsumables = [];
                const nextDeleted = new Set();
                const nextDisabled = new Set();

                mergedIds.forEach(id => {
                    const seed = seedMap[id] || null;
                    const rawRec = kvRecordsById[id] || seed;
                    const rec = normalizeKvRecord(rawRec, id);
                    if (!rec) return;

                    if (rec.status === 'deleted') {
                        nextDeleted.add(id);
                        return;
                    }
                    if (rec.status === 'disabled') {
                        nextDisabled.add(id);
                        const sgDis = rec.sourceGroup || (seed && seed.sourceGroup) || '';
                        if (
                            sgDis === 'gear' ||
                            rec.category === 'WEAPON' ||
                            rec.category === 'ARMOR' ||
                            rec.slot === 'weapon' ||
                            rec.slot === 'artifact' ||
                            rec.effectType === 'stats'
                        ) {
                            const baseDis = BASE_ITEM_CATALOG.find(x => x.id === id) || {};
                            const slotDis = rec.category === 'WEAPON' ? 'weapon' : (rec.category === 'ARMOR' ? 'artifact' : (rec.slot || baseDis.slot || 'artifact'));
                            const statsDis = inferStatsFromKvRecord(rec, seed);
                            const bonusDis = (rec.bonus && typeof rec.bonus === 'object') ? deepClone(rec.bonus) : (baseDis.bonus ? deepClone(baseDis.bonus) : undefined);
                            const tierInfoDis = resolveTierAndCode(rec.tier !== undefined ? rec.tier : baseDis.tier, '');
                            nextDisabledGear[id] = {
                                ...baseDis,
                                id: rec.id,
                                code: rec.code || baseDis.code,
                                slot: slotDis,
                                category: rec.category,
                                tier: tierInfoDis.tier,
                                tierCode: tierInfoDis.tierCode,
                                name: rec.name,
                                icon: rec.icon || (slotDis === 'weapon' ? '⚔️' : '🧿'),
                                stats: statsDis,
                                bonus: bonusDis,
                                statLabel: baseDis.statLabel || '',
                                price: rec.price,
                                desc: rec.effect || baseDis.desc || ''
                            };
                        }
                        return;
                    }

                    const sg = rec.sourceGroup || (seed && seed.sourceGroup) || '';

                    if (sg === 'scroll') {
                        const base = BASE_EXCLUSIVE_SCROLL_CATALOG.find(x => x.id === id) || {};
                        const durSec = Math.max(1, Number(rec.activeDurationSec) || base.durationSec || 120);
                        const atkFlat = Math.max(0, Number(rec.effectValue) || base.atkFlat || 500);
                        nextScrolls.push({
                            ...base,
                            id: rec.id,
                            name: rec.name,
                            icon: rec.icon || base.icon || '⚡',
                            element: rec.element || base.element || 'Petir',
                            atkFlat,
                            durationSec: durSec,
                            durationMs: durSec * 1000,
                            exclusiveRedeemOnly: rec.exclusiveRedeemOnly !== undefined ? Boolean(rec.exclusiveRedeemOnly) : true,
                            noSell: rec.noSell !== undefined ? Boolean(rec.noSell) : true,
                            protected: rec.protected !== undefined ? Boolean(rec.protected) : true,
                            desc: rec.effect || base.desc || '',
                            shortDesc: rec.shortDesc || `+${atkFlat} ATK selama ${durSec}d waktu tempur`,
                            price: rec.price
                        });
                    } else if (sg === 'alchemy' || id === 'o2' || id === 'elixir') {
                        const base = BASE_ALCHEMY_POTIONS.find(x => x.id === id) || {};
                        nextAlchemy.push({
                            ...base,
                            id: rec.id,
                            name: rec.name,
                            icon: rec.icon || base.icon || '⚗️',
                            price: rec.price,
                            effectType: rec.effectType || base.effectType || 'heal',
                            effectValue: Number(rec.effectValue) || base.effectValue || 25,
                            activeDurationSec: Number(rec.activeDurationSec) || base.activeDurationSec || 0,
                            desc: rec.effect || base.desc || ''
                        });
                    } else if (rec.category === 'POTION' || sg === 'potion') {
                        nextPotions.push({
                            id: rec.id,
                            name: rec.name,
                            icon: rec.icon || '🧪',
                            price: rec.price,
                            effectType: rec.effectType || (id === 'mp' ? 'mp_pct' : 'hp_pct'),
                            effectValue: Number(rec.effectValue) || 40,
                            activeDurationSec: Number(rec.activeDurationSec) || 0,
                            cooldownSec: Number(rec.cooldownSec) || 0,
                            desc: rec.effect || '',
                            isCustomKv: !BASE_POTIONS.some(bp => bp.id === rec.id)
                        });
                    } else if (rec.category === 'SKILL' || sg === 'skill') {
                        nextSkills.push(toSkillCatalogEntry(rec, seed));
                    } else if (sg === 'blackmarket') {
                        const base = BASE_BLACK_MARKET_CATALOG.find(x => x.id === id) || {};
                        nextBm.push({
                            ...base,
                            id: rec.id,
                            name: rec.name,
                            icon: rec.icon || '🕶️',
                            basePrice: rec.price,
                            maxStock: Number(rec.maxStock) || base.maxStock || 2,
                            rewardKind: rec.rewardKind || base.rewardKind || 'material',
                            key: rec.key || base.key || 'elemShards',
                            qty: Number(rec.qty) || base.qty || 1,
                            desc: rec.effect || base.desc || ''
                        });
                    } else if (sg === 'legacy') {
                        const base = BASE_LEGACY_SHOP_ITEMS.find(x => x.id === id) || {};
                        nextLegacy.push({
                            ...base,
                            id: rec.id,
                            name: rec.name,
                            icon: rec.icon || '🏛️',
                            cost: rec.price,
                            kind: rec.kind || base.kind || 'material',
                            className: rec.className || base.className,
                            key: rec.key || base.key,
                            qty: rec.qty != null ? rec.qty : base.qty,
                            desc: rec.effect || base.desc || ''
                        });
                    } else if (
                        sg === 'gear' ||
                        rec.category === 'WEAPON' ||
                        rec.category === 'ARMOR' ||
                        rec.slot === 'weapon' ||
                        rec.slot === 'artifact' ||
                        (rec.stats && Object.keys(rec.stats).length > 0) ||
                        (rec.bonus && Object.keys(rec.bonus).length > 0) ||
                        rec.effectType === 'stats'
                    ) {
                        const base = BASE_ITEM_CATALOG.find(x => x.id === id) || {};
                        const slot = rec.category === 'WEAPON' ? 'weapon' : (rec.category === 'ARMOR' ? 'artifact' : (rec.slot || base.slot || 'artifact'));
                        const stats = inferStatsFromKvRecord(rec, seed);
                        const bonus = (rec.bonus && typeof rec.bonus === 'object') ? deepClone(rec.bonus) : (base.bonus ? deepClone(base.bonus) : undefined);
                        const hasBaseStatLabel = Boolean(base.statLabel && JSON.stringify(stats) === JSON.stringify(base.stats || {}) && JSON.stringify(bonus || {}) === JSON.stringify(base.bonus || {}));
                        const gearTierInfo = resolveTierAndCode(rec.tier !== undefined ? rec.tier : base.tier, '');
                        nextItems.push({
                            ...base,
                            id: rec.id,
                            code: rec.code || base.code,
                            slot,
                            category: rec.category,
                            tier: gearTierInfo.tier,
                            tierCode: gearTierInfo.tierCode,
                            name: rec.name,
                            icon: rec.icon || (slot === 'weapon' ? '⚔️' : '🧿'),
                            stats,
                            bonus,
                            statLabel: hasBaseStatLabel ? base.statLabel : '',
                            price: rec.price,
                            desc: rec.effect || base.desc || ''
                        });
                    } else {
                        nextCustomConsumables.push({
                            id: rec.id,
                            name: rec.name,
                            icon: rec.icon || '🎁',
                            category: rec.category || 'ITEM',
                            price: rec.price,
                            effectType: rec.effectType || 'special',
                            effectValue: Number(rec.effectValue) || 0,
                            activeDurationSec: Number(rec.activeDurationSec) || 0,
                            cooldownSec: Number(rec.cooldownSec) || 0,
                            desc: rec.effect || ''
                        });
                    }
                });

                POTIONS = nextPotions;
                ALCHEMY_POTIONS = nextAlchemy;
                SKILL_CATALOG = nextSkills;
                ITEM_CATALOG = nextItems;
                disabledGearById = nextDisabledGear;
                EXCLUSIVE_SCROLL_CATALOG = nextScrolls;
                BLACK_MARKET_CATALOG = nextBm;
                LEGACY_SHOP_ITEMS = nextLegacy;
                CUSTOM_CONSUMABLE_CATALOG = nextCustomConsumables;
                deletedIds = nextDeleted;
                disabledIds = nextDisabled;
            }

            function saveCacheSync() {
                try {
                    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify({
                        savedAt: Date.now(),
                        records: kvRecordsById
                    }));
                } catch (e) {}
            }

            function hydrateFromCacheSync() {
                try {
                    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
                    if (raw) {
                        const parsed = JSON.parse(raw);
                        if (parsed && parsed.records && typeof parsed.records === 'object') {
                            const nextMap = Object.create(null);
                            Object.keys(parsed.records).forEach(id => {
                                const rec = normalizeKvRecord(parsed.records[id], id);
                                if (rec) nextMap[rec.id] = rec;
                            });
                            kvRecordsById = nextMap;
                        }
                    }
                } catch (e) {}
                rebuildActiveCatalogsFromKv();
            }

            function parseListEntries(payload) {
                let rawArr = null;
                if (Array.isArray(payload)) rawArr = payload;
                else if (payload && Array.isArray(payload.keys)) rawArr = payload.keys;
                else if (payload && Array.isArray(payload.result)) rawArr = payload.result;
                else if (payload && Array.isArray(payload.items)) rawArr = payload.items;
                else if (payload && payload.data && Array.isArray(payload.data)) rawArr = payload.data;
                if (!rawArr) return null;

                const out = [];
                rawArr.forEach(entry => {
                    if (typeof entry === 'string') {
                        if (entry.startsWith(KV_KEY_PREFIX)) out.push({ key: entry, value: undefined });
                        else if (entry) out.push({ key: `${KV_KEY_PREFIX}${entry}`, value: undefined });
                    } else if (entry && typeof entry === 'object') {
                        const keyName = String(entry.key || entry.name || (entry.id ? `${KV_KEY_PREFIX}${entry.id}` : '')).trim();
                        if (!keyName) return;
                        let val = entry.value !== undefined ? entry.value : (entry.id ? entry : undefined);
                        if (typeof val === 'string') {
                            try { val = JSON.parse(val); } catch (e) {}
                        }
                        out.push({ key: keyName.startsWith(KV_KEY_PREFIX) ? keyName : `${KV_KEY_PREFIX}${keyName}`, value: val });
                    }
                });
                return out;
            }

            function parseGetValue(payload) {
                if (payload == null) return null;
                let v = payload;
                if (typeof v === 'object' && v.value !== undefined) v = v.value;
                else if (typeof v === 'object' && v.data !== undefined) v = v.data;
                else if (typeof v === 'object' && v.result !== undefined) v = v.result;
                if (typeof v === 'string') {
                    try { v = JSON.parse(v); } catch (e) { return null; }
                }
                return (v && typeof v === 'object') ? v : null;
            }

            async function runPool(items, limit, worker) {
                const queue = items.slice();
                const workers = [];
                for (let i = 0; i < Math.min(limit, queue.length); i++) {
                    workers.push((async () => {
                        while (queue.length > 0) {
                            const next = queue.shift();
                            await worker(next);
                        }
                    })());
                }
                await Promise.all(workers);
            }

            async function fetchKvJson(url, opts = {}) {
                const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
                try {
                    const res = await fetch(url, {
                        ...opts,
                        signal: ctrl ? ctrl.signal : undefined
                    });
                    const text = await res.text();
                    let json = null;
                    try { json = text ? JSON.parse(text) : null; } catch (e) {}
                    return { ok: res.ok, status: res.status, json, text };
                } finally {
                    if (timer) clearTimeout(timer);
                }
            }

            async function syncCatalogFromKv(options = {}) {
                if (!options.forcePreReady && typeof isStateReady !== 'undefined' && !isStateReady) {
                    return { ok: false, deferred: true, reason: 'Menunggu verifikasi save lokal & ALTA-Chain startup.' };
                }
                if (syncPromise) return syncPromise;
                const minInterval = Number(options.minIntervalMs) || 0;
                if (!options.force && minInterval > 0 && syncedOnce && (Date.now() - lastSyncAt) < minInterval) {
                    return { ok: true, cached: true, totalKv: Object.keys(kvRecordsById).length };
                }
                syncPromise = (async () => {
                    lastSyncError = null;
                    let entries = null;
                    let gdCfg = null;
                    try {
                        const rawGd = localStorage.getItem('ALTA_GDRIVE_CFG_CACHE');
                        if (rawGd) gdCfg = JSON.parse(rawGd);
                    } catch (e) {}

                    // 1. Cek Ecosystem antiRespawnAll & Katalog Live dari Edge Cache / Worker (0-KV) / GitHub Raw
                    let antiRespawn = false;
                    try {
                        const ecoRes = await fetchKvJson(`${KV_BASE_URL}/api/ecosystem?t=${Date.now()}`, { method: 'GET', cache: 'no-store' });
                        if (ecoRes.ok && ecoRes.json && ecoRes.json.ecosystem && ecoRes.json.ecosystem.antiRespawnAll) {
                            antiRespawn = true;
                        }
                    } catch (_) {}

                    if (!options.forceKvList && gdCfg && gdCfg.catalogCacheEnabled !== false && gdCfg.catalogFileId) {
                        try {
                            const edgeRes = await fetchKvJson(`${KV_BASE_URL}/catalog/edge-cache?fileId=${encodeURIComponent(gdCfg.catalogFileId)}&t=${Date.now()}`, { method: 'GET', cache: 'no-store' });
                            if (edgeRes.ok && edgeRes.json) {
                                if (edgeRes.json.antiRespawnAll) antiRespawn = true;
                                if (Array.isArray(edgeRes.json.items)) {
                                    entries = parseListEntries(edgeRes.json.items);
                                }
                            }
                        } catch (e) {}
                    }

                    if (!entries) {
                        try {
                            const apiRes = await fetchKvJson(`${KV_BASE_URL}/api/catalog?t=${Date.now()}`, { method: 'GET', cache: 'no-store' });
                            if (apiRes.ok && apiRes.json) {
                                if (apiRes.json.antiRespawnAll) antiRespawn = true;
                                if (Array.isArray(apiRes.json.items)) {
                                    entries = parseListEntries(apiRes.json.items);
                                } else if (apiRes.json.records && typeof apiRes.json.records === 'object') {
                                    entries = Object.keys(apiRes.json.records).map(k => ({ key: `${KV_KEY_PREFIX}${k}`, value: apiRes.json.records[k] }));
                                }
                            }
                        } catch (_) {}
                    }

                    if (!entries) {
                        try {
                            const ghRes = await fetchKvJson(`https://raw.githubusercontent.com/konhi-px/SISTEM_ALTA/main/catalog.json?t=${Date.now()}`, { method: 'GET', cache: 'no-store' });
                            if (ghRes.ok && ghRes.json) {
                                if (ghRes.json.antiRespawnAll) antiRespawn = true;
                                if (Array.isArray(ghRes.json.items)) {
                                    entries = parseListEntries(ghRes.json.items);
                                } else if (Array.isArray(ghRes.json)) {
                                    entries = parseListEntries(ghRes.json);
                                }
                            }
                        } catch (_) {}
                    }

                    if (!entries) {
                        entries = [];
                    }

                    catalogEmptyMode = Boolean(antiRespawn && entries.length === 0);
                    const nextMap = Object.create(null);

                    entries.forEach(e => {
                        const rawId = e.key.startsWith(KV_KEY_PREFIX) ? e.key.slice(KV_KEY_PREFIX.length) : e.key;
                        if (e.value && typeof e.value === 'object') {
                            const norm = normalizeKvRecord(e.value, rawId);
                            if (norm) nextMap[norm.id] = norm;
                        }
                    });

                    kvRecordsById = nextMap;
                    syncedOnce = true;
                    lastSyncAt = Date.now();
                    saveCacheSync();
                    rebuildActiveCatalogsFromKv();

                    const reconciled = reconcilePlayerWithKvCatalog({ forcePurgeOwned: false });
                    if (reconciled) {
                        if (typeof ALTA_VAULT !== 'undefined' && ALTA_VAULT.isBootVerified()) {
                            await ALTA_VAULT.sealCommit(
                                'item',
                                'Re-Seal Merkle ALTA-Chain Pasca Sinkronisasi Katalog',
                                { userAction: false, forceOverwrite: true, forceBackup: true }
                            );
                        } else if (typeof isStateFullyReadyForSave === 'function' && isStateFullyReadyForSave(worldState)) {
                            flushSave({ userAction: false, forceOverwrite: true });
                        }
                    }
                    refreshGameUiAfterSync();
                    return { ok: true, totalKv: Object.keys(kvRecordsById).length, imported: 0, reconciled };
                })().catch(async err => {
                    lastSyncError = err && err.message ? err.message : String(err);
                    if (!syncedOnce && Object.keys(kvRecordsById).length === 0) {
                        hydrateFromCacheSync();
                        refreshGameUiAfterSync();
                    } else {
                        rebuildActiveCatalogsFromKv();
                    }
                    return { ok: false, error: lastSyncError };
                }).finally(() => {
                    syncPromise = null;
                });
                return syncPromise;
            }

            function reconcilePlayerWithKvCatalog(opts = {}) {
                if (typeof isStateReady !== 'undefined' && !isStateReady) return false;
                if (typeof worldState === 'undefined' || !worldState || !worldState.player) return false;
                if ((typeof migrationAborted !== 'undefined' && migrationAborted) || (typeof higherSchemaBlocked !== 'undefined' && higherSchemaBlocked)) return false;
                const c = worldState.player;
                let changed = false;

                // Item yang sudah dimiliki pemain di tas/save TIDAK PERNAH dihapus meski katalog global dikosongkan ke 0.
                if (opts && opts.forcePurgeOwned === true && deletedIds.size > 0) {
                    if (Array.isArray(c.items)) {
                        const filtered = c.items.filter(id => !deletedIds.has(id));
                        if (filtered.length !== c.items.length) { c.items = filtered; changed = true; }
                    }
                    if (c.equip && typeof c.equip === 'object') {
                        if (c.equip.weapon && deletedIds.has(c.equip.weapon)) { c.equip.weapon = null; changed = true; }
                        if (c.equip.artifact && deletedIds.has(c.equip.artifact)) { c.equip.artifact = null; changed = true; }
                    }
                    if (c.fused && typeof c.fused === 'object') {
                        Object.keys(c.fused).forEach(id => {
                            if (deletedIds.has(id) || !(c.items || []).includes(id)) { delete c.fused[id]; changed = true; }
                        });
                    }
                    if (c.aetherMutations && typeof c.aetherMutations === 'object') {
                        Object.keys(c.aetherMutations).forEach(id => {
                            if (deletedIds.has(id) || !(c.items || []).includes(id)) { delete c.aetherMutations[id]; changed = true; }
                        });
                    }
                    if (Array.isArray(c.skills)) {
                        const removedRuntimeIds = new Set();
                        const keptSkills = c.skills.filter(s => {
                            const cid = s && s.catalogId;
                            if (cid && deletedIds.has(cid)) {
                                removedRuntimeIds.add(String(s.id));
                                return false;
                            }
                            return true;
                        });
                        if (keptSkills.length !== c.skills.length) {
                            c.skills = keptSkills;
                            changed = true;
                        }
                        if (removedRuntimeIds.size > 0 && Array.isArray(c.skillComboSlots)) {
                            const nextCombo = c.skillComboSlots.filter(id => !removedRuntimeIds.has(String(id)));
                            if (nextCombo.length !== c.skillComboSlots.length) {
                                c.skillComboSlots = nextCombo;
                                changed = true;
                            }
                        }
                    }
                    if (Array.isArray(c.buildPresets)) {
                        const activeSkillIdSet = new Set((c.skills || []).map(s => String(s.id)));
                        c.buildPresets.forEach(pr => {
                            if (!pr || typeof pr !== 'object') return;
                            if (pr.weapon && deletedIds.has(pr.weapon)) { pr.weapon = null; changed = true; }
                            if (pr.artifact && deletedIds.has(pr.artifact)) { pr.artifact = null; changed = true; }
                            if (Array.isArray(pr.comboSlots)) {
                                const nc = pr.comboSlots.filter(id => activeSkillIdSet.has(String(id)));
                                if (nc.length !== pr.comboSlots.length) { pr.comboSlots = nc; changed = true; }
                            }
                        });
                    }
                    if (c.potions && typeof c.potions === 'object') {
                        Object.keys(c.potions).forEach(k => {
                            if (deletedIds.has(k)) { delete c.potions[k]; changed = true; }
                        });
                    }
                    if (c.consumables && typeof c.consumables === 'object') {
                        Object.keys(c.consumables).forEach(k => {
                            if (deletedIds.has(k)) { delete c.consumables[k]; changed = true; }
                        });
                    }
                    if (Array.isArray(c.customInventory)) {
                        const nextCustom = c.customInventory.filter(ci => ci && !deletedIds.has(ci.id));
                        if (nextCustom.length !== c.customInventory.length) {
                            c.customInventory = nextCustom;
                            changed = true;
                        }
                    }
                    if (Array.isArray(c.legacyOwned)) {
                        const nextLeg = c.legacyOwned.filter(id => !deletedIds.has(id));
                        if (nextLeg.length !== c.legacyOwned.length) { c.legacyOwned = nextLeg; changed = true; }
                    }
                    if (c.activeCosmetic && deletedIds.has(c.activeCosmetic)) {
                        c.activeCosmetic = null;
                        changed = true;
                    }
                    if (worldState.scrollBuff && Array.isArray(worldState.scrollBuff.activeBuffs)) {
                        const nextSb = worldState.scrollBuff.activeBuffs.filter(b => b && !deletedIds.has(b.id));
                        if (nextSb.length !== worldState.scrollBuff.activeBuffs.length) {
                            worldState.scrollBuff.activeBuffs = nextSb;
                            changed = true;
                        }
                    }
                }

                // 2. Sinkronkan efek/nama/biaya/CD skill milik pemain yang sudah diedit Admin di KV
                if (Array.isArray(c.skills)) {
                    c.skills.forEach(sk => {
                        if (!sk || !sk.catalogId) return;
                        const catSk = SKILL_CATALOG.find(k => k.id === sk.catalogId);
                        if (!catSk) return;
                        const nextSpecStr = catSk.spec ? JSON.stringify(catSk.spec) : '';
                        const curSpecStr = sk.spec ? JSON.stringify(sk.spec) : '';
                        const nextStatsStr = catSk.stats ? JSON.stringify(catSk.stats) : '';
                        const curStatsStr = sk.stats ? JSON.stringify(sk.stats) : '';
                        const isPurePassiveStat = catSk.type === 'Pasif' && !catSk.spec;
                        const passiveStatDiff = isPurePassiveStat && (
                            sk.passiveStat !== catSk.passiveStat ||
                            Number(sk.passiveVal || 0) !== Number(catSk.passiveVal || 0)
                        );
                        if (
                            sk.name !== catSk.name ||
                            sk.tier !== catSk.tier ||
                            (sk.tierCode || '') !== (catSk.tierCode || '') ||
                            sk.type !== catSk.type ||
                            sk.effectKind !== catSk.effectKind ||
                            Number(sk.mp) !== Number(catSk.mp) ||
                            Number(sk.cdSec || 0) !== Number(catSk.cdSec || 0) ||
                            String(sk.desc || '') !== String(catSk.desc || '') ||
                            passiveStatDiff ||
                            nextSpecStr !== curSpecStr ||
                            nextStatsStr !== curStatsStr
                        ) {
                            sk.name = catSk.name;
                            sk.tier = catSk.tier;
                            sk.tierCode = catSk.tierCode;
                            sk.skillKind = catSk.skillKind;
                            sk.type = catSk.type;
                            sk.effectKind = catSk.effectKind;
                            sk.mp = catSk.mp;
                            sk.cdSec = catSk.cdSec || 0;
                            sk.meta = catSk.meta || '';
                            sk.desc = catSk.desc || '';
                            sk.passiveStat = catSk.passiveStat;
                            sk.passiveVal = catSk.passiveVal;
                            if (catSk.stats) sk.stats = deepClone(catSk.stats);
                            else delete sk.stats;
                            if (catSk.spec) sk.spec = deepClone(catSk.spec);
                            else delete sk.spec;
                            changed = true;
                        }
                    });
                }

                // 3. Validasi equip slot sesuai kategori terbaru (misal admin ubah WEAPON <-> ARMOR)
                if (c.equip && typeof c.equip === 'object') {
                    ['weapon', 'artifact'].forEach(slot => {
                        const eqId = c.equip[slot];
                        if (!eqId) return;
                        const it = ITEM_CATALOG.find(x => x.id === eqId);
                        if (it && it.slot !== slot) {
                            c.equip[slot] = null;
                            if (!c.equip[it.slot]) c.equip[it.slot] = it.id;
                            changed = true;
                        }
                    });
                }

                return changed;
            }

            function refreshGameUiAfterSync() {
                try {
                    if (typeof renderStatic === 'function') renderStatic();
                    if (typeof renderTokoView === 'function') renderTokoView();
                    if (typeof renderCharsExtra === 'function') renderCharsExtra();
                    if (typeof renderDungeonView === 'function') renderDungeonView();
                    if (typeof syncPotionButtonsUI === 'function') syncPotionButtonsUI();
                    if (typeof syncBattleVitalsUI === 'function' && typeof worldState !== 'undefined' && worldState && worldState.activeBattle && !worldState.activeBattle.finished) {
                        syncBattleVitalsUI();
                    }
                    if (typeof renderSparring === 'function' && typeof sparringSession !== 'undefined' && sparringSession && !sparringSession.finished) {
                        renderSparring();
                    }
                } catch (e) {}
            }

            function isDeleted(id) { return deletedIds.has(String(id || '')); }
            function isDisabled(id) { return disabledIds.has(String(id || '')); }
            function getGearDef(id, allowOwnedFallback = false) {
                if (!id) return null;
                const found = (!isDeleted(id) && (ITEM_CATALOG.find(x => x.id === id) || disabledGearById[id])) || null;
                if (found) return found;
                if (allowOwnedFallback) return getFallbackItemMeta(id);
                return null;
            }
            function isPotionActive(id) {
                if (!id) return false;
                return POTIONS.some(p => p.id === id) || ALCHEMY_POTIONS.some(p => p.id === id);
            }
            function getPotionDef(id) {
                return POTIONS.find(p => p.id === id) || ALCHEMY_POTIONS.find(p => p.id === id) || null;
            }
            function getAlchemyDef(id) {
                return ALCHEMY_POTIONS.find(p => p.id === id) || null;
            }
            function getAllCustomConsumables() {
                return CUSTOM_CONSUMABLE_CATALOG;
            }

            function syncPotionButtonsUI() {
                const c = typeof worldState !== 'undefined' && worldState && worldState.player;
                ['hp', 'mp', 'elixir'].forEach(kind => {
                    const active = isPotionActive(kind);
                    const def = getPotionDef(kind);
                    const labelShort = kind === 'hp' ? 'HP' : (kind === 'mp' ? 'MP' : 'Elixir');
                    const iconTxt = def && def.icon ? def.icon : (kind === 'elixir' ? '✨' : '🧪');
                    [
                        { sel: `button[onclick="battleUsePotion('${kind}')"]`, spanId: `bt-potion-${kind}-n` },
                        { sel: `button[onclick="sparringUsePotion('${kind}')"]`, spanId: `sp-potion-${kind}-n` }
                    ].forEach(cfg => {
                        const btnEl = typeof document !== 'undefined' ? document.querySelector(cfg.sel) : null;
                        if (!btnEl) return;
                        btnEl.classList.toggle('hidden', !active);
                        if (active && def) {
                            const spanEl = document.getElementById(cfg.spanId);
                            const countVal = spanEl ? spanEl.textContent : ((c && c.potions && c.potions[kind]) || 0);
                            const displayTitle = def.name && def.name.length <= 16 ? def.name : `${labelShort}`;
                            btnEl.innerHTML = `${escapeHtml(iconTxt)} ${escapeHtml(displayTitle)} ×<span id="${cfg.spanId}">${escapeHtml(String(countVal))}</span>`;
                        }
                    });
                });

                // Render custom KV potions (selain hp/mp/o2/elixir) jika aktif
                const customPots = POTIONS.filter(p => p.isCustomKv);
                ['bt-custom-potions', 'sp-custom-potions'].forEach(boxId => {
                    const box = typeof document !== 'undefined' ? document.getElementById(boxId) : null;
                    if (!box) return;
                    const isSpar = boxId.startsWith('sp-');
                    if (!c || customPots.length === 0) {
                        box.classList.add('hidden');
                        box.innerHTML = '';
                        return;
                    }
                    const ownedOrActive = customPots.filter(p => ((c.potions && c.potions[p.id]) || 0) > 0);
                    if (ownedOrActive.length === 0) {
                        box.classList.add('hidden');
                        box.innerHTML = '';
                        return;
                    }
                    box.classList.remove('hidden');
                    const fnName = isSpar ? 'sparringUsePotion' : 'battleUsePotion';
                    box.innerHTML = ownedOrActive.map(p => {
                        const q = (c.potions && c.potions[p.id]) || 0;
                        const safeId = String(p.id).replace(/'/g, "\\'");
                        return `<button type="button" onclick="${fnName}('${safeId}')" class="sys-btn py-1.5 px-2 rounded font-bold text-[11px] text-amber-200 border-amber-400/50">${escapeHtml(p.icon || '🧪')} ${escapeHtml(p.name)} ×${q}</button>`;
                    }).join('');
                });
            }

            async function initAndSync() {
                await syncCatalogFromKv();
                // Sinkronisasi ulang ringan setiap 10 detik saat tab aktif agar edit Admin langsung live
                if (typeof setInterval === 'function' && !window.__altaKvPollStarted) {
                    window.__altaKvPollStarted = true;
                    setInterval(() => {
                        if (typeof document !== 'undefined' && document.hidden) return;
                        syncCatalogFromKv({ skipAutoImport: true });
                    }, 10000);
                }
            }

            return {
                KV_BASE_URL,
                KV_KEY_PREFIX,
                hydrateFromCacheSync,
                syncCatalogFromKv,
                refreshCatalog: () => syncCatalogFromKv({ skipAutoImport: true, force: true }),
                initAndSync,
                buildLegacyCatalogSeedList,
                rebuildActiveCatalogsFromKv,
                reconcilePlayerWithKvCatalog,
                refreshGameUiAfterSync,
                isDeleted,
                isDisabled,
                getGearDef,
                getFallbackItemMeta,
                isPotionActive,
                getPotionDef,
                getAlchemyDef,
                getAllCustomConsumables,
                syncPotionButtonsUI,
                get syncedOnce() { return syncedOnce; },
                get lastSyncAt() { return lastSyncAt; },
                get lastSyncError() { return lastSyncError; },
                get isCatalogEmptyMode() { return catalogEmptyMode; },
                getRecordsMap: () => ({ ...kvRecordsById }),
                getDeletedIds: () => Array.from(deletedIds),
                getDisabledIds: () => Array.from(disabledIds)
            };
        })();
        if (typeof window !== 'undefined') window.getFallbackItemMeta = ALTA_KV_CATALOG.getFallbackItemMeta;

        // Catatan Startup Aman: Katalog KV dimuat SETELAH save lokal & segel ALTA-Chain terverifikasi.

        /* ==========================================================================
           ALTA KUNCI AKUN PLAYER 1:1 (ANTI-RESET & PEMULIHAN CLOUD KV)
           ========================================================================== */
        const ALTA_CLOUD_KEY = (() => {
            const KV_BASE_URL = 'https://alta-social-backend.opguwehmc.workers.dev';
            const PLAYER_KEY_STORAGE_KEY = 'ALTA_PLAYER_KEY';
            const LAST_KV_SYNC_KEY = 'ALTA_LAST_KV_SYNC';
            const RESTORE_TS_PREFIX = 'ALTA_CLOUD_RESTORE_TS_';
            const CLOUD_SYNC_THROTTLE_MS = 15000;
            const AUTO_KV_SYNC_INTERVAL_MS = 4 * 60 * 60 * 1000; // Maksimal 1x auto-sync tiap 4 jam (14.400.000 ms)
            const CLOUD_PULL_POLL_MS = 180000;
            const URGENT_DEBOUNCE_MS = 1200;
            const URGENT_PILLARS = new Set([
                'level_up', 'combat_clear', 'transaction', 'shop', 'sell',
                'redeem', 'global_bantuan', 'reward', 'item', 'gold',
                'lock', 'backup_restore', 'showroom', 'gacha', 'appraisal',
                'fuse', 'account_id', 'cloud_recovery'
            ]);

            let memoryKeyFallback = '';
            let keyRevealed = false;
            let lockedByKeyMismatch = false;
            let lockReasonText = '';
            let lockToastShown = false;
            let urgentFlag = false;
            let dirty = false;
            let allowLowerOverwriteOnce = false;
            let lastUploadAt = 0;
            let lastPullCheckAt = 0;
            let lastVerifiedServerActiveKey = '';
            let connectionState = 'idle'; // 'idle' | 'syncing' | 'online' | 'offline'
            let syncStatusMsg = '';
            let syncStatusTone = 'info';
            let bootInitPromise = null;
            let uploadTimer = null;
            let uploadPromise = null;
            let recoverInProgress = false;

            function getLastKvSyncAt() {
                try {
                    if (typeof window !== 'undefined' && window.localStorage) {
                        return Math.max(0, Number(window.localStorage.getItem(LAST_KV_SYNC_KEY)) || 0);
                    }
                } catch (e) {}
                return lastUploadAt || 0;
            }

            function markLastKvSyncNow(ts = Date.now()) {
                const n = Math.max(Date.now(), Number(ts) || Date.now());
                lastUploadAt = n;
                try {
                    if (typeof window !== 'undefined' && window.localStorage) {
                        window.localStorage.setItem(LAST_KV_SYNC_KEY, String(n));
                    }
                } catch (e) {}
            }

            function canAutoUploadToKv(opts = {}) {
                if (opts && (opts.manual || opts.forceKv || opts.economyMutation || opts.urgent)) return true;
                const last = getLastKvSyncAt();
                if (!last) return true;
                return (Date.now() - last) >= AUTO_KV_SYNC_INTERVAL_MS;
            }

            function getAppliedRestoreTs(accId) {
                try {
                    if (typeof window !== 'undefined' && window.localStorage && accId) {
                        return Math.max(0, Number(window.localStorage.getItem(RESTORE_TS_PREFIX + normalizeAltaAccountId(accId))) || 0);
                    }
                } catch (e) {}
                return 0;
            }

            function markAppliedRestoreTs(accId, ts) {
                const n = Math.max(0, Number(ts) || 0);
                if (!n || !accId) return;
                try {
                    if (typeof window !== 'undefined' && window.localStorage) {
                        window.localStorage.setItem(RESTORE_TS_PREFIX + normalizeAltaAccountId(accId), String(n));
                    }
                } catch (e) {}
            }

            function normalizePlayerKey(val) {
                return String(val == null ? '' : val).trim().toUpperCase();
            }

            function isValidPlayerKey(val) {
                return /^ALTA-KEY-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalizePlayerKey(val));
            }

            function generatePlayerKey() {
                const pickBlock = (len) => {
                    let out = '';
                    try {
                        if (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function') {
                            const arr = new Uint8Array(len);
                            crypto.getRandomValues(arr);
                            for (let i = 0; i < len; i++) {
                                out += ACCOUNT_ID_CHARSET[arr[i] % ACCOUNT_ID_CHARSET.length];
                            }
                            return out;
                        }
                    } catch (e) {}
                    for (let i = 0; i < len; i++) {
                        out += ACCOUNT_ID_CHARSET[Math.floor(Math.random() * ACCOUNT_ID_CHARSET.length)];
                    }
                    return out;
                };
                return `ALTA-KEY-${pickBlock(4)}-${pickBlock(4)}`;
            }

            function getLocalPlayerKey() {
                try {
                    if (typeof window !== 'undefined' && window.localStorage) {
                        const raw = window.localStorage.getItem(PLAYER_KEY_STORAGE_KEY);
                        if (isValidPlayerKey(raw)) {
                            const norm = normalizePlayerKey(raw);
                            memoryKeyFallback = norm;
                            return norm;
                        }
                    }
                } catch (e) {}
                return isValidPlayerKey(memoryKeyFallback) ? memoryKeyFallback : '';
            }

            function setLocalPlayerKey(key) {
                const norm = normalizePlayerKey(key);
                if (!isValidPlayerKey(norm)) return false;
                memoryKeyFallback = norm;
                try {
                    if (typeof window !== 'undefined' && window.localStorage) {
                        window.localStorage.setItem(PLAYER_KEY_STORAGE_KEY, norm);
                    }
                } catch (e) {}
                return true;
            }

            function maskPlayerKey(key) {
                if (!isValidPlayerKey(key)) return 'Belum dibuat';
                const parts = key.split('-');
                return `${parts[0]}-${parts[1]}-••••-${parts[3]}`;
            }

            function parseKvPayload(json) {
                if (json == null) return null;
                if (typeof json === 'object') {
                    if ('value' in json) {
                        if (json.value == null) return null;
                        if (typeof json.value === 'string') {
                            try { return JSON.parse(json.value); } catch (e) { return json.value; }
                        }
                        return json.value;
                    }
                    if ('data' in json && json.data != null) {
                        if (typeof json.data === 'string') {
                            try { return JSON.parse(json.data); } catch (e) { return json.data; }
                        }
                        return json.data;
                    }
                    if ('result' in json && json.result != null) {
                        if (typeof json.result === 'string') {
                            try { return JSON.parse(json.result); } catch (e) { return json.result; }
                        }
                        return json.result;
                    }
                }
                return json;
            }

            async function fetchKvJson(url, opts = {}) {
                const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
                try {
                    const res = await fetch(url, {
                        ...opts,
                        signal: ctrl ? ctrl.signal : undefined
                    });
                    const text = await res.text();
                    let json = null;
                    try { json = text ? JSON.parse(text) : null; } catch (e) {}
                    return { ok: res.ok, status: res.status, json, text };
                } finally {
                    if (timer) clearTimeout(timer);
                }
            }

            async function kvGet(key) {
                const res = await fetchKvJson(`${KV_BASE_URL}/get?key=${encodeURIComponent(key)}&t=${Date.now()}`, {
                    method: 'GET',
                    cache: 'no-store'
                });
                if (res.status === 404) return { ok: false, notFound: true, value: null };
                if (!res.ok) return { ok: false, notFound: false, status: res.status, value: null };
                const val = parseKvPayload(res.json);
                if (val == null) return { ok: false, notFound: true, value: null };
                return { ok: true, notFound: false, value: val };
            }

            async function kvSet(key, value) {
                const isPlayerSave = String(key || '').startsWith('player:');
                const lastPiggy = Number(window.__ALTA_LAST_PRESENCE_WRITE_AT || 0);
                const skipPiggy = !isPlayerSave || (Date.now() - lastPiggy) < 10000;
                const hdrs = { 'Content-Type': 'application/json' };
                try {
                    if (window.ALTA_ECOSYSTEM && typeof window.ALTA_ECOSYSTEM.getMasterHeaders === 'function') {
                        Object.assign(hdrs, window.ALTA_ECOSYSTEM.getMasterHeaders());
                    }
                } catch (e) {}
                const res = await fetchKvJson(`${KV_BASE_URL}/set`, {
                    method: 'POST',
                    headers: hdrs,
                    body: JSON.stringify(skipPiggy ? { key, value, skipPresencePiggyback: true } : { key, value })
                });
                if (res.json && (res.json.cheatDetected || res.json.cheatFlagged)) {
                    try {
                        if (window.ALTA_ECOSYSTEM && typeof window.ALTA_ECOSYSTEM.checkCheatResponse === 'function') {
                            window.ALTA_ECOSYSTEM.checkCheatResponse(res.json, res.status);
                        }
                    } catch (e) {}
                    return { ok: false, status: res.status, cheatDetected: true, json: res.json };
                }
                if (res.ok && isPlayerSave && !skipPiggy) {
                    window.__ALTA_LAST_PRESENCE_WRITE_AT = Date.now();
                    try {
                        if (window.AltaSocial && typeof window.AltaSocial.resetHeartbeatTimer === 'function') {
                            window.AltaSocial.resetHeartbeatTimer(true);
                        }
                    } catch (e) {}
                }
                return { ok: res.ok, status: res.status, json: res.json };
            }

            async function kvDelete(key) {
                const res = await fetchKvJson(`${KV_BASE_URL}/delete`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ key })
                });
                return { ok: res.ok, status: res.status };
            }

            function cloneSaveDataForCloud(state) {
                const copy = JSON.parse(JSON.stringify(state));
                compactWorldStateForStorage(copy);
                delete copy.backupIntegrity;
                return copy;
            }

            function buildPkeyRecord(accId, playerName, createdAt = Date.now()) {
                return {
                    accountId: normalizeAltaAccountId(accId),
                    playerName: String(playerName || 'Atl'),
                    active: true,
                    createdAt: Number(createdAt) || Date.now()
                };
            }

            function buildPlayerRecord(accId, activeKey, state) {
                const p = (state && state.player) || {};
                return {
                    accountId: normalizeAltaAccountId(accId),
                    playerName: String(p.name || 'Atl'),
                    level: Math.max(1, parseInt(p.level, 10) || 1),
                    job: String(p.job || 'Warrior'),
                    gold: Math.max(0, parseInt(p.gold, 10) || 0),
                    unlockedFloor: Math.max(1, parseInt(p.unlockedFloor, 10) || 1),
                    rankTier: String(p.rankTier || 'F').trim().toUpperCase() || 'F',
                    rankStars: Math.max(0, parseInt(p.rankStars, 10) || 0),
                    seasonEpoch: Math.max(1, parseInt(state && state.seasonEpoch, 10) || 1),
                    quizCurrentLevel: Math.max(1, parseInt(state && state.quizCurrentLevel, 10) || 1),
                    solvedQuizIds: Array.isArray(state && state.solvedQuizIds) ? state.solvedQuizIds.slice(-500) : [],
                    cheatFlagged: Boolean(state && state.cheatFlagged),
                    punishmentRevision: Math.max(0, parseInt(state && state.punishmentRevision, 10) || 0),
                    suspendedUntil: Math.max(0, Number(state && state.suspendedUntil) || 0),
                    adminDebuffs: Array.isArray(state && state.adminDebuffs) ? state.adminDebuffs : [],
                    activeKey: normalizePlayerKey(activeKey),
                    permissions: {
                        customMusicUnlocked: Boolean(p.customMusicUnlocked)
                    },
                    customMusicUnlocked: Boolean(p.customMusicUnlocked),
                    stateRevision: Math.max(0, parseInt(state && state.stateRevision, 10) || 0),
                    saveData: cloneSaveDataForCloud(state),
                    updatedAt: Date.now()
                };
            }

            function setStatus(msg, tone = 'info') {
                syncStatusMsg = String(msg || '');
                syncStatusTone = tone;
                renderUi();
            }

            function setLockedState(reason) {
                lockedByKeyMismatch = true;
                lockReasonText = String(reason || 'Kunci Akun di perangkat ini sudah diganti oleh Admin.');
                dirty = false;
                if (uploadTimer) { clearTimeout(uploadTimer); uploadTimer = null; }
                setStatus(lockReasonText, 'error');
                if (!lockToastShown) {
                    lockToastShown = true;
                    try {
                        addLog(`[KUNCI AKUN] ${lockReasonText}`, 'system');
                        showToast('🔒 Kunci Akun lama terkunci! Masukkan kunci pengganti dari Admin di tab Sistem.', true);
                    } catch (e) {}
                }
            }

            async function tryAutoApplyRotatedKey(srv, accId) {
                if (!srv || typeof srv !== 'object') return false;
                const srvKey = isValidPlayerKey(srv.activeKey) ? normalizePlayerKey(srv.activeKey) : '';
                if (!srvKey) return false;
                const localKey = getLocalPlayerKey();
                if (srvKey === localKey) return false;
                if (srv.autoApplyNewKey === false) return false;
                const pkeyCheck = await kvGet(`pkey:${srvKey}`).catch(() => ({ ok: false }));
                if (pkeyCheck.ok && pkeyCheck.value && pkeyCheck.value.active === false) {
                    return false;
                }
                setLocalPlayerKey(srvKey);
                lastVerifiedServerActiveKey = srvKey;
                lockedByKeyMismatch = false;
                lockReasonText = '';
                lockToastShown = false;
                dirty = false;
                setStatus(`✓ Kunci Akun diperbarui otomatis (${srvKey}).`, 'success');
                try {
                    addLog(`[KUNCI AKUN] Kunci baru (${srvKey}) otomatis diterapkan pada akun ${accId}.`, 'system');
                    showToast('🔑 Kunci Akun langsung diperbarui otomatis oleh Admin!');
                } catch (e) {}
                renderUi();
                return true;
            }

            function renderUi() {
                if (typeof document === 'undefined') return;
                const dispEl = document.getElementById('sys-cloud-key-display');
                const btnToggle = document.getElementById('btn-toggle-cloud-key');
                const badgeEl = document.getElementById('sys-cloud-key-badge');
                const statusEl = document.getElementById('sys-cloud-key-status');
                const localKey = getLocalPlayerKey();

                if (dispEl) {
                    if (!localKey) {
                        dispEl.textContent = lockedByKeyMismatch ? 'TERKUNCI (BUTUH KUNCI)' : 'Menyiapkan kunci...';
                    } else {
                        dispEl.textContent = keyRevealed ? localKey : maskPlayerKey(localKey);
                    }
                }
                if (btnToggle) {
                    btnToggle.textContent = keyRevealed ? '🙈 Sembunyikan' : '👁️ Tampilkan';
                }
                if (badgeEl) {
                    if (lockedByKeyMismatch) {
                        badgeEl.textContent = 'TERKUNCI';
                        badgeEl.className = 'text-[10px] px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/50 font-bold shrink-0';
                    } else if (connectionState === 'syncing') {
                        badgeEl.textContent = 'SINKRON...';
                        badgeEl.className = 'text-[10px] px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-400/50 font-bold shrink-0';
                    } else if (connectionState === 'offline') {
                        badgeEl.textContent = 'OFFLINE';
                        badgeEl.className = 'text-[10px] px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/40 font-bold shrink-0';
                    } else if (connectionState === 'online' || lastUploadAt > 0) {
                        badgeEl.textContent = 'TERHUBUNG';
                        badgeEl.className = 'text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/50 font-bold shrink-0';
                    } else {
                        badgeEl.textContent = localKey ? 'SIAP' : 'OFFLINE';
                        badgeEl.className = 'text-[10px] px-2 py-0.5 rounded bg-slate-900 text-amber-200 border border-amber-400/40 font-bold shrink-0';
                    }
                }
                if (statusEl) {
                    const lastKvSync = getLastKvSyncAt();
                    let txt = syncStatusMsg;
                    if (!txt && lastKvSync > 0) {
                        try {
                            const t = new Date(lastKvSync).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
                            const nextMs = Math.max(0, AUTO_KV_SYNC_INTERVAL_MS - (Date.now() - lastKvSync));
                            const nextMin = Math.ceil(nextMs / 60000);
                            txt = nextMs > 0
                                ? `✓ Sinkron KV (${t}) · Auto-KV berikutnya ~${nextMin} mnt.`
                                : `✓ Tersinkronisasi ke KV (${t}).`;
                        } catch (e) {
                            txt = '✓ Tersinkronisasi ke KV.';
                        }
                    }
                    statusEl.textContent = txt;
                    if (syncStatusTone === 'error') {
                        statusEl.className = 'text-[11px] text-rose-300 font-bold min-h-[1rem] leading-snug';
                    } else if (syncStatusTone === 'success') {
                        statusEl.className = 'text-[11px] text-emerald-300 font-bold min-h-[1rem] leading-snug';
                    } else {
                        statusEl.className = 'text-[11px] text-slate-400 min-h-[1rem] leading-snug';
                    }
                }
            }

            async function applyRestoredSaveData(rawSaveData, accountId, reasonText, toastMsg) {
                const prevWorld = worldState;
                const prevSeal = (prevWorld && prevWorld.altaChainSeal) ? prevWorld.altaChainSeal : null;
                const restored = sanitizeState(rawSaveData);
                restored.accountId = normalizeAltaAccountId(accountId);
                delete restored.backupIntegrity;
                restored.altaChainSeal = prevSeal;
                if (prevWorld) {
                    restored.redeemedHashes = sanitizeRedeemHashList(
                        (Array.isArray(prevWorld.redeemedHashes) ? prevWorld.redeemedHashes : [])
                            .concat(Array.isArray(restored.redeemedHashes) ? restored.redeemedHashes : [])
                    );
                    restored.helpRedeemedLocks = sanitizeRedeemHashList(
                        (Array.isArray(prevWorld.helpRedeemedLocks) ? prevWorld.helpRedeemedLocks : [])
                            .concat(Array.isArray(restored.helpRedeemedLocks) ? restored.helpRedeemedLocks : [])
                    );
                }

                await idbPutRecord({ id: IDB_ACCOUNT_KEY_ID, accountId: restored.accountId });
                try { if (typeof stopAutoWave === 'function') stopAutoWave(); } catch (e) {}
                worldState = restored;
                wasDungeonSealed = false;
                userTouchedState = true;

                const now = Date.now();
                try {
                    checkAndApplySeasonRollover(now);
                    processEventLifecycle(now);
                    processBatuanLifecycle(now);
                    processBantuanLifecycle(now);
                    processScrollBuffLifecycle(now);
                    processRealtimeRegen(worldState.player, now);
                } catch (e) {}
                selectedFloor = worldState.player.unlockedFloor || 1;

                if (typeof ALTA_VAULT !== 'undefined') {
                    await ALTA_VAULT.sealCommit('cloud_recovery', reasonText || 'Pemulihan Akun 1:1 ALTA-Chain', {
                        forceOverwrite: true,
                        forceBackup: true,
                        isBootSeal: true,
                        skipCloudSync: true
                    });
                } else {
                    flushSave({ forceOverwrite: true, allowPreReady: true });
                }

                try {
                    if (typeof renderStatic === 'function') renderStatic();
                    if (typeof syncHelpRedeemUIs === 'function') syncHelpRedeemUIs();
                    if (appMode === 'quiz' && typeof renderQuizView === 'function') {
                        renderQuizView();
                    } else {
                        if (activeTab === 'dungeon' && typeof renderDungeonView === 'function') renderDungeonView();
                        if (activeTab === 'toko' && typeof renderTokoView === 'function') renderTokoView();
                        if (activeTab === 'chars') {
                            if (systemSubTab === 'log' && typeof renderLogView === 'function') renderLogView();
                            else if (typeof renderCharsView === 'function') renderCharsView();
                        }
                    }
                    if (typeof maybeShowSeasonRecapModal === 'function') maybeShowSeasonRecapModal();
                    if (typeof window !== 'undefined' && window.ALTA_CUSTOM_MUSIC && typeof window.ALTA_CUSTOM_MUSIC.syncVisibility === 'function') {
                        window.ALTA_CUSTOM_MUSIC.syncVisibility();
                    }
                    if (typeof window !== 'undefined' && window.ALTA_ECOSYSTEM && typeof window.ALTA_ECOSYSTEM.renderRankBadges === 'function') {
                        window.ALTA_ECOSYSTEM.renderRankBadges();
                    }
                } catch (e) {}

                if (toastMsg) {
                    try { showToast(toastMsg); } catch (e) {}
                }
                renderUi();
            }

            function shouldRestoreServerSave(srv, localState, accId, opts = {}) {
                if (!srv || typeof srv !== 'object' || !srv.saveData || !srv.saveData.player) return '';
                const restoredTs = Number(srv.restoredAt) || 0;
                if (srv.forceCloudRestore === true && restoredTs > getAppliedRestoreTs(accId)) {
                    return 'admin_restore';
                }
                let srvState;
                try {
                    srvState = sanitizeState(srv.saveData);
                } catch (e) {
                    return '';
                }
                if (isUntouchedDefaultStarter(srvState)) return '';
                if (!localState || !localState.player || isUntouchedDefaultStarter(localState)) {
                    return 'local_starter';
                }
                const srvSaveRev = Math.max(0, parseInt(srvState.stateRevision, 10) || 0);
                const localRev = Math.max(0, parseInt(localState.stateRevision, 10) || 0);
                if (!opts.uploading && srvSaveRev > localRev) {
                    return 'server_revision_newer';
                }
                if (localRev > srvSaveRev) {
                    return '';
                }
                const srvScore = scoreSaveProgress(srvState);
                const localScore = scoreSaveProgress(localState);
                const srvLv = Math.max(1, Number(srvState.player.level) || 1);
                const localLv = Math.max(1, Number(localState.player.level) || 1);
                const srvSeason = Math.max(1, parseInt(srvState.seasonNumber, 10) || 1);
                const localSeason = Math.max(1, parseInt(localState.seasonNumber, 10) || 1);

                // Proteksi keras saat boot: jika belum disentuh user & save server jauh lebih tinggi -> pulihkan
                if (!opts.uploading && srvSeason >= localSeason && srvScore > localScore + 50 && !userTouchedState) {
                    return 'higher_boot';
                }
                // Kunci anti-timpa keras saat auto-sync/upload: dilarang menimpa save server Lv lebih tinggi dengan save lokal yang ter-reset
                if (!opts.allowLowerOverwrite && !allowLowerOverwriteOnce && srvSeason >= localSeason) {
                    if (srvLv > localLv + 1 && srvScore > localScore + 1000) {
                        return 'anti_reset_guard';
                    }
                }
                return '';
            }

            async function uploadSaveToKv(opts = {}) {
                if (lockedByKeyMismatch) return { ok: false, locked: true };
                if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.isOnline()) {
                    if (opts.manual) ALTA_NETWORK.requireOnline('Sinkronisasi Cloud');
                    connectionState = 'offline';
                    renderUi();
                    return { ok: false, offline: true };
                }
                if (!isStateReady || !worldState || !worldState.player || migrationAborted || higherSchemaBlocked) {
                    return { ok: false, notReady: true };
                }
                if (typeof isStateFullyReadyForSave === 'function' && !isStateFullyReadyForSave(worldState)) {
                    return { ok: false, unsealed: true };
                }
                let localKey = getLocalPlayerKey();
                if (!localKey) return { ok: false, noKey: true };
                const accId = isValidAltaAccountId(worldState.accountId)
                    ? normalizeAltaAccountId(worldState.accountId)
                    : ensureSyncAccountId();
                if (!accId) return { ok: false, noAccountId: true };

                // Hemat Kuota KV: bypass throttle hanya jika manual, forceKv, urgent, atau economyMutation
                if (!canAutoUploadToKv(opts)) {
                    connectionState = 'online';
                    dirty = false;
                    urgentFlag = false;
                    setStatus('', 'info');
                    return { ok: true, throttled4h: true };
                }

                if (uploadPromise) return uploadPromise;
                connectionState = 'syncing';
                renderUi();
                uploadPromise = (async () => {
                    try {
                        // Cek aturan 1:1 & proteksi anti-timpa ke KV sebelum menulis
                        const existingPlayer = await kvGet(`player:${accId}`);
                        if (existingPlayer.ok && existingPlayer.value) {
                            const srv = existingPlayer.value;
                            if (srv.customMusicUnlocked !== undefined && worldState.player) {
                                const srvMusic = Boolean(srv.customMusicUnlocked);
                                if (Boolean(worldState.player.customMusicUnlocked) !== srvMusic) {
                                    worldState.player.customMusicUnlocked = srvMusic;
                                    try { window.ALTA_CUSTOM_MUSIC?.syncVisibility?.(); } catch (e) {}
                                }
                            }
                            const srvKey = isValidPlayerKey(srv.activeKey) ? normalizePlayerKey(srv.activeKey) : '';
                            if (srvKey && srvKey !== localKey) {
                                const applied = await tryAutoApplyRotatedKey(srv, accId);
                                if (!applied) {
                                    connectionState = 'offline';
                                    setLockedState('Kunci Akun ini telah diganti oleh Admin. Masukkan kunci pengganti untuk sinkronisasi.');
                                    return { ok: false, locked: true };
                                }
                                localKey = getLocalPlayerKey();
                            }
                            const restoreReason = shouldRestoreServerSave(srv, worldState, accId, {
                                uploading: true,
                                allowLowerOverwrite: Boolean(opts.allowLowerOverwrite)
                            });
                            if (restoreReason) {
                                const srvName = (srv.saveData && srv.saveData.player && srv.saveData.player.name) || srv.playerName || 'Pemain';
                                const srvLv = (srv.saveData && srv.saveData.player && srv.saveData.player.level) || srv.level || 1;
                                const isAdminRestore = restoreReason === 'admin_restore';
                                await applyRestoredSaveData(
                                    srv.saveData,
                                    accId,
                                    isAdminRestore ? 'Pemulihan Paksa Admin ALTA' : 'Pemulihan Otomatis Anti-Reset KV',
                                    isAdminRestore
                                        ? `🛠️ Data ${srvName} (Lv. ${srvLv}) dipulihkan dari Admin ALTA!`
                                        : `🛡️ Data lokal lebih rendah ditolak menimpa Cloud — progres ${srvName} (Lv. ${srvLv}) dipulihkan!`
                                );
                                if (srv.restoredAt) markAppliedRestoreTs(accId, srv.restoredAt);
                                markLastKvSyncNow(Date.now());
                                lastPullCheckAt = Date.now();
                                connectionState = 'online';
                                dirty = false;
                                urgentFlag = false;
                                allowLowerOverwriteOnce = false;
                                setStatus(`✓ Progres ${worldState.player.name} (Lv. ${worldState.player.level}) dipulihkan & aman dari reset.`, 'success');
                                return { ok: true, restored: true, reason: restoreReason };
                            }
                        } else if (!existingPlayer.notFound) {
                            connectionState = 'offline';
                            renderUi();
                            return { ok: false, networkError: true };
                        }

                        const pkeyCheck = await kvGet(`pkey:${localKey}`);
                        if (pkeyCheck.ok && pkeyCheck.value && pkeyCheck.value.active === false) {
                            connectionState = 'offline';
                            setLockedState('Kunci Akun ini telah dinonaktifkan Admin. Masukkan kunci pengganti dari Admin.');
                            return { ok: false, locked: true };
                        }
                        if (pkeyCheck.notFound) {
                            await kvSet(`pkey:${localKey}`, buildPkeyRecord(accId, worldState.player.name));
                        }

                        // Kunci ekstra: jangan pernah mengunggah data default Lv.1 kosong jika belum pernah ada save server & tidak disentuh user
                        if (isUntouchedDefaultStarter(worldState) && !existingPlayer.ok && !userTouchedState) {
                            connectionState = 'online';
                            dirty = false;
                            renderUi();
                            return { ok: true, skippedStarter: true };
                        }

                        const payload = buildPlayerRecord(accId, localKey, worldState);
                        if (existingPlayer.ok && existingPlayer.value) {
                            const prevRec = existingPlayer.value;
                            if (prevRec.restoredAt) payload.restoredAt = prevRec.restoredAt;
                            if (prevRec.previousSaveData) payload.previousSaveData = prevRec.previousSaveData;
                            if (prevRec.previousBackupAt) payload.previousBackupAt = prevRec.previousBackupAt;
                            if (prevRec.keyRotatedAt) payload.keyRotatedAt = prevRec.keyRotatedAt;
                            if (prevRec.migratedFrom) payload.migratedFrom = prevRec.migratedFrom;
                            const srvMusic = Boolean((prevRec.permissions && prevRec.permissions.customMusicUnlocked) || prevRec.customMusicUnlocked);
                            payload.customMusicUnlocked = srvMusic;
                            payload.permissions = { ...(prevRec.permissions || {}), customMusicUnlocked: srvMusic };
                            if (prevRec.cheatFlagged) {
                                payload.cheatFlagged = true;
                                payload.gold = 0;
                                if (payload.saveData && payload.saveData.player) payload.saveData.player.gold = 0;
                            } else if (prevRec.gold !== undefined && Number(prevRec.gold) < Number(payload.gold)) {
                                // Sinkronisasi aman: jangan pernah kirim local Gold > authGold jika belum divalidasi server
                                payload.gold = Math.max(0, Math.floor(Number(prevRec.gold) || 0));
                                if (payload.saveData && payload.saveData.player) payload.saveData.player.gold = payload.gold;
                                if (worldState.player) worldState.player.gold = payload.gold;
                            }
                        }
                        const setRes = await kvSet(`player:${accId}`, payload);
                        if (!setRes.ok) {
                            connectionState = 'offline';
                            setStatus('Gagal sinkronisasi ke server KV (mode lokal tetap aman).', 'info');
                            return { ok: false, status: setRes.status };
                        }
                        lastVerifiedServerActiveKey = localKey;
                        markLastKvSyncNow(Date.now());
                        lastPullCheckAt = Date.now();
                        connectionState = 'online';
                        dirty = false;
                        urgentFlag = false;
                        allowLowerOverwriteOnce = false;
                        setStatus(opts.manual ? '✓ Berhasil sinkron manual ke server KV!' : '', 'success');
                        if (opts.manual) {
                            try { showToast('☁️ Progres akun berhasil disinkronkan ke server KV!'); } catch (e) {}
                        }
                        return { ok: true, accountId: accId };
                    } catch (err) {
                        connectionState = 'offline';
                        setStatus('Koneksi KV terganggu — progres tetap aman tersimpan di perangkat.', 'info');
                        return { ok: false, error: err && err.message ? err.message : 'network' };
                    } finally {
                        uploadPromise = null;
                    }
                })();
                return uploadPromise;
            }

            async function checkCloudRestoreAndStatus() {
                if (!isStateReady || !worldState || !worldState.player) return { ok: false };
                const accId = isValidAltaAccountId(worldState.accountId) ? normalizeAltaAccountId(worldState.accountId) : '';
                let localKey = getLocalPlayerKey();
                if (!accId || (!localKey && !lockedByKeyMismatch)) return { ok: false };
                try {
                    const res = await kvGet(`player:${accId}`);
                    lastPullCheckAt = Date.now();
                    if (!res.ok || !res.value) {
                        connectionState = res.notFound ? 'online' : 'offline';
                        renderUi();
                        return { ok: res.notFound };
                    }
                    connectionState = 'online';
                    const srv = res.value;
                    worldState.cheatFlagged = Boolean(srv.cheatFlagged);
                    if (srv.cheatFlagged && worldState) {
                        if (worldState.player) worldState.player.gold = 0;
                        try { window.ALTA_ECOSYSTEM?.triggerAntiCheatLock?.(srv.cheatReason || 'Akun ditandai oleh Admin.'); } catch (e) {}
                    } else {
                        document.getElementById('modal-anticheat-lock')?.classList.add('hidden');
                    }
                    const srvMusicPerm = (srv.permissions && srv.permissions.customMusicUnlocked !== undefined)
                        ? Boolean(srv.permissions.customMusicUnlocked)
                        : (srv.customMusicUnlocked !== undefined ? Boolean(srv.customMusicUnlocked) : undefined);
                    if (srvMusicPerm !== undefined && worldState.player) {
                        if (Boolean(worldState.player.customMusicUnlocked) !== srvMusicPerm) {
                            worldState.player.customMusicUnlocked = srvMusicPerm;
                            try { window.ALTA_CUSTOM_MUSIC?.syncVisibility?.(); } catch (e) {}
                        }
                    }
                    if (worldState.player) {
                        if (srv.rankTier) worldState.player.rankTier = String(srv.rankTier).toUpperCase();
                        if (srv.rankStars !== undefined) worldState.player.rankStars = Math.max(0, parseInt(srv.rankStars, 10) || 0);
                        if (srv.gold !== undefined && Number.isFinite(Number(srv.gold))) {
                            worldState.player.gold = Math.max(0, Math.floor(Number(srv.gold) || 0));
                        }
                    }
                    if (srv.quizCurrentLevel !== undefined) {
                        worldState.quizCurrentLevel = Math.max(1, parseInt(srv.quizCurrentLevel, 10) || 1);
                    }
                    if (Array.isArray(srv.solvedQuizIds)) {
                        worldState.solvedQuizIds = Array.from(new Set(srv.solvedQuizIds.map(String))).slice(-500);
                    }
                    const srvPunishRev = Math.max(0, parseInt(srv.punishmentRevision, 10) || 0);
                    const localPunishRev = Math.max(0, parseInt(worldState.punishmentRevision, 10) || 0);
                    worldState.suspendedUntil = Math.max(0, Number(srv.suspendedUntil) || 0);
                    worldState.adminDebuffs = Array.isArray(srv.adminDebuffs) ? srv.adminDebuffs : [];
                    if (srv.lastPunishmentNotice) worldState.lastPunishmentNotice = srv.lastPunishmentNotice;
                    if (srvPunishRev > localPunishRev) {
                        worldState.punishmentRevision = srvPunishRev;
                        const srvP = srv.saveData && srv.saveData.player ? srv.saveData.player : null;
                        if (srvP && worldState.player) {
                            if (Array.isArray(srvP.items)) worldState.player.items = srvP.items.slice();
                            if (Array.isArray(srvP.customInventory)) worldState.player.customInventory = JSON.parse(JSON.stringify(srvP.customInventory));
                            if (srvP.equip && typeof srvP.equip === 'object') worldState.player.equip = { ...srvP.equip };
                            if (Number.isFinite(Number(srvP.sp))) worldState.player.sp = Math.max(0, Math.floor(Number(srvP.sp)));
                            if (srvP.job) worldState.player.job = String(srvP.job);
                            if (srvP.title) worldState.player.title = String(srvP.title);
                            if (Array.isArray(srvP.titles)) worldState.player.titles = srvP.titles.slice();
                            if (srvP.tickets && typeof srvP.tickets === 'object') worldState.player.tickets = { ...srvP.tickets };
                        }
                        try {
                            if (typeof ALTA_VAULT !== 'undefined') {
                                await ALTA_VAULT.sealCommit('admin_punishment', 'Sinkronisasi Putusan Hukuman Admin', { forceOverwrite: true, forceBackup: true, isBootSeal: true, skipCloudSync: true });
                            } else {
                                flushSave({ forceOverwrite: true, allowPreReady: true });
                            }
                        } catch (_) {}
                        try { if (typeof openPunishmentNoticeModal === 'function') openPunishmentNoticeModal(); } catch (_) {}
                    }
                    try { if (typeof syncPunishmentBannerUI === 'function') syncPunishmentBannerUI(); } catch (_) {}
                    try { window.ALTA_ECOSYSTEM?.renderRankBadges?.(); } catch (e) {}
                    const srvKey = isValidPlayerKey(srv.activeKey) ? normalizePlayerKey(srv.activeKey) : '';
                    if (srvKey && srvKey !== localKey) {
                        const applied = (localKey || srv.autoApplyNewKey === true)
                            ? await tryAutoApplyRotatedKey(srv, accId)
                            : false;
                        if (!applied) {
                            setLockedState('Kunci Akun ini telah diganti oleh Admin. Masukkan kunci pengganti untuk membuka sinkronisasi.');
                            return { ok: false, locked: true };
                        }
                        localKey = getLocalPlayerKey();
                    }
                    if (srv.stateRevision !== undefined && Number.isFinite(Number(srv.stateRevision))) {
                        worldState.stateRevision = Math.max(parseInt(worldState.stateRevision, 10) || 0, Math.floor(Number(srv.stateRevision) || 0));
                    }
                    const restoreReason = shouldRestoreServerSave(srv, worldState, accId, { uploading: false });
                    if (restoreReason === 'admin_restore' || restoreReason === 'anti_reset_guard' || restoreReason === 'local_starter' || restoreReason === 'server_revision_newer') {
                        const srvName = (srv.saveData && srv.saveData.player && srv.saveData.player.name) || srv.playerName || 'Pemain';
                        const srvLv = (srv.saveData && srv.saveData.player && srv.saveData.player.level) || srv.level || 1;
                        await applyRestoredSaveData(
                            srv.saveData,
                            accId,
                            restoreReason === 'admin_restore' ? 'Pemulihan Paksa Admin ALTA' : 'Pemulihan Otomatis Anti-Rollback ALTA',
                            restoreReason === 'admin_restore'
                                ? `🛠️ Data ${srvName} (Lv. ${srvLv}) dipulihkan oleh Admin ALTA!`
                                : `🛡️ Progres ${srvName} (Lv. ${srvLv}) tersinkronisasi dari Cloud!`
                        );
                        if (srv.restoredAt) markAppliedRestoreTs(accId, srv.restoredAt);
                        dirty = false;
                        markLastKvSyncNow(Date.now());
                        setStatus(`✓ Progres ${worldState.player.name} (Lv. ${worldState.player.level}) tersinkronisasi dari server.`, 'success');
                        return { ok: true, restored: true };
                    }
                    renderUi();
                    return { ok: true };
                } catch (e) {
                    connectionState = 'offline';
                    renderUi();
                    return { ok: false };
                }
            }

            function scheduleSync(opts = {}) {
                if (lockedByKeyMismatch || !isStateReady || !worldState || !worldState.player) return;
                dirty = true;
                if (opts.urgent || opts.economyMutation) urgentFlag = true;
                if (opts.allowLowerOverwrite) allowLowerOverwriteOnce = true;
                if (opts.immediate && (opts.manual || opts.forceKv || opts.economyMutation)) {
                    if (uploadTimer) { clearTimeout(uploadTimer); uploadTimer = null; }
                    uploadSaveToKv(opts);
                    return;
                }
                if (!canAutoUploadToKv(opts)) {
                    renderUi();
                    return;
                }
                const elapsed = Date.now() - lastUploadAt;
                const delay = urgentFlag
                    ? URGENT_DEBOUNCE_MS
                    : Math.max(1200, CLOUD_SYNC_THROTTLE_MS - Math.max(0, elapsed));
                if (uploadTimer) {
                    if (!urgentFlag) return;
                    clearTimeout(uploadTimer);
                }
                const syncOpts = { urgent: Boolean(urgentFlag), economyMutation: Boolean(opts.economyMutation) };
                uploadTimer = setTimeout(() => {
                    uploadTimer = null;
                    if (!dirty || lockedByKeyMismatch || !canAutoUploadToKv(syncOpts)) return;
                    uploadSaveToKv(syncOpts);
                }, delay);
            }

            function markUrgent(tag = '') {
                urgentFlag = true;
                dirty = true;
            }

            function notifyLocalStateSealed(pillarTag = '', reason = '') {
                if (lockedByKeyMismatch || !isStateReady) return;
                const tag = String(pillarTag || '');
                const isEconomy = ['shop', 'sell', 'transaction', 'gold', 'item', 'arena', 'quiz', 'reward', 'redeem'].includes(tag);
                const isUrgent = urgentFlag || isEconomy || URGENT_PILLARS.has(tag);
                scheduleSync({ urgent: isUrgent, economyMutation: isEconomy, reason });
            }

            async function initOnBoot() {
                if (bootInitPromise) return bootInitPromise;
                bootInitPromise = (async () => {
                    if (!isStateReady || !worldState || !worldState.player || migrationAborted || higherSchemaBlocked) {
                        return { ok: false, notReady: true };
                    }

                    const localAccId = isValidAltaAccountId(worldState.accountId)
                        ? normalizeAltaAccountId(worldState.accountId)
                        : ensureSyncAccountId();
                    let localKey = getLocalPlayerKey();
                    const isLocalFreshOrReset = !preBootHadCandidate || isUntouchedDefaultStarter(worldState);

                    try {
                        if (localKey) {
                            let pkeyRes = await kvGet(`pkey:${localKey}`);
                            const targetAccId = (pkeyRes.ok && pkeyRes.value && isValidAltaAccountId(pkeyRes.value.accountId))
                                ? normalizeAltaAccountId(pkeyRes.value.accountId)
                                : localAccId;

                            const playerRes = await kvGet(`player:${targetAccId}`);
                            if (playerRes.ok && playerRes.value) {
                                const srv = playerRes.value;
                                const srvKey = isValidPlayerKey(srv.activeKey) ? normalizePlayerKey(srv.activeKey) : '';
                                if (srvKey && srvKey !== localKey) {
                                    const applied = await tryAutoApplyRotatedKey(srv, targetAccId);
                                    if (!applied) {
                                        setLockedState('Kunci Akun ini telah diganti oleh Admin. Masukkan kunci pengganti dari Admin untuk membuka sinkronisasi.');
                                        return { ok: false, locked: true };
                                    }
                                    localKey = getLocalPlayerKey();
                                    pkeyRes = await kvGet(`pkey:${localKey}`);
                                }
                                if (pkeyRes.ok && pkeyRes.value && pkeyRes.value.active === false) {
                                    setLockedState('Kunci Akun di perangkat ini sudah dinonaktifkan oleh Admin. Masukkan kunci baru dari Admin.');
                                    return { ok: false, locked: true };
                                }
                                lastVerifiedServerActiveKey = localKey;

                                if (pkeyRes.notFound) {
                                    await kvSet(`pkey:${localKey}`, buildPkeyRecord(targetAccId, (srv.saveData && srv.saveData.player && srv.saveData.player.name) || worldState.player.name));
                                }

                                const restoreReason = shouldRestoreServerSave(srv, worldState, targetAccId, { uploading: false });
                                if (restoreReason || (srv.saveData && srv.saveData.player && !isUntouchedDefaultStarter(srv.saveData) && (isLocalFreshOrReset || (targetAccId !== localAccId && !userTouchedState)))) {
                                    await applyRestoredSaveData(
                                        srv.saveData,
                                        targetAccId,
                                        restoreReason === 'admin_restore' ? 'Pemulihan Paksa Admin ALTA' : 'Pemulihan Otomatis Kunci Akun (Anti-Reset)',
                                        `🛡️ Progres ${srv.saveData.player.name} (Lv. ${srv.saveData.player.level}) dipulihkan otomatis dari Cloud!`
                                    );
                                    if (srv.restoredAt) markAppliedRestoreTs(targetAccId, srv.restoredAt);
                                    addLog(`[KUNCI AKUN] Save lokal dipulihkan otomatis dari cloud (${srv.saveData.player.name}, Lv. ${srv.saveData.player.level}).`, 'system');
                                    lastUploadAt = Date.now();
                                    lastPullCheckAt = Date.now();
                                    connectionState = 'online';
                                    dirty = false;
                                    setStatus(`✓ Progres ${worldState.player.name} dipulihkan otomatis dari cloud.`, 'success');
                                    return { ok: true, restored: true, accountId: targetAccId };
                                }

                                connectionState = 'online';
                                lastPullCheckAt = Date.now();
                                if (srv.customMusicUnlocked !== undefined && worldState.player) {
                                    worldState.player.customMusicUnlocked = Boolean(srv.customMusicUnlocked);
                                    try { window.ALTA_CUSTOM_MUSIC?.syncVisibility?.(); } catch (e) {}
                                }
                                if (!srv.activeKey || srv.activeKey !== localKey) {
                                    await uploadSaveToKv({ immediate: true, forceKv: true });
                                } else if (!isUntouchedDefaultStarter(worldState) && canAutoUploadToKv({})) {
                                    await uploadSaveToKv({ immediate: true });
                                }
                            } else if (playerRes.notFound) {
                                if (pkeyRes.ok && pkeyRes.value && pkeyRes.value.active === false) {
                                    setLockedState('Kunci Akun di perangkat ini sudah dinonaktifkan oleh Admin. Masukkan kunci baru dari Admin.');
                                    return { ok: false, locked: true };
                                }
                                connectionState = 'online';
                                lastPullCheckAt = Date.now();
                                if (pkeyRes.notFound) {
                                    await kvSet(`pkey:${localKey}`, buildPkeyRecord(targetAccId, worldState.player.name));
                                }
                                if (!isUntouchedDefaultStarter(worldState) || userTouchedState) {
                                    await uploadSaveToKv({ immediate: true, forceKv: true });
                                }
                            } else {
                                connectionState = 'offline';
                            }
                        } else {
                            // Pemain belum memiliki ALTA_PLAYER_KEY di localStorage
                            const existingPlayer = await kvGet(`player:${localAccId}`);
                            if (existingPlayer.ok && existingPlayer.value) {
                                const srv = existingPlayer.value;
                                if (isValidPlayerKey(srv.activeKey)) {
                                    const applied = srv.autoApplyNewKey === true
                                        ? await tryAutoApplyRotatedKey(srv, localAccId)
                                        : false;
                                    if (!applied) {
                                        connectionState = 'online';
                                        setLockedState('Akun ini sudah terikat Kunci Akun di server. Masukkan Kunci Akunmu untuk memulihkan & membuka sinkronisasi.');
                                        return { ok: false, locked: true };
                                    }
                                    localKey = getLocalPlayerKey();
                                    connectionState = 'online';
                                    const restoreReason = shouldRestoreServerSave(srv, worldState, localAccId, { uploading: false });
                                    if (restoreReason) {
                                        await applyRestoredSaveData(
                                            srv.saveData,
                                            localAccId,
                                            restoreReason === 'admin_restore' ? 'Pemulihan Paksa Admin ALTA' : 'Pemulihan Otomatis Kunci Akun',
                                            `🛡️ Progres ${srv.saveData.player.name} (Lv. ${srv.saveData.player.level}) dipulihkan otomatis dari Cloud!`
                                        );
                                        if (srv.restoredAt) markAppliedRestoreTs(localAccId, srv.restoredAt);
                                    }
                                    lastPullCheckAt = Date.now();
                                    return { ok: true, restored: Boolean(restoreReason), accountId: localAccId };
                                }
                                // Save server lama belum terikat activeKey -> pulihkan otomatis sebelum membuat key baru!
                                const newKey = generatePlayerKey();
                                setLocalPlayerKey(newKey);
                                localKey = newKey;
                                await kvSet(`pkey:${newKey}`, buildPkeyRecord(localAccId, (srv.saveData && srv.saveData.player && srv.saveData.player.name) || worldState.player.name));
                                const restoreReason = shouldRestoreServerSave(srv, worldState, localAccId, { uploading: false });
                                if (restoreReason) {
                                    await applyRestoredSaveData(
                                        srv.saveData,
                                        localAccId,
                                        'Pemulihan Otomatis Akun Lama Cloud',
                                        `🛡️ Progres lama ${srv.saveData.player.name} (Lv. ${srv.saveData.player.level}) dipulihkan & dikunci!`
                                    );
                                    if (srv.restoredAt) markAppliedRestoreTs(localAccId, srv.restoredAt);
                                }
                                await uploadSaveToKv({ immediate: true, forceKv: true });
                            } else if (existingPlayer.notFound) {
                                const newKey = generatePlayerKey();
                                setLocalPlayerKey(newKey);
                                localKey = newKey;
                                connectionState = 'online';
                                if (!isUntouchedDefaultStarter(worldState) || userTouchedState) {
                                    await kvSet(`pkey:${newKey}`, buildPkeyRecord(localAccId, worldState.player.name));
                                    await uploadSaveToKv({ immediate: true, forceKv: true });
                                }
                            } else {
                                connectionState = 'offline';
                            }
                        }
                    } catch (err) {
                        connectionState = 'offline';
                        if (!localKey) {
                            const fallbackKey = generatePlayerKey();
                            setLocalPlayerKey(fallbackKey);
                        }
                        setStatus('Offline — Kunci Akun siap & akan tersinkronisasi saat online.', 'info');
                    } finally {
                        if (typeof setInterval === 'function' && !window.__altaCloudKeyPollStarted) {
                            window.__altaCloudKeyPollStarted = true;
                            setInterval(() => {
                                if (typeof document !== 'undefined' && document.hidden) return;
                                if (!lockedByKeyMismatch && dirty && canAutoUploadToKv({})) {
                                    uploadSaveToKv();
                                } else if ((Date.now() - lastPullCheckAt) >= CLOUD_PULL_POLL_MS) {
                                    checkCloudRestoreAndStatus();
                                }
                            }, 30000);
                        }
                        renderUi();
                    }

                    return { ok: !lockedByKeyMismatch, accountId: worldState.accountId };
                })().finally(() => {
                    bootInitPromise = null;
                });
                return bootInitPromise;
            }

            async function recoverByAccountId(rawAccInput) {
                if (recoverInProgress) return { ok: false, busy: true };
                const targetAccId = normalizeAltaAccountId(rawAccInput);
                if (!isValidAltaAccountId(targetAccId)) {
                    setStatus('Format ID Akun tidak valid. Gunakan ALTA-XXXXXX atau Kunci ALTA-KEY-XXXX-XXXX.', 'error');
                    return { ok: false, error: 'invalid_format' };
                }
                recoverInProgress = true;
                setStatus(`Mencari data akun ${targetAccId} di cloud...`, 'info');
                try {
                    const playerRes = await kvGet(`player:${targetAccId}`);
                    if (playerRes.notFound || !playerRes.ok || !playerRes.value) {
                        setStatus(`Akun ${targetAccId} tidak ditemukan di server.`, 'error');
                        try { showToast(`Akun ${targetAccId} tidak ditemukan di cloud.`, true); } catch (e) {}
                        return { ok: false, error: 'player_not_found' };
                    }
                    const playerDoc = playerRes.value;
                    const localKey = getLocalPlayerKey();
                    const srvActiveKey = isValidPlayerKey(playerDoc.activeKey) ? normalizePlayerKey(playerDoc.activeKey) : '';
                    if (srvActiveKey && srvActiveKey !== localKey) {
                        setStatus(`Akun ${targetAccId} terlindungi Kunci Akun. Masukkan Kunci ALTA-KEY-XXXX-XXXX dari perangkat lama atau Admin.`, 'error');
                        try { showToast('Akun terlindungi Kunci Akun — masukkan ALTA-KEY-XXXX-XXXX.', true); } catch (e) {}
                        return { ok: false, error: 'requires_player_key' };
                    }
                    if (!playerDoc.saveData || !playerDoc.saveData.player) {
                        setStatus('Data save akun kosong di cloud.', 'error');
                        return { ok: false, error: 'empty_savedata' };
                    }
                    let useKey = srvActiveKey || localKey || generatePlayerKey();
                    setLocalPlayerKey(useKey);
                    lockedByKeyMismatch = false;
                    lockReasonText = '';
                    lockToastShown = false;
                    await kvSet(`pkey:${useKey}`, buildPkeyRecord(targetAccId, playerDoc.saveData.player.name));
                    await applyRestoredSaveData(
                        playerDoc.saveData,
                        targetAccId,
                        'Pemulihan via ID Akun Cloud',
                        `✓ Akun ${playerDoc.saveData.player.name} (Lv. ${playerDoc.saveData.player.level}) berhasil dipulihkan!`
                    );
                    if (playerDoc.restoredAt) markAppliedRestoreTs(targetAccId, playerDoc.restoredAt);
                    const inpEl = typeof document !== 'undefined' ? document.getElementById('inp-cloud-player-key') : null;
                    if (inpEl) inpEl.value = '';
                    lastUploadAt = Date.now();
                    lastPullCheckAt = Date.now();
                    connectionState = 'online';
                    dirty = false;
                    setStatus(`✓ Akun ${worldState.player.name} (${targetAccId}) berhasil dipulihkan dari Cloud.`, 'success');
                    return { ok: true, accountId: targetAccId };
                } catch (e) {
                    connectionState = 'offline';
                    setStatus('Gagal menghubungi server cloud.', 'error');
                    return { ok: false, error: 'network' };
                } finally {
                    recoverInProgress = false;
                    renderUi();
                }
            }

            async function recoverByKey(rawInput) {
                if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.requireOnline('Pemulihan Akun Cloud')) {
                    setStatus('🔴 Mode Offline: Pemulihan Akun membutuhkan koneksi internet.', 'error');
                    return { ok: false, offline: true };
                }
                if (recoverInProgress) return { ok: false, busy: true };
                const enteredKey = normalizePlayerKey(rawInput);
                if (isValidAltaAccountId(enteredKey) && !isValidPlayerKey(enteredKey)) {
                    return recoverByAccountId(enteredKey);
                }
                if (!isValidPlayerKey(enteredKey)) {
                    setStatus('Format tidak valid. Masukkan ALTA-KEY-XXXX-XXXX atau ID Akun ALTA-XXXXXX.', 'error');
                    try { showToast('Format: ALTA-KEY-XXXX-XXXX atau ALTA-XXXXXX.', true); } catch (e) {}
                    return { ok: false, error: 'invalid_format' };
                }

                recoverInProgress = true;
                setStatus('Memverifikasi kunci akun di server...', 'info');
                try {
                    const pkeyRes = await kvGet(`pkey:${enteredKey}`);
                    if (pkeyRes.notFound || !pkeyRes.ok || !pkeyRes.value) {
                        setStatus('Kunci akun tidak ditemukan di server.', 'error');
                        try { showToast('Kunci akun tidak ditemukan di server.', true); } catch (e) {}
                        return { ok: false, error: 'key_not_found' };
                    }
                    const pkeyDoc = pkeyRes.value;
                    if (pkeyDoc.active === false) {
                        setStatus('Kunci ini sudah dinonaktifkan Admin. Gunakan kunci pengganti terbaru.', 'error');
                        try { showToast('Kunci sudah dinonaktifkan Admin.', true); } catch (e) {}
                        return { ok: false, error: 'key_inactive' };
                    }
                    if (!isValidAltaAccountId(pkeyDoc.accountId)) {
                        setStatus('Data pasangan ID Akun pada kunci tidak valid.', 'error');
                        return { ok: false, error: 'invalid_account_id' };
                    }

                    const targetAccId = normalizeAltaAccountId(pkeyDoc.accountId);
                    const playerRes = await kvGet(`player:${targetAccId}`);
                    if (playerRes.notFound || !playerRes.ok || !playerRes.value) {
                        setStatus('Data save akun di server KV tidak ditemukan.', 'error');
                        try { showToast('Data save akun tidak ditemukan di KV.', true); } catch (e) {}
                        return { ok: false, error: 'player_not_found' };
                    }
                    const playerDoc = playerRes.value;
                    const srvActiveKey = isValidPlayerKey(playerDoc.activeKey) ? normalizePlayerKey(playerDoc.activeKey) : '';
                    if (srvActiveKey && srvActiveKey !== enteredKey) {
                        setStatus('Kunci ini tidak cocok dengan kunci aktif akun. Gunakan kunci terbaru dari Admin.', 'error');
                        try { showToast('Kunci sudah tidak aktif (diganti kunci baru).', true); } catch (e) {}
                        return { ok: false, error: 'key_mismatch' };
                    }

                    const prevLocalKey = getLocalPlayerKey();
                    const prevAccId = worldState && worldState.accountId;
                    const wasPrevUntouched = isUntouchedDefaultStarter(worldState);

                    setLocalPlayerKey(enteredKey);
                    lockedByKeyMismatch = false;
                    lockReasonText = '';
                    lockToastShown = false;
                    lastVerifiedServerActiveKey = enteredKey;

                    if (playerDoc.saveData && playerDoc.saveData.player) {
                        await applyRestoredSaveData(
                            playerDoc.saveData,
                            targetAccId,
                            'Pemulihan Akun dari Server',
                            `✓ Akun ${playerDoc.saveData.player.name} (Lv. ${playerDoc.saveData.player.level}) berhasil dipulihkan & disegel ALTA-Chain!`
                        );
                        addLog(`[KUNCI AKUN] Akun ${playerDoc.saveData.player.name} (${targetAccId}, Lv. ${playerDoc.saveData.player.level}) dipulihkan & disegel ALTA-Chain.`, 'system');
                    } else if (worldState && normalizeAltaAccountId(worldState.accountId) === targetAccId) {
                        await uploadSaveToKv({ immediate: true });
                        try { showToast('✓ Kunci pengganti aktif & sinkronisasi dibuka!'); } catch (e) {}
                    } else {
                        setStatus('Save pada kunci ini kosong atau belum tersedia.', 'error');
                        return { ok: false, error: 'empty_savedata' };
                    }

                    // Bersihkan kunci sementara perangkat baru jika sebelumnya masih starter kosong
                    if (prevLocalKey && prevLocalKey !== enteredKey && wasPrevUntouched && prevAccId && prevAccId !== targetAccId) {
                        try {
                            await kvDelete(`pkey:${prevLocalKey}`);
                            await kvDelete(`player:${normalizeAltaAccountId(prevAccId)}`);
                        } catch (e) {}
                    }

                    if (typeof ALTA_KV_CATALOG !== 'undefined' && typeof ALTA_KV_CATALOG.syncCatalogFromKv === 'function') {
                        await ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, force: true });
                    }

                    const inpEl = typeof document !== 'undefined' ? document.getElementById('inp-cloud-player-key') : null;
                    if (inpEl) inpEl.value = '';
                    lastUploadAt = Date.now();
                    dirty = false;
                    setStatus(`✓ Akun ${worldState.player.name} (${targetAccId}) aktif & terlindungi kunci akun.`, 'success');
                    return { ok: true, accountId: targetAccId };
                } catch (err) {
                    setStatus('Gagal menghubungi server. Periksa koneksi internetmu.', 'error');
                    try { showToast('Gagal menghubungi server.', true); } catch (e) {}
                    return { ok: false, error: 'network' };
                } finally {
                    recoverInProgress = false;
                    renderUi();
                }
            }

            function recoverFromInput() {
                const inpEl = typeof document !== 'undefined' ? document.getElementById('inp-cloud-player-key') : null;
                return recoverByKey(inpEl ? inpEl.value : '');
            }

            function toggleReveal() {
                keyRevealed = !keyRevealed;
                renderUi();
            }

            async function copyKey() {
                const localKey = getLocalPlayerKey();
                if (!localKey) {
                    try { showToast('Kunci Akun belum tersedia atau sedang terkunci.', true); } catch (e) {}
                    return false;
                }
                const ok = await copyTextWithFallback(localKey);
                if (ok) {
                    try { showToast('✓ Kunci Akun tersalin! Simpan di tempat aman.'); } catch (e) {}
                } else {
                    keyRevealed = true;
                    renderUi();
                    try { showToast(`Kunci Akun: ${localKey}`); } catch (e) {}
                }
                return ok;
            }

            return {
                KV_BASE_URL,
                PLAYER_KEY_STORAGE_KEY,
                isValidPlayerKey,
                normalizePlayerKey,
                generatePlayerKey,
                getLocalPlayerKey,
                setLocalPlayerKey,
                initOnBoot,
                uploadSaveToKv,
                scheduleSync,
                markUrgent,
                notifyLocalStateSealed,
                flushIfDirty: () => (dirty && !lockedByKeyMismatch && canAutoUploadToKv({})) ? uploadSaveToKv({ immediate: false }) : Promise.resolve({ ok: true, skipped: true }),
                applyRestoredSaveData,
                cloneSaveDataForCloud,
                checkCloudRestoreAndStatus,
                recoverByAccountId,
                recoverByKey,
                recoverFromInput,
                toggleReveal,
                copyKey,
                renderUi,
                getConnectionState: () => connectionState,
                isLocked: () => lockedByKeyMismatch,
                getStatusText: () => syncStatusMsg
            };
        })();

        /* ==========================================================================
           ALTA GOOGLE DRIVE PERSONAL AUTO-SAVE (MILESTONE 5 MENIT + DEVICE RESTORE)
           ========================================================================== */
        const ALTA_GDRIVE_SYNC = (() => {
            const KV_BASE_URL = 'https://alta-social-backend.opguwehmc.workers.dev';
            const GDRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
            const CFG_CACHE_KEY = 'ALTA_GDRIVE_CFG_CACHE';
            const LINKED_KEY = 'ALTA_PLAYER_GDRIVE_LINKED';
            const FILE_ID_KEY = 'ALTA_PLAYER_GDRIVE_FILE_ID';
            const TOKEN_KEY = 'ALTA_PLAYER_GDRIVE_TOKEN';
            const LAST_BACKUP_KEY = 'ALTA_LAST_GDRIVE_BACKUP_AT';
            const BACKUP_COOLDOWN_MS = 5 * 60 * 1000; // Minimal jeda 5 menit antar backup milestone
            const SAVE_FILENAME = 'ALTA_PLAYER_SAVE.json';

            let cfg = { clientId: '', catalogCacheEnabled: true, catalogFileId: '', catalogUrl: '', fetchedAt: 0 };
            let accessToken = '';
            let tokenExp = 0;
            let gisPromise = null;
            let pendingRestorePayload = null;
            let backupInFlight = null;
            let statusMsg = '';

            function hydrateCachedToken() {
                try {
                    const raw = localStorage.getItem(TOKEN_KEY);
                    if (!raw) return '';
                    const p = JSON.parse(raw);
                    if (p && p.token && Number(p.exp) > (Date.now() + 60000)) {
                        accessToken = p.token;
                        tokenExp = Number(p.exp);
                        return accessToken;
                    }
                } catch (e) {}
                return '';
            }

            function saveToken(token, expiresIn) {
                accessToken = token || '';
                tokenExp = token ? (Date.now() + (Math.max(300, Number(expiresIn) || 3500) * 1000)) : 0;
                try {
                    if (token) {
                        localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: tokenExp }));
                        localStorage.setItem(LINKED_KEY, '1');
                    } else {
                        localStorage.removeItem(TOKEN_KEY);
                    }
                } catch (e) {}
            }

            function isLinked() {
                return localStorage.getItem(LINKED_KEY) === '1';
            }

            function loadGis() {
                if (typeof window !== 'undefined' && window.google && window.google.accounts && window.google.accounts.oauth2) {
                    return Promise.resolve(true);
                }
                if (gisPromise) return gisPromise;
                gisPromise = new Promise((resolve, reject) => {
                    const s = document.createElement('script');
                    s.src = 'https://accounts.google.com/gsi/client';
                    s.async = true;
                    s.defer = true;
                    s.onload = () => resolve(true);
                    s.onerror = () => {
                        gisPromise = null;
                        reject(new Error('Gagal memuat Google Identity Services.'));
                    };
                    document.head.appendChild(s);
                });
                return gisPromise;
            }

            async function loadConfigFromKv(force = false) {
                try {
                    const cachedRaw = localStorage.getItem(CFG_CACHE_KEY);
                    if (cachedRaw) {
                        const parsed = JSON.parse(cachedRaw);
                        if (parsed && typeof parsed === 'object') cfg = { ...cfg, ...parsed };
                    }
                } catch (e) {}
                if (!force && cfg.fetchedAt && (Date.now() - cfg.fetchedAt) < 15 * 60 * 1000 && cfg.clientId) {
                    renderUi();
                    return cfg;
                }
                try {
                    const resp = await fetch(`${KV_BASE_URL}/get?key=${encodeURIComponent('config:google_drive')}&t=${Date.now()}`, { cache: 'no-store' });
                    if (resp.ok) {
                        const json = await resp.json().catch(() => null);
                        const val = json && json.value ? json.value : null;
                        if (val && typeof val === 'object') {
                            cfg = {
                                clientId: String(val.clientId || '').trim(),
                                catalogCacheEnabled: val.catalogCacheEnabled !== false,
                                catalogFileId: String(val.catalogFileId || '').trim(),
                                catalogUrl: String(val.catalogUrl || '').trim(),
                                fetchedAt: Date.now()
                            };
                            localStorage.setItem(CFG_CACHE_KEY, JSON.stringify(cfg));
                        }
                    }
                } catch (e) {}
                renderUi();
                return cfg;
            }

            async function requestToken(interactive = false) {
                if (accessToken && tokenExp > (Date.now() + 60000)) return accessToken;
                const cached = hydrateCachedToken();
                if (cached) return cached;
                if (!cfg.clientId) await loadConfigFromKv(true);
                if (!cfg.clientId) throw new Error('Client ID Google Drive belum diatur oleh Admin.');
                await loadGis();
                return new Promise((resolve, reject) => {
                    const client = window.google.accounts.oauth2.initTokenClient({
                        client_id: cfg.clientId,
                        scope: GDRIVE_SCOPE,
                        callback: (resp) => {
                            if (resp && resp.access_token) {
                                saveToken(resp.access_token, resp.expires_in);
                                renderUi();
                                resolve(resp.access_token);
                            } else {
                                reject(new Error((resp && (resp.error_description || resp.error)) || 'Otorisasi Drive dibatalkan.'));
                            }
                        },
                        error_callback: (err) => {
                            reject(new Error((err && err.message) || 'Popup Google Drive gagal.'));
                        }
                    });
                    client.requestAccessToken({ prompt: interactive ? 'consent' : '' });
                });
            }

            async function findSaveFile(token) {
                const storedId = localStorage.getItem(FILE_ID_KEY) || '';
                if (storedId) {
                    try {
                        const chk = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(storedId)}?fields=id,name,modifiedTime,trashed`, {
                            headers: { Authorization: 'Bearer ' + token }
                        });
                        if (chk.ok) {
                            const f = await chk.json().catch(() => null);
                            if (f && f.id && !f.trashed) return f;
                        }
                    } catch (e) {}
                }
                const q = `name='${SAVE_FILENAME}' and trashed=false`;
                const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime)&pageSize=5`, {
                    headers: { Authorization: 'Bearer ' + token }
                });
                if (!res.ok) throw new Error(`Drive search HTTP ${res.status}`);
                const json = await res.json().catch(() => ({}));
                const files = Array.isArray(json.files) ? json.files : [];
                if (files.length > 0) {
                    localStorage.setItem(FILE_ID_KEY, files[0].id);
                    return files[0];
                }
                return null;
            }

            async function downloadSaveFile(token, fileId) {
                const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
                    headers: { Authorization: 'Bearer ' + token }
                });
                if (!res.ok) throw new Error(`Drive read HTTP ${res.status}`);
                return await res.json();
            }

            async function uploadSaveFile(token, payloadObj, existingFileId = '') {
                const boundary = 'alta_player_gd_' + Date.now().toString(36);
                const metadata = { name: SAVE_FILENAME, mimeType: 'application/json' };
                const body = [
                    `--${boundary}`,
                    'Content-Type: application/json; charset=UTF-8',
                    '',
                    JSON.stringify(metadata),
                    `--${boundary}`,
                    'Content-Type: application/json; charset=UTF-8',
                    '',
                    JSON.stringify(payloadObj),
                    `--${boundary}--`
                ].join('\r\n');
                const url = existingFileId
                    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id,name,modifiedTime`
                    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime';
                const resp = await fetch(url, {
                    method: existingFileId ? 'PATCH' : 'POST',
                    headers: {
                        Authorization: 'Bearer ' + token,
                        'Content-Type': `multipart/related; boundary=${boundary}`
                    },
                    body
                });
                const json = await resp.json().catch(() => null);
                if (!resp.ok || !json || !json.id) {
                    throw new Error((json && json.error && json.error.message) || `Drive upload HTTP ${resp.status}`);
                }
                localStorage.setItem(FILE_ID_KEY, json.id);
                return json;
            }

            function renderUi() {
                if (typeof document === 'undefined') return;
                const badge = document.getElementById('sys-gdrive-badge');
                const cBtn = document.getElementById('btn-gdrive-connect');
                const dBtn = document.getElementById('btn-gdrive-disconnect');
                const stEl = document.getElementById('sys-gdrive-status');
                const banner = document.getElementById('sys-gdrive-restore-banner');
                const infoEl = document.getElementById('sys-gdrive-restore-info');
                const linked = isLinked();

                if (badge) {
                    if (!cfg.clientId) {
                        badge.textContent = 'MENUNGGU ADMIN';
                        badge.className = 'text-[10px] px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-700 font-bold shrink-0';
                    } else if (linked) {
                        badge.textContent = 'TERHUBUNG';
                        badge.className = 'text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/50 font-bold shrink-0';
                    } else {
                        badge.textContent = 'SIAP';
                        badge.className = 'text-[10px] px-2 py-0.5 rounded bg-cyan-950 text-cyan-200 border border-cyan-500/40 font-bold shrink-0';
                    }
                }
                if (cBtn) cBtn.textContent = linked ? '🔄 Cek Save / Perbarui Izin' : '🔗 Hubungkan Drive';
                if (dBtn) dBtn.classList.toggle('hidden', !linked);
                if (banner && infoEl) {
                    if (pendingRestorePayload && pendingRestorePayload.saveData && pendingRestorePayload.saveData.player) {
                        const rp = pendingRestorePayload.saveData.player;
                        const dt = pendingRestorePayload.updatedAt
                            ? new Date(pendingRestorePayload.updatedAt).toLocaleString('id-ID')
                            : '-';
                        infoEl.textContent = `Save ditemukan di Drive: ${rp.name || 'Petualang'} (Lv.${rp.level || 1} · Lantai ${rp.unlockedFloor || 1}) · ${dt}`;
                        banner.classList.remove('hidden');
                    } else {
                        banner.classList.add('hidden');
                    }
                }
                if (stEl) {
                    const lastAt = Number(localStorage.getItem(LAST_BACKUP_KEY) || 0);
                    let txt = statusMsg;
                    if (!txt && lastAt > 0) {
                        try {
                            txt = `✓ Backup Drive terakhir: ${new Date(lastAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}.`;
                        } catch (e) {}
                    } else if (!txt && !cfg.clientId) {
                        txt = 'Admin belum mengisi Client ID di config:google_drive.';
                    }
                    stEl.textContent = txt;
                }
            }

            async function connect() {
                if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.requireOnline('Google Drive Auto-Save')) {
                    statusMsg = '🔴 Mode Offline: Google Drive Auto-Save terkunci.';
                    renderUi();
                    return false;
                }
                try {
                    statusMsg = 'Menghubungkan ke Google Drive...';
                    renderUi();
                    const token = await requestToken(true);
                    const file = await findSaveFile(token);
                    if (file && file.id) {
                        const remote = await downloadSaveFile(token, file.id).catch(() => null);
                        if (remote && remote.saveData && remote.saveData.player) {
                            const remoteScore = scoreSaveProgress(sanitizeState(remote.saveData));
                            const localScore = (worldState && worldState.player) ? scoreSaveProgress(worldState) : 0;
                            if (isUntouchedDefaultStarter(worldState) || remoteScore > localScore + 25) {
                                pendingRestorePayload = remote;
                                statusMsg = 'Save Google Drive ditemukan! Klik tombol Pulihkan di atas bila ingin memuat save tersebut.';
                                renderUi();
                                showToast('☁️ Save lama ditemukan di Google Drive! Cek Tab Sistem untuk pulihkan 1x klik.');
                                return true;
                            }
                        }
                    }
                    await backupNow({ manual: true, tokenOverride: token });
                    return true;
                } catch (err) {
                    statusMsg = 'Gagal hubungkan Google Drive: ' + (err && err.message ? err.message : 'Error');
                    renderUi();
                    showToast(statusMsg, true);
                    return false;
                }
            }

            function disconnect() {
                try {
                    if (accessToken && window.google && window.google.accounts && window.google.accounts.oauth2) {
                        window.google.accounts.oauth2.revoke(accessToken, () => {});
                    }
                } catch (e) {}
                accessToken = '';
                tokenExp = 0;
                pendingRestorePayload = null;
                localStorage.removeItem(LINKED_KEY);
                localStorage.removeItem(TOKEN_KEY);
                statusMsg = 'Google Drive diputuskan.';
                renderUi();
            }

            async function restoreFromDrive() {
                if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.requireOnline('Pulihkan dari Google Drive')) {
                    return false;
                }
                if (!pendingRestorePayload || !pendingRestorePayload.saveData || !pendingRestorePayload.saveData.player) {
                    showToast('Tidak ada file save Drive yang siap dipulihkan.', true);
                    return false;
                }
                const targetAccId = isValidAltaAccountId(pendingRestorePayload.accountId)
                    ? normalizeAltaAccountId(pendingRestorePayload.accountId)
                    : (worldState && worldState.accountId ? worldState.accountId : ensureSyncAccountId());
                const restored = pendingRestorePayload;
                pendingRestorePayload = null;
                await ALTA_CLOUD_KEY.applyRestoredSaveData(
                    restored.saveData,
                    targetAccId,
                    'Pemulihan Save dari Google Drive Pribadi',
                    `☁️ Save ${restored.saveData.player.name} (Lv.${restored.saveData.player.level}) berhasil dipulihkan dari Google Drive!`
                );
                statusMsg = `✓ Save ${worldState.player.name} (Lv.${worldState.player.level}) dipulihkan dari Google Drive.`;
                renderUi();
                return true;
            }

            async function backupNow(opts = {}) {
                if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.isOnline()) {
                    if (opts.manual) ALTA_NETWORK.requireOnline('Backup Google Drive');
                    return false;
                }
                if (!isStateReady || !worldState || !worldState.player || migrationAborted || higherSchemaBlocked) return false;
                if (!isLinked() && !opts.tokenOverride && !opts.manual) return false;
                if (backupInFlight) return backupInFlight;
                backupInFlight = (async () => {
                    try {
                        const token = opts.tokenOverride || await requestToken(Boolean(opts.manual));
                        const existing = await findSaveFile(token);
                        const p = worldState.player;
                        const payload = {
                            version: 'ALTA_PLAYER_GDRIVE_V1',
                            accountId: worldState.accountId || '',
                            playerName: p.name || 'Atl',
                            level: Math.max(1, parseInt(p.level, 10) || 1),
                            unlockedFloor: Math.max(1, parseInt(p.unlockedFloor, 10) || 1),
                            milestone: String(opts.reason || 'manual'),
                            updatedAt: Date.now(),
                            saveData: ALTA_CLOUD_KEY.cloneSaveDataForCloud(worldState)
                        };
                        await uploadSaveFile(token, payload, existing ? existing.id : '');
                        localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()));
                        statusMsg = opts.manual ? '✓ Save berhasil dicadangkan ke Google Drive!' : '';
                        renderUi();
                        if (opts.manual) showToast('☁️ Save karakter berhasil dicadangkan ke Google Drive!');
                        return true;
                    } catch (err) {
                        if (opts.manual) {
                            statusMsg = 'Gagal backup Drive: ' + (err && err.message ? err.message : 'Error');
                            renderUi();
                            showToast(statusMsg, true);
                        }
                        return false;
                    } finally {
                        backupInFlight = null;
                    }
                })();
                return backupInFlight;
            }

            function notifyMilestone(reason = 'milestone') {
                if (!isLinked() || !isStateReady || !worldState || !worldState.player) return;
                const lastAt = Number(localStorage.getItem(LAST_BACKUP_KEY) || 0);
                if (lastAt > 0 && (Date.now() - lastAt) < BACKUP_COOLDOWN_MS) return;
                const hasToken = Boolean((accessToken && tokenExp > Date.now() + 60000) || hydrateCachedToken());
                if (!hasToken) return; // Jangan memunculkan popup otomatis di tengah gameplay
                backupNow({ manual: false, reason }).catch(() => {});
            }

            function init() {
                hydrateCachedToken();
                loadConfigFromKv(false).catch(() => {});
                renderUi();
            }

            return {
                init,
                loadConfigFromKv,
                connect,
                disconnect,
                backupNow,
                restoreFromDrive,
                notifyMilestone,
                renderUi,
                isLinked
            };
        })();

        /* ==========================================================================
           ALTA VIP LOCAL CUSTOM MP3 PLAYER (INDEXEDDB ONLY · 0 KUOTA KV)
           ========================================================================== */
        const ALTA_CUSTOM_MUSIC = (() => {
            const IDB_MUSIC_KEY = '__alta_custom_music_mp3';
            const PREF_KEY = 'ALTA_CUSTOM_MUSIC_PREF';
            let audioEl = null;
            let objectUrl = '';
            let trackName = '';
            let hasTrack = false;
            let loopOn = true;
            let volumePct = 80;
            let initialized = false;

            function loadPrefs() {
                try {
                    const p = JSON.parse(localStorage.getItem(PREF_KEY) || 'null');
                    if (p && typeof p === 'object') {
                        loopOn = p.loop !== false;
                        if (Number.isFinite(Number(p.volume))) {
                            volumePct = Math.max(0, Math.min(100, Number(p.volume)));
                        }
                    }
                } catch (e) {}
            }

            function savePrefs() {
                try {
                    localStorage.setItem(PREF_KEY, JSON.stringify({ loop: loopOn, volume: volumePct }));
                } catch (e) {}
            }

            function ensureAudioEl() {
                if (audioEl) return audioEl;
                audioEl = document.createElement('audio');
                audioEl.preload = 'metadata';
                audioEl.loop = loopOn;
                audioEl.volume = Math.max(0, Math.min(1, volumePct / 100));
                audioEl.addEventListener('play', () => {
                    try { if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.stopAmbient(); } catch (e) {}
                    syncUi();
                });
                audioEl.addEventListener('pause', () => syncUi());
                audioEl.addEventListener('ended', () => syncUi());
                return audioEl;
            }

            function isUnlocked() {
                return Boolean(worldState && worldState.player && worldState.player.customMusicUnlocked === true);
            }

            function isPlaying() {
                return Boolean(audioEl && !audioEl.paused && !audioEl.ended && hasTrack);
            }

            async function loadFromIdb() {
                loadPrefs();
                try {
                    const rec = await idbGetRecord(IDB_MUSIC_KEY);
                    if (rec && rec.blob) {
                        if (objectUrl) URL.revokeObjectURL(objectUrl);
                        objectUrl = URL.createObjectURL(rec.blob);
                        trackName = String(rec.name || 'Musik Kustom.mp3');
                        hasTrack = true;
                        const el = ensureAudioEl();
                        el.src = objectUrl;
                        el.loop = loopOn;
                        el.volume = Math.max(0, Math.min(1, volumePct / 100));
                    } else {
                        hasTrack = false;
                        trackName = '';
                    }
                } catch (e) {}
                syncUi();
            }

            function syncUi() {
                if (typeof document === 'undefined') return;
                const unlocked = isUnlocked();
                const sysCard = document.getElementById('sys-custom-music-card');
                const lockCard = document.getElementById('sys-custom-music-locked');
                const hudBar = document.getElementById('alta-custom-music-hud');
                if (sysCard) sysCard.classList.toggle('hidden', !unlocked);
                if (lockCard) lockCard.classList.toggle('hidden', unlocked);
                if (hudBar) hudBar.classList.toggle('hidden', !(unlocked && hasTrack));

                if (!unlocked && audioEl && !audioEl.paused) {
                    audioEl.pause();
                }

                const playing = isPlaying();
                const nameEl = document.getElementById('sys-custom-music-name');
                const hudTitleEl = document.getElementById('hud-custom-music-title');
                const playSysBtn = document.getElementById('btn-sys-music-play');
                const playHudBtn = document.getElementById('btn-hud-music-play');
                const loopSysBtn = document.getElementById('btn-sys-music-loop');
                const loopHudBtn = document.getElementById('btn-hud-music-loop');
                const volTxt = document.getElementById('sys-custom-music-vol-text');
                const volInp = document.getElementById('inp-custom-music-vol');

                if (nameEl) nameEl.textContent = hasTrack ? `🎵 ${trackName}` : 'Belum ada file MP3 dipilih.';
                if (hudTitleEl) hudTitleEl.textContent = hasTrack ? `${playing ? '🎶' : '🎵'} ${trackName}` : 'MP3 VIP Siap';
                if (playSysBtn) {
                    playSysBtn.textContent = playing ? '⏸️ Jeda MP3' : '▶️ Putar MP3';
                    playSysBtn.disabled = !hasTrack;
                }
                if (playHudBtn) playHudBtn.textContent = playing ? '⏸️' : '▶️';
                if (loopSysBtn) loopSysBtn.textContent = loopOn ? '🔁 Ulang: ON' : '🔁 Ulang: OFF';
                if (loopHudBtn) loopHudBtn.style.opacity = loopOn ? '1' : '0.45';
                if (volTxt) volTxt.textContent = `${Math.round(volumePct)}%`;
                if (volInp && Number(volInp.value) !== Math.round(volumePct)) volInp.value = String(Math.round(volumePct));
            }

            async function handleFileSelect(inputEl) {
                const file = inputEl && inputEl.files ? inputEl.files[0] : null;
                if (!file) return;
                if (!isUnlocked()) {
                    showToast('Fitur Musik MP3 Lokal hanya aktif bila diizinkan Admin.', true);
                    inputEl.value = '';
                    return;
                }
                try {
                    await idbPutRecord({
                        id: IDB_MUSIC_KEY,
                        name: file.name || 'Musik Kustom.mp3',
                        type: file.type || 'audio/mpeg',
                        blob: file
                    });
                    if (objectUrl) URL.revokeObjectURL(objectUrl);
                    objectUrl = URL.createObjectURL(file);
                    trackName = file.name || 'Musik Kustom.mp3';
                    hasTrack = true;
                    const el = ensureAudioEl();
                    el.src = objectUrl;
                    el.loop = loopOn;
                    el.volume = Math.max(0, Math.min(1, volumePct / 100));
                    syncUi();
                    showToast(`🎧 MP3 "${trackName}" tersimpan lokal di browser (0 Kuota KV)!`);
                    try {
                        if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.stopAmbient();
                        await el.play();
                    } catch (e) {}
                } catch (err) {
                    showToast('Gagal menyimpan MP3 lokal di IndexedDB.', true);
                } finally {
                    inputEl.value = '';
                }
            }

            async function togglePlay() {
                if (!isUnlocked()) return showToast('Izin Musik MP3 belum aktif.', true);
                if (!hasTrack) return showToast('Pilih file MP3 dari perangkatmu terlebih dahulu.', true);
                const el = ensureAudioEl();
                if (!el.paused) {
                    el.pause();
                    if (typeof ALTA_SFX !== 'undefined') {
                        ALTA_SFX.stopAmbient();
                    }
                } else {
                    try {
                        if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.stopAmbient();
                        await el.play();
                    } catch (e) {
                        showToast('Sentuh layar sekali lagi untuk memutar audio MP3.', true);
                    }
                }
                syncUi();
            }

            function toggleLoop() {
                loopOn = !loopOn;
                if (audioEl) audioEl.loop = loopOn;
                savePrefs();
                syncUi();
            }

            function setVolume(val) {
                volumePct = Math.max(0, Math.min(100, Number(val) || 0));
                if (audioEl) audioEl.volume = Math.max(0, Math.min(1, volumePct / 100));
                savePrefs();
                syncUi();
            }

            async function deleteTrack() {
                if (audioEl) {
                    audioEl.pause();
                    audioEl.removeAttribute('src');
                }
                if (objectUrl) {
                    URL.revokeObjectURL(objectUrl);
                    objectUrl = '';
                }
                hasTrack = false;
                trackName = '';
                if (typeof idbDeleteRecord === 'function') {
                    await idbDeleteRecord(IDB_MUSIC_KEY);
                }
                syncUi();
                if (typeof ALTA_SFX !== 'undefined') {
                    ALTA_SFX.cleanupAudio('delete_custom_music');
                }
                showToast('🗑️ File MP3 lokal dihapus dari perangkat.');
            }

            function syncVisibility() {
                if (!initialized) {
                    initialized = true;
                    loadFromIdb();
                } else {
                    syncUi();
                }
            }

            async function requestAdminPermission() {
                const btn = document.getElementById('btn-request-vip-music');
                const accId = (worldState && worldState.accountId) ? normalizeAltaAccountId(worldState.accountId) : '';
                if (!accId) return showToast('ID Akun belum siap.', true);
                if (btn) { btn.disabled = true; btn.textContent = '⏳ Mengirim Permintaan...'; }
                try {
                    const pName = (worldState && worldState.player && worldState.player.name) ? worldState.player.name : accId;
                    const res = await fetch('https://alta-social-backend.opguwehmc.workers.dev/chat/admin/send', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            accountId: accId,
                            playerName: pName,
                            tag: 'VIP_MUSIC_REQUEST',
                            text: `[MINTA IZIN MUSIK VIP] Pemain ${pName} (${accId}) memohon izin aktifkan Pemutar Musik MP3 Lokal (0 Kuota KV).`
                        })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (res.ok && data.ok) {
                        showToast('📩 Permintaan Izin Musik VIP terkirim ke Admin ALTA!');
                    } else {
                        showToast(data.error || 'Gagal mengirim permintaan ke Admin.', true);
                    }
                } catch (e) {
                    showToast('Koneksi gagal saat mengirim permintaan ke Admin.', true);
                } finally {
                    if (btn) { btn.disabled = false; btn.textContent = '📩 Minta Izin Musik VIP ke Admin'; }
                }
            }

            return {
                syncVisibility,
                loadFromIdb,
                handleFileSelect,
                togglePlay,
                toggleLoop,
                setVolume,
                deleteTrack,
                requestAdminPermission,
                isUnlocked,
                isPlaying
            };
        })();
        window.ALTA_CUSTOM_MUSIC = ALTA_CUSTOM_MUSIC;

        function formatNumber(n) {
            const num = Number(n);
            return Number.isFinite(num) ? Math.floor(num).toLocaleString('id-ID') : '0';
        }

        /* ==========================================================================
           ALTA ECOSYSTEM, EKONOMI TERTUTUP 1:1, RANK, KUNCI MASTER, ONLINE & BUG REPORT
           ========================================================================== */
        const ALTA_ECOSYSTEM = (() => {
            const API_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
            const DEFAULT_TIERS = [
                { id: 'F', name: 'Rank F', order: 0, starsRequired: 4, icon: '🪨', color: '#94a3b8' },
                { id: 'E', name: 'Rank E', order: 1, starsRequired: 5, icon: '🥉', color: '#cd7f32' },
                { id: 'D', name: 'Rank D', order: 2, starsRequired: 6, icon: '🛡️', color: '#38bdf8' },
                { id: 'C', name: 'Rank C', order: 3, starsRequired: 7, icon: '⚔️', color: '#34d399' },
                { id: 'B', name: 'Rank B', order: 4, starsRequired: 8, icon: '💎', color: '#a78bfa' },
                { id: 'A', name: 'Rank A', order: 5, starsRequired: 10, icon: '🔥', color: '#f97316' },
                { id: 'S', name: 'Rank S', order: 6, starsRequired: 0, icon: '👑', color: '#facc15' }
            ];

            // TOKEN KUNCI MASTER DISIMPAN HANYA DI MEMORI JS (ANTI-PERSISTENCE)
            let masterSessionToken = '';
            let masterSessionExpiresAt = 0;
            let ecosystemData = null;
            let economyVault = null;
            let onlineCount = 0;
            let errorBuffer = [];
            let monitorOpen = false;
            let initialized = false;

            function installErrorCapture() {
                if (typeof window === 'undefined' || window.__altaErrHookInstalled) return;
                window.__altaErrHookInstalled = true;
                window.addEventListener('error', (ev) => {
                    try {
                        errorBuffer.unshift({
                            at: new Date().toISOString(),
                            msg: String(ev && ev.message ? ev.message : 'Script error').slice(0, 180),
                            src: String(ev && ev.filename ? ev.filename : '').slice(-40),
                            line: Number(ev && ev.lineno) || 0
                        });
                        errorBuffer = errorBuffer.slice(0, 15);
                    } catch (e) {}
                });
                window.addEventListener('unhandledrejection', (ev) => {
                    try {
                        const r = ev && ev.reason;
                        errorBuffer.unshift({
                            at: new Date().toISOString(),
                            msg: String((r && r.message) || r || 'Unhandled rejection').slice(0, 180),
                            src: 'promise',
                            line: 0
                        });
                        errorBuffer = errorBuffer.slice(0, 15);
                    } catch (e) {}
                });
            }

            function isMasterUnlocked() {
                if (!masterSessionToken) return false;
                if (masterSessionExpiresAt > 0 && Date.now() >= masterSessionExpiresAt) {
                    masterSessionToken = '';
                    masterSessionExpiresAt = 0;
                    return false;
                }
                return true;
            }

            function getMasterHeaders() {
                return isMasterUnlocked() ? { 'X-Master-Token': masterSessionToken } : {};
            }

            function checkCheatResponse(json, status = 200) {
                if (json && (json.cheatDetected === true || json.cheatFlagged === true)) {
                    triggerAntiCheatLock(json.error || json.cheatReason || 'Manipulasi keamanan terdeteksi.');
                    return true;
                }
                if (status === 403 && json && /anti-cheat|pemalsuan|kecurangan|hancurkan/i.test(String(json.error || ''))) {
                    triggerAntiCheatLock(json.error);
                    return true;
                }
                return false;
            }

            function triggerAntiCheatLock(reason) {
                if (worldState) {
                    worldState.cheatFlagged = true;
                    if (worldState.player) worldState.player.gold = 0;
                }
                try { if (typeof stopAutoWave === 'function') stopAutoWave(); } catch (e) {}
                try { flushSave({ forceOverwrite: true, allowPreReady: true }); } catch (e) {}
                const detailEl = document.getElementById('anticheat-lock-detail');
                if (detailEl) {
                    detailEl.textContent = `Alasan: ${String(reason || 'Pelanggaran Integritas')}. Saldo Gold dikunci permanen ke 0 Gold.`;
                }
                const modal = document.getElementById('modal-anticheat-lock');
                if (modal) modal.classList.remove('hidden');
                try {
                    if (typeof renderStatic === 'function') renderStatic();
                    if (typeof renderTokoView === 'function') renderTokoView();
                } catch (e) {}
            }

            async function syncAfterAntiCheat() {
                const accId = worldState && worldState.accountId ? normalizeAltaAccountId(worldState.accountId) : '';
                if (!accId || typeof ALTA_CLOUD_KEY === 'undefined') return;
                try {
                    const res = await ALTA_CLOUD_KEY.kvGet(`player:${accId}`);
                    if (res.ok && res.value) {
                        const srv = res.value;
                        if (!srv.cheatFlagged) {
                            worldState.cheatFlagged = false;
                            if (worldState.player) worldState.player.gold = Math.max(0, Math.floor(Number(srv.gold) || 0));
                            document.getElementById('modal-anticheat-lock')?.classList.add('hidden');
                            showToast('Status akun telah dipulihkan oleh Admin.');
                            saveState();
                            renderRankBadges();
                            if (typeof renderTokoView === 'function') renderTokoView();
                        } else {
                            if (worldState.player) worldState.player.gold = 0;
                            showToast('Akun masih berstatus terkunci anti-cheat di server.', true);
                        }
                    }
                } catch (e) {
                    showToast('Gagal memeriksa status server.', true);
                }
            }

            function getRankTiers() {
                const tiers = ecosystemData && ecosystemData.rankConfig && Array.isArray(ecosystemData.rankConfig.tiers) && ecosystemData.rankConfig.tiers.length > 0
                    ? ecosystemData.rankConfig.tiers
                    : DEFAULT_TIERS;
                return tiers;
            }

            function getRankOrder(tierId) {
                const tiers = getRankTiers();
                const norm = String(tierId || 'F').trim().toUpperCase();
                const idx = tiers.findIndex(t => String(t.id || '').trim().toUpperCase() === norm);
                return idx >= 0 ? idx : 0;
            }

            function getRankInfo(tierId) {
                const tiers = getRankTiers();
                const idx = getRankOrder(tierId);
                return tiers[idx] || DEFAULT_TIERS[0];
            }

            function meetsRankGate(requiredRank, playerRank, gateType = 'shop') {
                const req = String(requiredRank || '').trim().toUpperCase();
                if (!req) return true;
                const rc = (ecosystemData && ecosystemData.rankConfig) || {};
                if (gateType === 'shop' && rc.shopRankGateEnabled === false) return true;
                if (gateType === 'tower' && rc.towerRankGateEnabled === false) return true;
                return getRankOrder(playerRank || 'F') >= getRankOrder(req);
            }

            function normalizePlayerRankStars(char) {
                if (!char) return;
                const tiers = getRankTiers();
                let idx = getRankOrder(char.rankTier || 'F');
                let stars = Math.max(0, parseInt(char.rankStars, 10) || 0);
                while (idx < tiers.length - 1) {
                    const req = Math.max(0, parseInt(tiers[idx].starsRequired, 10) || 0);
                    if (req > 0 && stars >= req) {
                        stars -= req;
                        idx++;
                    } else break;
                }
                char.rankTier = String((tiers[idx] && tiers[idx].id) || 'F').toUpperCase();
                char.rankStars = stars;
            }

            function applyDefeatStarPenalty(isBoss = false) {
                if (!worldState || !worldState.player) return { demoted: false, lostStars: 0 };
                const char = worldState.player;
                const tiers = getRankTiers();
                let idx = getRankOrder(char.rankTier || 'F');
                let stars = Math.max(0, parseInt(char.rankStars, 10) || 0);
                const penalty = isBoss ? 2 : 1;
                const prevTier = char.rankTier || 'F';
                stars -= penalty;
                while (stars < 0 && idx > 0) {
                    idx--;
                    const prevReq = Math.max(1, parseInt(tiers[idx].starsRequired, 10) || 4);
                    stars += prevReq;
                }
                if (idx === 0 && stars < 0) stars = 0;
                char.rankTier = String((tiers[idx] && tiers[idx].id) || 'F').toUpperCase();
                char.rankStars = stars;
                renderRankBadges();
                return { demoted: char.rankTier !== prevTier, prevTier, nextTier: char.rankTier, nextStars: stars, lostStars: penalty };
            }

            function renderRankBadges() {
                if (!worldState || !worldState.player) return;
                const p = worldState.player;
                const tier = getRankInfo(p.rankTier || 'F');
                const stars = Math.max(0, parseInt(p.rankStars, 10) || 0);
                const req = Math.max(0, parseInt(tier.starsRequired, 10) || 0);
                const starTxt = req > 0 ? `⭐ ${stars}/${req}` : `⭐ ${stars} (MAX)`;
                const hdrPill = document.getElementById('ui-rank-header-pill');
                if (hdrPill) {
                    hdrPill.textContent = `${tier.icon || '🪨'} RANK ${tier.id} • ${starTxt}`;
                    hdrPill.style.borderColor = tier.color || '#facc15';
                }
                const idPill = document.getElementById('ui-rank-identity-pill');
                if (idPill) {
                    idPill.textContent = `${tier.icon || '🪨'} ${tier.name || ('Rank ' + tier.id)} (${tier.id})`;
                    idPill.style.borderColor = tier.color || '#facc15';
                }
                const starsEl = document.getElementById('ui-rank-stars-text');
                if (starsEl) {
                    starsEl.textContent = req > 0 ? `⭐ ${stars} / ${req} Bintang (Naik ke ${getRankTiers()[Math.min(getRankTiers().length - 1, getRankOrder(tier.id) + 1)]?.id || tier.id})` : `⭐ ${stars} Bintang (Puncak)`;
                }
                const qzGold = document.getElementById('qz-player-gold');
                const qzRank = document.getElementById('qz-player-rank');
                const qzStars = document.getElementById('qz-player-stars');
                if (qzGold) qzGold.textContent = `🪙 ${formatNumber(p.gold || 0)}`;
                if (qzRank) qzRank.textContent = `${tier.icon || '🪨'} ${tier.id}`;
                if (qzStars) qzStars.textContent = `⭐ ${stars}${req > 0 ? '/' + req : ''}`;
                renderMasterMonitor();
            }

            function hexToRgbTuple(hex) {
                const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
                if (!m) return '245, 197, 66';
                const n = parseInt(m[1], 16);
                return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
            }

            function applyLiveThemeConfig(eco) {
                const th = (eco && eco.themeConfig && typeof eco.themeConfig === 'object') ? eco.themeConfig : null;
                if (!th || typeof document === 'undefined') return;
                const root = document.documentElement;
                if (th.accent1) {
                    root.style.setProperty('--accent', th.accent1);
                    root.style.setProperty('--accent-rgb', hexToRgbTuple(th.accent1));
                }
                if (th.accent2) root.style.setProperty('--accent-2', th.accent2);
                if (th.bgMain) root.style.setProperty('--bg-main', th.bgMain);
                if (th.cardBg) root.style.setProperty('--card-bg', th.cardBg);
                if (th.textMain) {
                    root.style.setProperty('--text-main', th.textMain);
                    document.body.style.color = th.textMain;
                }
                if (Number.isFinite(Number(th.borderRadius))) root.style.setProperty('--card-radius', `${Number(th.borderRadius)}px`);
                if (Number.isFinite(Number(th.glowIntensity))) root.style.setProperty('--glow-intensity', String(Number(th.glowIntensity)));
                if (th.fontFamily) {
                    document.body.style.fontFamily = `'${String(th.fontFamily).replace(/['"]/g, '')}', -apple-system, BlinkMacSystemFont, sans-serif`;
                }
                if (th.headerTitle) setText('ui-header-title', th.headerTitle);
                if (th.headerSubtitle) setText('ui-header-sub', th.headerSubtitle);
            }

            function syncDynamicWorldRules(eco) {
                if (!eco || typeof eco !== 'object') return;
                // Merge custom Jobs tanpa menimpa Job Tunggal Canon
                if (Array.isArray(eco.jobs) && typeof JOBS === 'object') {
                    eco.jobs.forEach(j => {
                        if (!j || !j.name) return;
                        if (typeof EXCLUSIVE_JOBS !== 'undefined' && EXCLUSIVE_JOBS.includes(j.name)) return;
                        JOBS[j.name] = {
                            role: j.role || 'Job Dunia ALTA',
                            passiveDesc: j.passiveDesc || '',
                            base: j.base || { atk: 12, def: 10, agi: 12, int: 12, vit: 12, luk: 10 },
                            growth: j.growth || { atk: 2, def: 2, agi: 2, int: 2, vit: 2, luk: 2 },
                            isCustomWorldJob: true
                        };
                    });
                }
                // Merge custom Titles ke TITLE_CATALOG
                if (Array.isArray(eco.titles) && typeof TITLE_CATALOG !== 'undefined' && Array.isArray(TITLE_CATALOG)) {
                    eco.titles.forEach(t => {
                        if (!t || !t.id) return;
                        const existIdx = TITLE_CATALOG.findIndex(x => x && x.id === t.id);
                        const entry = {
                            id: t.id,
                            name: t.name || t.id,
                            desc: t.desc || 'Gelar Kustom Dunia ALTA',
                            stats: t.stats || {},
                            ok: () => false,
                            isCustomWorldTitle: true
                        };
                        if (existIdx >= 0) TITLE_CATALOG[existIdx] = { ...TITLE_CATALOG[existIdx], ...entry };
                        else TITLE_CATALOG.push(entry);
                    });
                }
            }

            function applyEcosystemToUi() {
                const eco = ecosystemData;
                if (!eco) return;
                applyLiveThemeConfig(eco);
                syncDynamicWorldRules(eco);

                // Game Version clickable (sumber tunggal dari ./ui-version.json)
                const verStr = (typeof window !== 'undefined' && window.__ALTA_UI_VERSION_LABEL) ? window.__ALTA_UI_VERSION_LABEL : formatAltaVersion(BUILD_VERSION);
                setText('ui-build-version-top', verStr);
                setText('ui-build-version', verStr);
                setText('sys-save-version-badge', verStr);
                setText('modal-update-ver-label', verStr);

                // Shop appearance
                const sa = eco.shopAppearance || {};
                const tkTitle = document.getElementById('tk-shop-title');
                if (tkTitle && sa.title) tkTitle.textContent = sa.title;
                if (tkTitle && sa.accentColor) tkTitle.style.color = sa.accentColor;
                const tkBanner = document.getElementById('tk-appearance-banner');
                if (tkBanner) {
                    if (sa.bannerText) {
                        tkBanner.textContent = sa.bannerText;
                        tkBanner.classList.remove('hidden');
                        if (sa.accentColor) tkBanner.style.borderColor = sa.accentColor;
                    } else {
                        tkBanner.classList.add('hidden');
                    }
                }

                // Tower appearance
                const ta = eco.towerAppearance || {};
                const dgTitle = document.getElementById('dg-header-title');
                if (dgTitle && ta.title) dgTitle.textContent = ta.title;
                if (dgTitle && ta.accentColor) dgTitle.style.color = ta.accentColor;
                const dgSub = document.getElementById('dg-appearance-sub');
                if (dgSub) {
                    const subTxt = ta.subtitle || ta.lore || '';
                    if (subTxt) {
                        dgSub.textContent = subTxt;
                        dgSub.classList.remove('hidden');
                    } else {
                        dgSub.classList.add('hidden');
                    }
                }

                // Season Epoch sync (termasuk Custom-Nerf Season Reset)
                if (worldState && worldState.player) {
                    const targetEpoch = Math.max(1, parseInt(eco.seasonEpoch, 10) || 1);
                    const curEpoch = Math.max(1, parseInt(worldState.seasonEpoch, 10) || 1);
                    if (targetEpoch > curEpoch) {
                        const rc = eco.seasonResetConfig || {};
                        const prevTier = worldState.player.rankTier || 'F';
                        const prevLv = worldState.player.level || 1;
                        const prevFl = worldState.player.unlockedFloor || 1;
                        const summaryNotes = [];
                        if (rc.enabled !== false) {
                            const drop = Math.max(0, parseInt(rc.tierDropSteps, 10) || 1);
                            const minIdx = getRankOrder(rc.minResetTier || 'F');
                            const curIdx = getRankOrder(prevTier);
                            const nextIdx = Math.max(minIdx, curIdx - drop);
                            const tiers = getRankTiers();
                            worldState.player.rankTier = String((tiers[nextIdx] && tiers[nextIdx].id) || 'F').toUpperCase();
                            if (rc.resetStarsToZero !== false) worldState.player.rankStars = 0;

                            const lvDrop = Math.max(0, parseInt(rc.levelDropSteps, 10) || 0);
                            const minLv = Math.max(1, parseInt(rc.minResetLevel, 10) || 1);
                            if (lvDrop > 0) {
                                worldState.player.level = Math.max(minLv, prevLv - lvDrop);
                                summaryNotes.push(`Level -${lvDrop} (Min Lv.${minLv})`);
                            }
                            if (rc.resetExpToZero) {
                                worldState.player.exp = 0;
                                summaryNotes.push('EXP di-reset ke 0');
                            }
                            const statPct = Math.max(0, Math.min(90, Number(rc.statResetPercent) || 0));
                            if (statPct > 0 && worldState.player.alloc) {
                                STAT_KEYS.forEach(k => {
                                    worldState.player.alloc[k] = Math.max(0, Math.floor((Number(worldState.player.alloc[k]) || 0) * ((100 - statPct) / 100)));
                                });
                                summaryNotes.push(`Potong SP Stat -${statPct}%`);
                            }
                            if (Number(rc.statEqualizePct) > 0 && worldState.player.alloc) {
                                const eqFrac = Math.min(1, Math.max(0, Number(rc.statEqualizePct) / 100));
                                const avgAlloc = STAT_KEYS.reduce((s, sk) => s + (Number(worldState.player.alloc[sk]) || 0), 0) / STAT_KEYS.length;
                                STAT_KEYS.forEach(sk => {
                                    const v = Number(worldState.player.alloc[sk]) || 0;
                                    worldState.player.alloc[sk] = Math.max(0, Math.round(v + (avgAlloc - v) * eqFrac));
                                });
                                summaryNotes.push(`Equalize Stat ${rc.statEqualizePct}%`);
                            }
                            if (rc.titleResetMode === 'reset_default') {
                                worldState.player.title = 'Petualang ALTA';
                                worldState.player.titles = [];
                                summaryNotes.push('Gelar di-reset');
                            }
                            const curJob = String(worldState.player.job || 'Warrior');
                            if (rc.jobResetMode === 'reset_warrior' || (rc.jobResetMode === 'reset_all_except_canon' && !(typeof EXCLUSIVE_JOBS !== 'undefined' && EXCLUSIVE_JOBS.includes(curJob)))) {
                                worldState.player.job = 'Warrior';
                                summaryNotes.push('Job di-reset ke Warrior');
                            }
                            if (Number(rc.goldTaxPercent) > 0) {
                                summaryNotes.push(`Pajak Gold Season ${rc.goldTaxPercent}% (ke Brankas)`);
                            }
                            if (typeof computeStats === 'function') {
                                const stPost = computeStats(worldState.player);
                                const pctHpMp = Math.max(10, Math.min(100, Number(rc.hpMpResetPercent) || 100)) / 100;
                                worldState.player.hp = Math.max(1, Math.round(stPost.maxHp * pctHpMp));
                                worldState.player.mp = Math.max(1, Math.round(stPost.maxMp * pctHpMp));
                            }
                        }
                        worldState.seasonEpoch = targetEpoch;
                        worldState.seasonNumber = Math.max(1, parseInt(eco.season && eco.season.number, 10) || targetEpoch);
                        worldState.prevLevel = prevLv;
                        worldState.prevFloor = prevFl;
                        worldState.seasonRecapDismissedKey = '';
                        setText('sr-season-badge', (eco.season && eco.season.name) || `Season ${worldState.seasonNumber}`);
                        setText('sr-month-key', `Epoch ${targetEpoch}`);
                        setText('sr-level-change', `Rank ${prevTier} → ${worldState.player.rankTier} · Lv.${prevLv} → Lv.${worldState.player.level}`);
                        setText('sr-floor-change', `Lantai ${prevFl}`);
                        setText('sr-vital-note', `PENYESUAIAN SEASON BARU (Epoch ${targetEpoch}): ${summaryNotes.length ? summaryNotes.join(' · ') : 'Rank & Bintang disesuaikan otomatis.'}`);
                        openModal('modal-season-recap');
                        saveState();
                    }
                    const displaySeasonName = (eco.season && (eco.season.name || (eco.season.number ? `Season ${eco.season.number}` : ''))) || `Season ${Math.max(2, Number(worldState.seasonNumber) || 2)}`;
                    setText('ui-season-badge', displaySeasonName);
                    setText('sr-season-badge', displaySeasonName);
                }

                renderRankBadges();
                renderMasterUi();
                try {
                    if (typeof renderStatic === 'function') renderStatic();
                    if (appMode === 'quiz' && typeof renderQuizView === 'function') renderQuizView();
                    if (activeTab === 'toko' && typeof renderTokoView === 'function') renderTokoView();
                    if (activeTab === 'dungeon' && typeof renderDungeonView === 'function') renderDungeonView();
                } catch (e) {}
            }

            async function fetchEcosystem(force = false) {
                try {
                    const res = await fetch(`${API_BASE}/api/ecosystem${force ? '?refresh=1&t=' + Date.now() : '?t=' + Date.now()}`, { cache: 'no-store' });
                    if (!res.ok) return ecosystemData;
                    const data = await res.json().catch(() => null);
                    if (data && data.ecosystem) {
                        ecosystemData = data.ecosystem;
                        applyEcosystemToUi();
                    }
                } catch (e) {}
                return ecosystemData;
            }

            async function fetchEconomyStatus() {
                try {
                    const res = await fetch(`${API_BASE}/api/economy/status?t=${Date.now()}`, { cache: 'no-store' });
                    if (!res.ok) return economyVault;
                    const data = await res.json().catch(() => null);
                    if (data && data.vault) {
                        economyVault = data.vault;
                        const poolEl = document.getElementById('qz-pool-badge');
                        if (poolEl) poolEl.textContent = `Kas Menara & Kuis: 🪙 ${formatNumber(economyVault.towerPoolGold || 0)}`;
                        try {
                            if (activeTab === 'toko' && typeof renderTokoView === 'function') renderTokoView();
                            if (typeof window.AltaSocial?.renderShopScreen === 'function') window.AltaSocial.renderShopScreen();
                        } catch (e) {}
                    }
                } catch (e) {}
                return economyVault;
            }

            async function pingOnline(isOnline = true) {
                if (!worldState || !worldState.player || !isValidAltaAccountId(worldState.accountId)) return;
                try {
                    const p = worldState.player;
                    const res = await fetch(`${API_BASE}/api/online/ping`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            accountId: normalizeAltaAccountId(worldState.accountId),
                            playerName: p.name || 'Petualang',
                            level: p.level || 1,
                            job: p.job || 'Warrior',
                            rankTier: p.rankTier || 'F',
                            online: Boolean(isOnline)
                        })
                    });
                    const data = await res.json().catch(() => null);
                    if (data && data.ok && Number.isFinite(Number(data.onlineCount))) {
                        onlineCount = Math.max(0, parseInt(data.onlineCount, 10) || 0);
                        if (typeof ALTA_NETWORK !== 'undefined') ALTA_NETWORK.setOnline(true, onlineCount);
                        else setText('ui-online-count', String(onlineCount));
                    }
                    if (data && data.ok && Number.isFinite(Number(data.customVersion)) && typeof ALTA_CUSTOMIZATION !== 'undefined') {
                        ALTA_CUSTOMIZATION.handlePingVersion(Number(data.customVersion));
                    }
                    if (data && data.ok && Number.isFinite(Number(data.interviewVersion))) {
                        const prevIntV = Number(window.__altaLastInterviewVer || 0);
                        const nextIntV = Number(data.interviewVersion);
                        if (nextIntV > 0 && nextIntV !== prevIntV) {
                            window.__altaLastInterviewVer = nextIntV;
                            if (typeof window.refreshLobbyWawancaraBadge === 'function') window.refreshLobbyWawancaraBadge();
                        }
                    }
                } catch (e) {
                    if (e && e.name === 'TypeError' && typeof ALTA_NETWORK !== 'undefined') ALTA_NETWORK.setOnline(false);
                }
            }

            async function fetchOnlineCount() {
                try {
                    const res = await fetch(`${API_BASE}/api/online/count?t=${Date.now()}`, { cache: 'no-store' });
                    const data = await res.json().catch(() => null);
                    if (data && data.ok && Number.isFinite(Number(data.onlineCount))) {
                        onlineCount = Math.max(0, parseInt(data.onlineCount, 10) || 0);
                        if (typeof ALTA_NETWORK !== 'undefined') ALTA_NETWORK.setOnline(true, onlineCount);
                        else setText('ui-online-count', String(onlineCount));
                    }
                } catch (e) {
                    if (e && e.name === 'TypeError' && typeof ALTA_NETWORK !== 'undefined') ALTA_NETWORK.setOnline(false);
                }
            }

            async function syncMusicPermission() {
                const accId = worldState && worldState.accountId ? normalizeAltaAccountId(worldState.accountId) : '';
                if (!isValidAltaAccountId(accId)) return;
                try {
                    const res = await fetch(`${API_BASE}/api/permissions/music?accountId=${encodeURIComponent(accId)}&t=${Date.now()}`, { cache: 'no-store' });
                    const data = await res.json().catch(() => null);
                    if (data && data.ok && worldState && worldState.player) {
                        worldState.player.customMusicUnlocked = Boolean(data.customMusicUnlocked);
                        if (window.ALTA_CUSTOM_MUSIC) window.ALTA_CUSTOM_MUSIC.syncVisibility();
                    }
                } catch (e) {}
            }

            function renderMasterUi() {
                const unlocked = isMasterUnlocked();
                const banner = document.getElementById('alta-master-connected-banner');
                const btn = document.getElementById('btn-open-master-key');
                const monitor = document.getElementById('alta-master-monitor');
                if (banner) banner.classList.toggle('hidden', !unlocked);
                if (btn) btn.classList.toggle('is-active', unlocked);
                if (monitor) monitor.classList.toggle('hidden', !(unlocked && monitorOpen));
                if (unlocked) renderMasterMonitor();
            }

            function renderMasterMonitor() {
                const body = document.getElementById('alta-master-monitor-body');
                if (!body || !isMasterUnlocked() || !monitorOpen || !worldState || !worldState.player) return;
                const p = worldState.player;
                const st = typeof computeStats === 'function' ? computeStats(p) : { atk: 0, def: 0, agi: 0, int: 0, maxHp: 0, maxMp: 0 };
                const ab = worldState.activeBattle && !worldState.activeBattle.finished ? worldState.activeBattle : null;
                const buffs = (worldState.bantuan && Array.isArray(worldState.bantuan.activeBuffs) ? worldState.bantuan.activeBuffs : []).map(b => b.id).join(', ') || 'Tidak ada';
                body.innerHTML = `
                    <div class="flex justify-between"><span>Akun:</span><strong class="text-cyan-300">${escapeHtml(worldState.accountId || '-')}</strong></div>
                    <div class="flex justify-between"><span>Gold / Kas Pool:</span><strong class="text-amber-300">🪙 ${formatNumber(p.gold || 0)} / Pool ${formatNumber((economyVault && economyVault.towerPoolGold) || 0)}</strong></div>
                    <div class="flex justify-between"><span>Rank / Stars:</span><strong>${escapeHtml(p.rankTier || 'F')} (⭐ ${p.rankStars || 0})</strong></div>
                    <div class="flex justify-between"><span>ATK/DEF/INT:</span><strong>${st.atk} / ${st.def} / ${st.int}</strong></div>
                    <div class="flex justify-between"><span>Kuis Lv:</span><strong>${worldState.quizCurrentLevel || 1}</strong></div>
                    <div class="truncate text-emerald-300">Buff: ${escapeHtml(buffs)}</div>
                    ${ab && ab.monster ? `<div class="text-rose-300 truncate">Lawan F${ab.floor}W${ab.wave}: ${escapeHtml(ab.monster.name)} (${ab.monster.hp}/${ab.monster.maxHp})</div>` : ''}
                `;
            }

            async function unlockMasterKey(rawKey) {
                const candidate = String(rawKey || '').trim();
                if (!candidate) return { ok: false, error: 'Masukkan Kunci Master terlebih dahulu.' };
                const res = await fetch(`${API_BASE}/api/master/unlock`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ masterKey: candidate })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.ok || !data.sessionToken) {
                    return { ok: false, error: data.error || 'Kunci Master ditolak.' };
                }
                masterSessionToken = String(data.sessionToken);
                masterSessionExpiresAt = Number(data.expiresAt) || (Date.now() + 12 * 3600000);
                monitorOpen = true;
                renderMasterUi();
                try {
                    if (activeTab === 'toko' && typeof renderTokoView === 'function') renderTokoView();
                    if (appMode === 'quiz' && typeof renderQuizView === 'function') renderQuizView();
                    if (typeof window.AltaSocial?.renderShopScreen === 'function') window.AltaSocial.renderShopScreen();
                } catch (e) {}
                return { ok: true };
            }

            async function checkMasterStatus() {
                if (!masterSessionToken) return;
                try {
                    const res = await fetch(`${API_BASE}/api/master/status`, { headers: getMasterHeaders(), cache: 'no-store' });
                    const data = await res.json().catch(() => null);
                    if (!data || !data.sessionValid) {
                        logoutMasterSession();
                    }
                } catch (e) {}
            }

            function logoutMasterSession() {
                masterSessionToken = '';
                masterSessionExpiresAt = 0;
                monitorOpen = false;
                renderMasterUi();
                try {
                    if (activeTab === 'toko' && typeof renderTokoView === 'function') renderTokoView();
                    if (appMode === 'quiz' && typeof renderQuizView === 'function') renderQuizView();
                } catch (e) {}
                showToast('🔒 Sesi Kunci Master dikunci.');
            }

            async function punishPlayerWithMaster() {
                if (!isMasterUnlocked()) return showToast('Hubungkan Kunci Master terlebih dahulu.', true);
                const inp = document.getElementById('inp-master-punish-id');
                const targetId = normalizeAltaAccountId(inp ? inp.value : '');
                if (!isValidAltaAccountId(targetId)) return showToast('Format ID Akun harus ALTA-XXXXXX.', true);
                try {
                    const res = await fetch(`${API_BASE}/api/economy/punish`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', ...getMasterHeaders() },
                        body: JSON.stringify({ accountId: targetId, reason: 'MASTER_KEY_MANUAL_PUNISH' })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.ok) return showToast(data.error || 'Gagal menghancurkan Gold.', true);
                    showToast(`🔥 ${data.realGoldDestroyed || 0} Gold milik ${targetId} dibersihkan permanen!`);
                    if (worldState && normalizeAltaAccountId(worldState.accountId) === targetId) {
                        triggerAntiCheatLock('Eksekusi Kunci Master');
                    }
                    await fetchEconomyStatus();
                } catch (e) {
                    showToast('Koneksi gagal saat eksekusi Kunci Master.', true);
                }
            }

            function getShopStock(itemId) {
                const st = economyVault && economyVault.shopStock ? economyVault.shopStock[itemId] : 0;
                return Math.max(0, Math.floor(Number(st) || 0));
            }

            function getItemOverride(itemId) {
                return (ecosystemData && ecosystemData.itemsOverride && ecosystemData.itemsOverride[itemId]) || null;
            }

            function getCanonicalShopPrice(itemId, fallbackPrice) {
                const ov = getItemOverride(itemId);
                if (ov && ov.price !== undefined && Number(ov.price) > 0) return Math.floor(Number(ov.price));
                const vp = economyVault && economyVault.shopPrices ? economyVault.shopPrices[itemId] : undefined;
                if (vp !== undefined && Number(vp) > 0) return Math.floor(Number(vp));
                return Math.max(1, Math.floor(Number(fallbackPrice) || 1));
            }

            function isItemVisibleInShop(itemId, fallbackObj = null) {
                if (isMasterUnlocked()) return true;
                const ov = getItemOverride(itemId);
                if (ov && (ov.active === false || ov.draft === true || ov.hidden === true)) return false;
                if (fallbackObj && (fallbackObj.active === false || fallbackObj.draft === true)) return false;
                return getShopStock(itemId) > 0;
            }

            function clearStaleShopCache() {
                try {
                    if (typeof localStorage !== 'undefined') {
                        Object.keys(localStorage).forEach(k => {
                            if (/^alta_shop_/i.test(k)) localStorage.removeItem(k);
                        });
                    }
                    if (typeof sessionStorage !== 'undefined') {
                        Object.keys(sessionStorage).forEach(k => {
                            if (/^alta_shop_/i.test(k)) sessionStorage.removeItem(k);
                        });
                    }
                } catch (_) {}
                lastEcoFetchAt = 0;
            }

            function getAllTowerProfiles() {
                const raw = ecosystemData && ecosystemData.tower && Array.isArray(ecosystemData.tower.towers)
                    ? ecosystemData.tower.towers
                    : [];
                return raw.length > 0 ? raw : [{
                    id: 'main',
                    name: 'Menara Ujian ALTA',
                    subtitle: 'Taklukkan 100 Lantai dengan strategi elemen.',
                    maxFloors: 100,
                    theme: 'obsidian-gold',
                    accentColor: '#38bdf8',
                    autoAttackMinHpPct: 35,
                    open: true
                }];
            }

            function getActiveTowerConfig(towerId = '') {
                const profiles = getAllTowerProfiles();
                const targetId = String(towerId || (typeof selectedTowerId !== 'undefined' && selectedTowerId) || (ecosystemData && ecosystemData.tower && ecosystemData.tower.activeTowerId) || 'main');
                return profiles.find(t => t && t.id === targetId && t.open !== false)
                    || profiles.find(t => t && t.open !== false)
                    || profiles[0];
            }

            function getTowerFloorConfig(floor, towerId = '') {
                const f = Math.max(1, parseInt(floor, 10) || 1);
                const floors = (ecosystemData && ecosystemData.tower && Array.isArray(ecosystemData.tower.floors))
                    ? ecosystemData.tower.floors
                    : [];
                const tId = String(towerId || (getActiveTowerConfig() && getActiveTowerConfig().id) || 'main');
                return floors.find(fl => fl && Number(fl.floor) === f && String(fl.towerId || 'main') === tId)
                    || floors.find(fl => fl && Number(fl.floor) === f)
                    || null;
            }

            function getPvpConfig() {
                const raw = (ecosystemData && ecosystemData.pvpConfig && typeof ecosystemData.pvpConfig === 'object') ? ecosystemData.pvpConfig : {};
                return {
                    enabled: raw.enabled !== false,
                    modeTitle: raw.modeTitle || 'Arena Duel ALTA',
                    openHourWita: Number.isFinite(Number(raw.openHourWita)) ? Number(raw.openHourWita) : 0,
                    closeHourWita: Number.isFinite(Number(raw.closeHourWita)) ? Number(raw.closeHourWita) : 24,
                    allowPotions: raw.allowPotions !== false,
                    allowBuffs: raw.allowBuffs !== false,
                    allowSkins: raw.allowSkins !== false,
                    equalizeStats: Boolean(raw.equalizeStats),
                    minDurationSec: Math.max(900, Math.min(3600, Math.floor(Number(raw.minDurationSec) || 900))),
                    maxWagerGold: Math.max(0, Math.floor(Number(raw.maxWagerGold) || 50000)),
                    taxPercent: Math.max(0, Math.min(30, Number(raw.taxPercent) || 5))
                };
            }

            let officialShopBuyInProgress = false;
            function createShopTxId() {
                return `TX-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
            }

            async function buyFromOfficialShop({ itemId, quantity = 1, fallbackPrice = 1, txId = '' }) {
                if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.requireOnline('Pembelian Pasar / Toko Resmi')) {
                    return { ok: false, offline: true, error: '🔴 Mode Offline: Pembelian Pasar / Toko Resmi dikunci.' };
                }
                if (officialShopBuyInProgress) {
                    return { ok: false, busy: true, error: 'Transaksi toko sebelumnya masih diproses server...' };
                }
                if (!worldState || !worldState.player) return { ok: false, error: 'State belum siap.' };
                if (worldState.cheatFlagged) {
                    triggerAntiCheatLock('Akun terkunci Anti-Cheat.');
                    return { ok: false, error: 'Akun terkunci Anti-Cheat.' };
                }
                const accId = normalizeAltaAccountId(worldState.accountId);
                if (!isValidAltaAccountId(accId)) return { ok: false, error: 'ID Akun belum siap.' };
                const unitPrice = getCanonicalShopPrice(itemId, fallbackPrice);
                const qty = Math.max(1, parseInt(quantity, 10) || 1);
                const finalTxId = String(txId || '').trim() || createShopTxId();

                officialShopBuyInProgress = true;
                try {
                    if (typeof renderTokoView === 'function' && typeof activeTab !== 'undefined' && activeTab === 'toko') {
                        renderTokoView();
                    }
                    // Pastikan record pemain ada di server sebelum transaksi atomik 1:1
                    if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                        await ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true, economyMutation: true }).catch(() => {});
                    }

                    const res = await fetch(`${API_BASE}/api/economy/shop-buy`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            accountId: accId,
                            itemId,
                            qty,
                            quantity: qty,
                            price: unitPrice,
                            clientPrice: unitPrice,
                            txId: finalTxId
                        })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (checkCheatResponse(data, res.status)) {
                        return { ok: false, cheatDetected: true, error: data.error || 'Kecurangan terdeteksi.' };
                    }
                    if (!res.ok || !data.ok) {
                        if (data.vault) economyVault = data.vault;
                        return { ok: false, error: data.error || `Gagal membeli (${res.status}).` };
                    }
                    if (data.vault) economyVault = data.vault;
                    clearStaleShopCache();
                    worldState.player.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
                    if (Number.isFinite(Number(data.stateRevision))) {
                        worldState.stateRevision = Math.max(parseInt(worldState.stateRevision, 10) || 0, Math.floor(Number(data.stateRevision)));
                    } else {
                        worldState.stateRevision = (parseInt(worldState.stateRevision, 10) || 0) + 1;
                    }
                    let goldSpentUpdated = false;
                    if (worldState.player.stats && Number.isFinite(Number(data.goldSpent))) {
                        worldState.player.stats.goldSpent = Math.max(0, Math.floor(Number(data.goldSpent)));
                        goldSpentUpdated = true;
                    }
                    if (typeof ALTA_DIAG_LOGS !== 'undefined') {
                        ALTA_DIAG_LOGS.push('TOKO-TX', `${itemId} x${qty} | ${finalTxId} | rev:${worldState.stateRevision}`);
                    }
                    renderRankBadges();
                    return { ok: true, txId: finalTxId, goldSpentUpdated, data };
                } finally {
                    officialShopBuyInProgress = false;
                }
            }

            function getVitalConfig() {
                const raw = (ecosystemData && ecosystemData.vitalConfig && typeof ecosystemData.vitalConfig === 'object') ? ecosystemData.vitalConfig : {};
                const clamp = (v, min, max, fb) => {
                    const n = Number(v);
                    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
                };
                return {
                    hpRegenAmount: Math.floor(clamp(raw.hpRegenAmount, 0, 500, 1)),
                    hpRegenIntervalSec: Math.floor(clamp(raw.hpRegenIntervalSec, 5, 300, 35)),
                    mpBaseRatePerSec: Number(clamp(raw.mpBaseRatePerSec, 0.01, 50, MP_BASE_RATE_PER_SEC).toFixed(2)),
                    mpExhaustRatePerSec: Number(clamp(raw.mpExhaustRatePerSec, 0.01, 10, MP_EXHAUST_RATE_PER_SEC).toFixed(2)),
                    criticalRegenMultiplier: Number(clamp(raw.criticalRegenMultiplier, 0.1, 5.0, 1.0).toFixed(2)),
                    exhaustedRegenMultiplier: Number(clamp(raw.exhaustedRegenMultiplier, 0.1, 5.0, 1.0).toFixed(2))
                };
            }

            function getSpConfig() {
                const raw = (ecosystemData && ecosystemData.spConfig && typeof ecosystemData.spConfig === 'object') ? ecosystemData.spConfig : {};
                const clampInt = (v, min, max, fb) => {
                    const n = Number(v);
                    return Number.isFinite(n) ? Math.floor(Math.min(max, Math.max(min, n))) : fb;
                };
                return {
                    spTier1Gain: clampInt(raw.spTier1Gain, 0, 20, 1),
                    spTier2Gain: clampInt(raw.spTier2Gain, 0, 20, 2),
                    spTier3Gain: clampInt(raw.spTier3Gain, 0, 20, 3),
                    spTier4Gain: clampInt(raw.spTier4Gain, 0, 30, 5),
                    uniqueJobBonusSp: clampInt(raw.uniqueJobBonusSp, 0, 10, 1),
                    milestoneEveryLevels: clampInt(raw.milestoneEveryLevels, 0, 50, 0),
                    milestoneBonusSp: clampInt(raw.milestoneBonusSp, 0, 20, 0)
                };
            }

            let vitalSyncInProgress = false;
            async function syncPendingVitalSpClaims() {
                if (vitalSyncInProgress) return false;
                if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
                if (!worldState || !worldState.player || !isValidAltaAccountId(worldState.accountId)) return false;
                const accId = normalizeAltaAccountId(worldState.accountId);
                vitalSyncInProgress = true;
                try {
                    const res = await fetch(`${API_BASE}/api/player/vital-sp/pending?accountId=${encodeURIComponent(accId)}&t=${Date.now()}`, { cache: 'no-store' });
                    if (!res.ok) return false;
                    const data = await res.json().catch(() => null);
                    if (!data || !data.ok) return false;
                    if (!Array.isArray(worldState.claimedVitalTxIds)) worldState.claimedVitalTxIds = [];
                    const pending = Array.isArray(data.pendingClaims) ? data.pendingClaims : [];
                    let appliedAny = false;
                    for (const claim of pending) {
                        if (!claim || !claim.claimId || !claim.hmacSignature) continue;
                        if (worldState.claimedVitalTxIds.includes(claim.claimId)) continue;
                        const claimRes = await fetch(`${API_BASE}/api/player/vital-sp/claim`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                accountId: accId,
                                claimId: claim.claimId,
                                hmacSignature: claim.hmacSignature
                            })
                        });
                        const claimData = await claimRes.json().catch(() => null);
                        if (claimRes.status === 409 && claimData && claimData.alreadyClaimed) {
                            worldState.claimedVitalTxIds.push(claim.claimId);
                            continue;
                        }
                        if (!claimRes.ok || !claimData || !claimData.ok) continue;
                        const pl = worldState.player;
                        if (!pl.alloc || typeof pl.alloc !== 'object') pl.alloc = { atk: 0, def: 0, agi: 0, int: 0, vit: 0, luk: 0 };
                        const c = claimData.claim || claim;
                        if (c.mode === 'reset_sp') {
                            let refunded = 0;
                            STAT_KEYS.forEach(k => {
                                refunded += Math.max(0, Math.floor(Number(pl.alloc[k]) || 0));
                                pl.alloc[k] = 0;
                            });
                            pl.sp = Math.max(0, Math.floor(Number(pl.sp) || 0) + refunded);
                        }
                        if (c.spSet !== null && c.spSet !== undefined) {
                            pl.sp = Math.max(0, Math.floor(Number(c.spSet) || 0));
                        } else if (Number(c.spDelta)) {
                            pl.sp = Math.max(0, Math.floor(Number(pl.sp) || 0) + Math.floor(Number(c.spDelta)));
                        }
                        if (c.allocPatch && typeof c.allocPatch === 'object') {
                            STAT_KEYS.forEach(k => {
                                if (c.allocPatch[k] !== undefined && c.allocPatch[k] !== null) {
                                    const patchV = Math.floor(Number(c.allocPatch[k]) || 0);
                                    if (c.allocMode === 'set') pl.alloc[k] = Math.max(0, patchV);
                                    else pl.alloc[k] = Math.max(0, Math.floor(Number(pl.alloc[k]) || 0) + patchV);
                                }
                            });
                        }
                        if (c.clearExhausted) {
                            pl.exhausted = false;
                            pl.debuffs = [];
                        }
                        if (c.fullVital && typeof computeStats === 'function') {
                            const stPost = computeStats(pl);
                            pl.hp = stPost.maxHp;
                            pl.mp = stPost.maxMp;
                            pl.hpAccumMs = 0;
                            pl.mpAccumMs = 0;
                        }
                        worldState.claimedVitalTxIds.push(claim.claimId);
                        if (worldState.claimedVitalTxIds.length > 100) {
                            worldState.claimedVitalTxIds = worldState.claimedVitalTxIds.slice(-100);
                        }
                        appliedAny = true;
                        if (typeof addLog === 'function') {
                            addLog(`[CHAIN v16] Klaim Vital/SP Resmi (${claim.claimId}): ${c.reason || c.mode}.`, 'system');
                        }
                    }
                    if (appliedAny) {
                        if (typeof flushSaveStrict === 'function') {
                            flushSaveStrict({ userAction: true, forceOverwrite: true, pillar: 'user', reason: 'Klaim Vital/SP Resmi Blockchain v16' });
                        }
                        if (typeof renderStatic === 'function') renderStatic();
                        if (typeof renderCharsView === 'function') renderCharsView();
                        if (typeof showToast === 'function') showToast('⚡ Penyesuaian Vital/SP Resmi dari Admin diterapkan!');
                    }
                    return appliedAny;
                } catch (_) {
                    return false;
                } finally {
                    vitalSyncInProgress = false;
                }
            }

            function initOnBoot() {
                if (initialized) return;
                initialized = true;
                installErrorCapture();
                fetchEcosystem(false);
                fetchEconomyStatus();
                syncMusicPermission();
                syncPendingVitalSpClaims();
                pingOnline(true);
                setInterval(() => {
                    if (typeof document !== 'undefined' && document.hidden) return;
                    pingOnline(true);
                }, 45000);
                setInterval(() => {
                    if (typeof document !== 'undefined' && document.hidden) return;
                    fetchEcosystem(false);
                    fetchEconomyStatus();
                    syncPendingVitalSpClaims();
                    if (isMasterUnlocked()) checkMasterStatus();
                }, 60000);
                if (typeof window !== 'undefined') {
                    window.addEventListener('beforeunload', () => {
                        try {
                            if (worldState && isValidAltaAccountId(worldState.accountId) && navigator.sendBeacon) {
                                navigator.sendBeacon(`${API_BASE}/api/online/ping`, new Blob([JSON.stringify({
                                    accountId: normalizeAltaAccountId(worldState.accountId),
                                    online: false
                                })], { type: 'application/json' }));
                            }
                        } catch (e) {}
                    });
                }
            }

            function formatWitaDateTime(ts = Date.now()) {
                const t = Number(ts) || Date.now();
                try {
                    return new Intl.DateTimeFormat('id-ID', {
                        timeZone: 'Asia/Makassar',
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false
                    }).format(new Date(t)) + ' WITA';
                } catch (_) {
                    const d = new Date(t + 8 * 3600000);
                    const p = (n) => String(n).padStart(2, '0');
                    return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} WITA`;
                }
            }

            function getActiveLiveEvents(now = Date.now()) {
                const ecoEvents = (ecosystemData && Array.isArray(ecosystemData.events)) ? ecosystemData.events : [];
                const byId = new Map();
                ecoEvents.forEach(ev => { if (ev && ev.id) byId.set(ev.id, ev); });
                if (typeof cachedLiveKvEventsForModal !== 'undefined' && Array.isArray(cachedLiveKvEventsForModal)) {
                    cachedLiveKvEventsForModal.forEach(ev => {
                        const eid = (ev && (ev.id || (ev.key || '').replace(/^event:/, ''))) || '';
                        if (eid && !byId.has(eid)) byId.set(eid, { ...ev, id: eid });
                    });
                }
                return Array.from(byId.values()).filter(ev => {
                    if (!ev || ev.active === false) return false;
                    if (ev.startAt && Number(ev.startAt) > now) return false;
                    if (ev.endAt && Number(ev.endAt) > 0 && now > Number(ev.endAt)) return false;
                    return true;
                });
            }

            function getActiveEventModifiers(now = Date.now()) {
                const mods = {
                    all_stats: 0, atk: 0, def: 0, agi: 0, int: 0, vit: 0, luk: 0,
                    exp_rate: 0, drop_rate: 0, skill_mp_cost: 0, crit_rate: 0
                };
                getActiveLiveEvents(now).forEach(ev => {
                    const m = ev && ev.modifier;
                    if (!m || !m.targetType) return;
                    const key = String(m.targetType).trim();
                    if (Object.prototype.hasOwnProperty.call(mods, key)) {
                        mods[key] += (Number(m.deltaPct) || 0);
                    }
                });
                return mods;
            }

            function getLiveBalanceFeed24h(now = Date.now()) {
                const raw = (ecosystemData && Array.isArray(ecosystemData.liveBalanceFeed)) ? ecosystemData.liveBalanceFeed : [];
                return raw.filter(f => f && ((Number(f.expiresAt) > now) || (now - (Number(f.createdAt) || 0)) < 86400000));
            }

            async function claimEventReward(eventId) {
                if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.requireOnline('Klaim Hadiah Event')) return;
                if (!worldState || !worldState.player) return;
                const accId = normalizeAltaAccountId(worldState.accountId);
                if (!isValidAltaAccountId(accId)) return showToast('ID Akun belum siap.', true);
                try {
                    if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                        await ALTA_CLOUD_KEY.uploadSaveToKv({ immediate: true, forceKv: true }).catch(() => {});
                    }
                    const res = await fetch(`${API_BASE}/api/events/claim`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ accountId: accId, eventId })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (checkCheatResponse(data, res.status)) return;
                    if (!res.ok || !data.ok) {
                        return showToast(data.error || 'Gagal mengklaim hadiah event.', true);
                    }
                    worldState.player.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
                    if (Array.isArray(data.claimedEventIds)) worldState.claimedEventIds = data.claimedEventIds;
                    else worldState.claimedEventIds = (worldState.claimedEventIds || []).concat([eventId]);
                    if (data.rewardItemId && typeof ALTA_KV_CATALOG !== 'undefined') {
                        const catEntry = ALTA_KV_CATALOG.getEntryById ? ALTA_KV_CATALOG.getEntryById(data.rewardItemId) : null;
                        if (catEntry && typeof window.grantDynamicCatalogEntryToState === 'function') {
                            window.grantDynamicCatalogEntryToState(catEntry, 1);
                        }
                    }
                    await fetchEconomyStatus();
                    saveState({ userAction: true });
                    renderStatic();
                    renderEventModal();
                    syncEventNotifDot();
                    showToast(`🎁 Hadiah Event diklaim (+${formatNumber(data.awardedGold || 0)} Gold)!`);
                } catch (e) {
                    showToast('Koneksi gagal saat klaim hadiah event.', true);
                }
            }

            return {
                initOnBoot,
                fetchEcosystem,
                fetchEconomyStatus,
                pingOnline,
                fetchOnlineCount,
                syncMusicPermission,
                isMasterUnlocked,
                getMasterHeaders,
                unlockMasterKey,
                logoutMasterSession,
                checkMasterStatus,
                punishPlayerWithMaster,
                renderMasterUi,
                renderMasterMonitor,
                setMonitorOpen: (v) => { monitorOpen = Boolean(v); renderMasterUi(); },
                checkCheatResponse,
                triggerAntiCheatLock,
                syncAfterAntiCheat,
                getEcosystem: () => ecosystemData,
                getVault: () => economyVault,
                setVault: (v) => { if (v) economyVault = v; },
                getErrorBuffer: () => errorBuffer.slice(),
                getRankTiers,
                getRankOrder,
                getRankInfo,
                meetsRankGate,
                normalizePlayerRankStars,
                applyDefeatStarPenalty,
                renderRankBadges,
                getShopStock,
                getItemOverride,
                getCanonicalShopPrice,
                isItemVisibleInShop,
                buyFromOfficialShop,
                formatWitaDateTime,
                getActiveLiveEvents,
                getActiveEventModifiers,
                getLiveBalanceFeed24h,
                claimEventReward,
                getWorldRates: () => (ecosystemData && ecosystemData.worldRates) ? ecosystemData.worldRates : { expMultiplier: 1, dropMultiplier: 1, goldEventBonus: 0 },
                getCustomizationConfig: () => (ecosystemData && ecosystemData.gameCustomization) ? ecosystemData.gameCustomization : { allowNameChange: true, allowAgeChange: true, allowTitleChange: true, allowAvatarChange: true, allowJobChange: true, canonSingleJobLock: true, nameFeeGold: 0, ageFeeGold: 0, titleFeeGold: 0, avatarFeeGold: 0, jobFeeGold: 0 },
                getSkinsCatalog: () => (ecosystemData && Array.isArray(ecosystemData.skinsCatalog)) ? ecosystemData.skinsCatalog : [],
                getActiveSkin: (p) => {
                    const sid = p && p.activeSkinId ? String(p.activeSkinId).toUpperCase() : '';
                    if (!sid) return null;
                    if (typeof ALTA_CUSTOMIZATION !== 'undefined' && typeof ALTA_CUSTOMIZATION.getSkinById === 'function') {
                        const found = ALTA_CUSTOMIZATION.getSkinById(sid);
                        if (found) return found;
                    }
                    if (!ecosystemData || !Array.isArray(ecosystemData.skinsCatalog)) return null;
                    return ecosystemData.skinsCatalog.find(s => s && String(s.id || '').toUpperCase() === sid && s.active !== false) || null;
                },
                clearStaleShopCache,
                getAllTowerProfiles,
                getActiveTowerConfig,
                getTowerFloorConfig,
                getPvpConfig,
                getVitalConfig,
                getSpConfig,
                syncPendingVitalSpClaims,
                isBuyingOfficialShop: () => officialShopBuyInProgress,
                getApiBase: () => API_BASE
            };
        })();
        window.ALTA_ECOSYSTEM = ALTA_ECOSYSTEM;

        /* ==========================================================================
           ALTA_USER_GUARD (PEMANTAU INTEGRITAS OFFLINE & HEMAT DAYA)
           ========================================================================== */
        const ALTA_USER_GUARD = (() => {
            const QUEUE_KEY = 'ALTA_PENDING_INTEGRITY_QUEUE';
            const COOLDOWN_MS = 300000; // 5 menit per jenis anomali
            const lastAlertByKind = {};
            let lastCheckAt = 0;

            function readQueue() {
                try {
                    const raw = localStorage.getItem(QUEUE_KEY);
                    const arr = raw ? JSON.parse(raw) : [];
                    return Array.isArray(arr) ? arr : [];
                } catch (e) { return []; }
            }

            function writeQueue(arr) {
                try {
                    localStorage.setItem(QUEUE_KEY, JSON.stringify((arr || []).slice(-10)));
                } catch (e) {}
            }

            function enqueueAnomaly(kind, detail) {
                const now = Date.now();
                if (lastAlertByKind[kind] && (now - lastAlertByKind[kind]) < COOLDOWN_MS) return;
                lastAlertByKind[kind] = now;
                const q = readQueue();
                q.push({
                    kind: String(kind || 'integrity_check').slice(0, 48),
                    detail: String(detail || '').slice(0, 300),
                    at: now,
                    witaTime: (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.formatWitaDateTime)
                        ? ALTA_ECOSYSTEM.formatWitaDateTime(now)
                        : new Date(now).toISOString()
                });
                writeQueue(q);
            }

            async function flushQueue() {
                if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
                const q = readQueue();
                if (!q.length) return;
                const accId = (typeof worldState !== 'undefined' && worldState && worldState.accountId) ? String(worldState.accountId) : '';
                if (!/^ALTA-[A-Z0-9]{4,16}$/i.test(accId)) return;
                const first = q[0];
                try {
                    const res = await fetch('https://alta-social-backend.opguwehmc.workers.dev/api/bugs/report', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            accountId: accId,
                            category: 'client_integrity_guard',
                            severity: 'medium',
                            message: `[ALTA_USER_GUARD] ${first.kind}: ${first.detail} (${first.witaTime})`,
                            context: { kind: first.kind, at: first.at }
                        })
                    });
                    if (res.ok) {
                        writeQueue(q.slice(1));
                    }
                } catch (e) {}
            }

            function checkNow(reason = 'auto') {
                const now = Date.now();
                if (reason !== 'boot' && (now - lastCheckAt) < 15000) return;
                lastCheckAt = now;
                try {
                    if (typeof worldState === 'undefined' || !worldState || !worldState.player) return;
                    const p = worldState.player;
                    if (Number(p.gold) < 0 || !Number.isFinite(Number(p.gold))) {
                        enqueueAnomaly('invalid_gold_value', `Gold lokal tidak wajar: ${p.gold}`);
                    }
                    if (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getVault()) {
                        const v = ALTA_ECOSYSTEM.getVault();
                        if (Number(p.gold) > Number(v.universeTotalGold || 10000000)) {
                            enqueueAnomaly('gold_exceeds_universe', `Gold lokal melebihi batas semesta (${p.gold})`);
                        }
                    }
                    if (typeof ALTA_VAULT !== 'undefined' && ALTA_VAULT.isBootVerified && ALTA_VAULT.isBootVerified()) {
                        const rawSaved = localStorage.getItem(STORAGE_KEY);
                        if (!rawSaved && worldState.locked) {
                            enqueueAnomaly('missing_local_save_while_locked', 'Save lokal hilang saat sesi berjalan.');
                        }
                    }
                } catch (e) {}
                flushQueue();
            }

            return { checkNow, enqueueAnomaly, flushQueue };
        })();
        window.ALTA_USER_GUARD = ALTA_USER_GUARD;

        /* ==========================================================================
           BAGIAN D, G, H: RING BUFFER DIAGNOSTIK (20), COMBAT GUARD & SANDBOX VFX
           ========================================================================== */
        const ALTA_DIAG_LOGS = (() => {
            const MAX_ENTRIES = 20;
            const buffer = [];
            function push(tag, text) {
                const now = Date.now();
                let wita = '';
                try {
                    wita = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.formatWitaDateTime)
                        ? ALTA_ECOSYSTEM.formatWitaDateTime(now)
                        : new Date(now).toISOString();
                } catch (_) { wita = new Date(now).toISOString(); }
                buffer.unshift({
                    at: now,
                    wita,
                    tag: String(tag || 'SYS').toUpperCase().slice(0, 20),
                    text: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 220)
                });
                if (buffer.length > MAX_ENTRIES) buffer.length = MAX_ENTRIES;
            }
            function list() {
                return buffer.slice();
            }
            return { push, list };
        })();
        window.ALTA_DIAG_LOGS = ALTA_DIAG_LOGS;

        const ALTA_CombatGuard = (() => {
            let lastActionMs = 0;
            let lastToken = '';
            let lastTokenAt = 0;

            function block(reason, opts = {}) {
                const msg = String(reason || 'Aksi tempur diblokir oleh CombatGuard.');
                ALTA_DIAG_LOGS.push('COMBAT-GUARD', `BLOCK [${opts.action || 'unknown'}]: ${msg}`);
                if (!opts.silent) {
                    if (typeof appendBattleLog === 'function' && opts.mode === 'tower') {
                        appendBattleLog(`🛡️ [CombatGuard] ${msg}`, 'text-rose-300');
                    }
                    if (typeof showToast === 'function') showToast(`🛡️ ${msg}`, true);
                }
                return { ok: false, reason: msg, token: '' };
            }

            function authorize(opts = {}) {
                const now = Date.now();
                if (!worldState || !worldState.player) return block('Karakter belum siap.', opts);
                if (worldState.cheatFlagged) return block('Akun terkunci Anti-Cheat.', opts);
                if (Number(worldState.suspendedUntil || 0) > now) return block('Akun sedang terkena sanksi suspensi.', opts);
                const c = worldState.player;
                const mode = String(opts.mode || 'tower');
                const minGap = Number.isFinite(Number(opts.minIntervalMs)) ? Number(opts.minIntervalMs) : 180;
                if (minGap > 0 && (now - lastActionMs) < minGap) {
                    return block('Terlalu cepat! Jeda antar aksi minimal 180ms.', { ...opts, silent: true });
                }

                if (mode === 'tower') {
                    const b = worldState.activeBattle;
                    if (!b || b.finished) return block('Pertarungan Menara tidak aktif.', opts);
                    if (Number(c.hp) <= 0) return block('HP karakter habis (0 HP).', opts);
                    const debuffs = Array.isArray(c.debuffs) ? c.debuffs : [];
                    if (debuffs.some(d => d && d.turns > 0 && /stun|pingsan|beku|freeze/i.test(String(d.id || d.name || '')))) {
                        return block('Karakter sedang terkena efek Stun/Beku!', opts);
                    }
                    if (opts.action === 'skill') {
                        const sk = (c.skills || []).find(s => s && s.id === opts.skillId);
                        if (!sk || sk.type !== 'Aktif') return block('Skill tidak ditemukan atau tidak aktif.', opts);
                        if (typeof getSkillCdRemainingMs === 'function' && getSkillCdRemainingMs(b, sk.id) > 0) {
                            return block(`${sk.name} masih dalam masa Cooldown.`, opts);
                        }
                        const cost = typeof skillMpCost === 'function' ? skillMpCost(c, sk.mp, sk.effectKind) : (Number(sk.mp) || 0);
                        if (c.exhausted || Number(c.mp) < cost) return block('MP tidak cukup atau tubuh sedang Kelelahan.', opts);
                    } else if (opts.action === 'job_skill') {
                        const js = typeof jobSkill === 'function' ? jobSkill(c) : null;
                        if (!js) return block('Skill Job belum tersedia.', opts);
                        if ((b.jobCd || 0) > 0) return block(`${js.name} masih Cooldown.`, opts);
                        const cost = typeof skillMpCost === 'function' ? skillMpCost(c, js.mp) : (Number(js.mp) || 0);
                        if (c.exhausted || Number(c.mp) < cost) return block('MP tidak cukup untuk Skill Job.', opts);
                    } else if (opts.action === 'attack') {
                        const cost = Number(opts.mpCost) || 4;
                        if (Number(c.mp) < cost) return block('Tenaga/MP tidak mencukupi untuk menyerang.', opts);
                    }
                } else if (mode === 'arena') {
                    const actor = opts.actor;
                    if (!actor || actor.eliminated || Number(actor.hp) <= 0) {
                        return block('Petarung Anda sudah tereliminasi dari Survival Arena.', opts);
                    }
                    if (opts.action === 'skill' && Number(actor.mp) < 25) return block('MP Survival Arena kurang (< 25 MP).', opts);
                    if (opts.action === 'artifact' && Number(actor.mp) < 35) return block('MP Survival Arena kurang (< 35 MP).', opts);
                } else if (mode === 'consumable') {
                    if (!c.consumables || (parseInt(c.consumables[opts.itemId], 10) || 0) <= 0) {
                        return block('Stok item konsumsi habis.', opts);
                    }
                }

                lastActionMs = now;
                lastToken = `CG-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
                lastTokenAt = now;
                return { ok: true, token: lastToken };
            }

            function isTokenValid(token) {
                return Boolean(token && token === lastToken && (Date.now() - lastTokenAt) <= 4000);
            }

            return { authorize, isTokenValid };
        })();
        window.ALTA_CombatGuard = ALTA_CombatGuard;

        const ALTA_VFX_HOST = (() => {
            const LITE_KEY = 'ALTA_LITE_VFX';
            let clearTimer = null;
            let listenerBound = false;

            function isLiteMode() {
                try {
                    return window.localStorage && window.localStorage.getItem(LITE_KEY) === '1';
                } catch (_) { return false; }
            }

            function syncLiteModeUi() {
                const btn = document.getElementById('btn-lite-vfx-toggle');
                const on = isLiteMode();
                if (btn) {
                    btn.textContent = on ? 'AKTIF (Hemat FPS)' : 'NONAKTIF (Full VFX)';
                    btn.className = on
                        ? 'sys-btn px-2.5 py-1.5 rounded font-bold text-[10px] shrink-0 border-emerald-400/70 text-emerald-200'
                        : 'sys-btn px-2.5 py-1.5 rounded font-bold text-[10px] shrink-0 border-amber-400/60 text-amber-200';
                }
            }

            function toggleLiteMode() {
                const next = !isLiteMode();
                try { if (window.localStorage) window.localStorage.setItem(LITE_KEY, next ? '1' : '0'); } catch (_) {}
                if (next) stopAll();
                syncLiteModeUi();
                if (typeof showToast === 'function') {
                    showToast(next ? '⚡ VFX Ringan / Hemat FPS diaktifkan.' : '✨ Mode VFX Penuh diaktifkan.');
                }
                return next;
            }

            function getItemVfxCode(itemId) {
                if (!itemId) return '';
                if (typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.getItemOverride === 'function') {
                    const ov = ALTA_ECOSYSTEM.getItemOverride(itemId);
                    if (ov && typeof ov.htmlVfx === 'string' && ov.htmlVfx.trim()) return ov.htmlVfx.trim();
                }
                if (typeof CUSTOM_CONSUMABLE_CATALOG !== 'undefined') {
                    const cc = CUSTOM_CONSUMABLE_CATALOG.find(x => x && x.id === itemId && typeof x.htmlVfx === 'string' && x.htmlVfx.trim());
                    if (cc) return cc.htmlVfx.trim();
                }
                if (typeof SKILL_CATALOG !== 'undefined') {
                    const sk = SKILL_CATALOG.find(x => x && (x.id === itemId || x.catalogId === itemId) && typeof x.htmlVfx === 'string' && x.htmlVfx.trim());
                    if (sk) return sk.htmlVfx.trim();
                }
                if (typeof ITEM_CATALOG !== 'undefined') {
                    const it = ITEM_CATALOG.find(x => x && x.id === itemId && typeof x.htmlVfx === 'string' && x.htmlVfx.trim());
                    if (it) return it.htmlVfx.trim();
                }
                return '';
            }

            function bindMessageListener() {
                if (listenerBound || typeof window === 'undefined') return;
                listenerBound = true;
                window.addEventListener('message', (ev) => {
                    const f1 = document.getElementById('alta-html-vfx-frame');
                    const f2 = document.getElementById('alta-arena-vfx-frame');
                    const validSource = (f1 && ev.source === f1.contentWindow) || (f2 && ev.source === f2.contentWindow);
                    if (!validSource) return;
                    const d = ev.data;
                    if (!d || typeof d !== 'object' || d.type !== 'ALTA_VFX_EVENT') return;
                    if (d.phase === 'done' || d.phase === 'stop') {
                        const target = (f1 && ev.source === f1.contentWindow) ? f1 : f2;
                        if (target) {
                            target.classList.add('hidden');
                            target.removeAttribute('srcdoc');
                        }
                    }
                });
            }

            function stopAll() {
                if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
                ['alta-html-vfx-frame', 'alta-arena-vfx-frame'].forEach(fid => {
                    const el = document.getElementById(fid);
                    if (el) {
                        el.classList.add('hidden');
                        el.removeAttribute('srcdoc');
                    }
                });
            }

            function play({ frameId = 'alta-html-vfx-frame', guardToken = '', itemId = '', htmlCode = '', label = '', color = '#38bdf8', forceSimpleBurst = false } = {}) {
                if (isLiteMode()) return false;
                if (!ALTA_CombatGuard.isTokenValid(guardToken)) return false;
                const rawSnippet = String(htmlCode || getItemVfxCode(itemId) || '').trim();
                if (!rawSnippet && !forceSimpleBurst) return false;
                bindMessageListener();

                const frame = document.getElementById(frameId);
                if (!frame) return false;
                // Paksa sandbox ketat tanpa allow-same-origin
                frame.setAttribute('sandbox', 'allow-scripts');

                const safeTitle = String(label || 'ALTA VFX').replace(/[<>&"]/g, '');
                const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(String(color || '')) ? color : '#38bdf8';
                const inner = rawSnippet || `<div class="burst"><span>${safeTitle}</span></div><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center}.burst{padding:10px 18px;border-radius:12px;border:2px solid ${safeColor};background:rgba(9,13,22,.72);color:#fff;font:800 13px monospace;box-shadow:0 0 28px ${safeColor};animation:pop .9s ease-out forwards}@keyframes pop{0%{transform:scale(.6);opacity:0}25%{transform:scale(1.12);opacity:1}100%{transform:scale(1.3);opacity:0}}</style>`;
                const doc = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent;pointer-events:none;}</style></head><body>${inner}<script>setTimeout(function(){try{parent.postMessage({type:'ALTA_VFX_EVENT',phase:'done'},'*');}catch(_){}},1800);<\/script></body></html>`;

                frame.srcdoc = doc;
                frame.classList.remove('hidden');
                if (clearTimer) clearTimeout(clearTimer);
                clearTimer = setTimeout(() => {
                    frame.classList.add('hidden');
                    frame.removeAttribute('srcdoc');
                }, 2300);
                return true;
            }

            return { isLiteMode, toggleLiteMode, syncLiteModeUi, play, stopAll, getItemVfxCode };
        })();
        window.ALTA_VFX_HOST = ALTA_VFX_HOST;

        function openMasterKeyModal() {
            const st = document.getElementById('master-key-modal-status');
            if (st) st.textContent = ALTA_ECOSYSTEM.isMasterUnlocked() ? 'Sesi Kunci Master sedang aktif di memori tab ini.' : '';
            const inp = document.getElementById('inp-master-key-input');
            if (inp) inp.value = '';
            openModal('modal-master-key');
        }

        async function submitMasterKeyUnlock() {
            const inp = document.getElementById('inp-master-key-input');
            const st = document.getElementById('master-key-modal-status');
            const btn = document.getElementById('btn-master-key-unlock');
            const val = inp ? inp.value : '';
            if (btn) btn.disabled = true;
            if (st) st.textContent = 'Memverifikasi Kunci Master ke server...';
            try {
                const res = await ALTA_ECOSYSTEM.unlockMasterKey(val);
                if (res.ok) {
                    if (inp) inp.value = '';
                    closeModal('modal-master-key');
                    showToast('👑 Kunci Master terhubung (disimpan di memori RAM saja)!');
                } else if (st) {
                    st.textContent = res.error || 'Gagal verifikasi.';
                }
            } finally {
                if (btn) btn.disabled = false;
            }
        }

        function toggleMasterMonitor(open) {
            ALTA_ECOSYSTEM.setMonitorOpen(open);
        }

        let lastBugDiagCache = { witaTime: '-', auditNote: 'Belum diambil (gunakan offline/online scan)', chainOk: '-' };

        function computeLocalChainSealStatus() {
            if (!worldState) return 'MISSING';
            if (!worldState.altaChainSeal || !worldState.altaChainSeal.merkleRoot) return 'UNSEALED';
            if (typeof ALTA_VAULT !== 'undefined' && typeof ALTA_VAULT.hasUnsavedPillarChanges === 'function') {
                return ALTA_VAULT.hasUnsavedPillarChanges(worldState) ? 'MISMATCH (UNCOMMITTED)' : 'MATCH';
            }
            return 'MATCH';
        }

        function generateBugAiV2ReportText(userMessage = '') {
            const p = (worldState && worldState.player) || {};
            const eco = ALTA_ECOSYSTEM.getEcosystem() || {};
            const vault = ALTA_ECOSYSTEM.getVault() || {};
            const sealStatus = computeLocalChainSealStatus();
            const logs20 = ALTA_DIAG_LOGS.list();
            const errs = ALTA_ECOSYSTEM.getErrorBuffer();
            const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';
            const lines = [
                '=== SISTEM_ALTA BUG AI v2 DIAGNOSTIC REPORT ===',
                `Timestamp_WITA : ${ALTA_ECOSYSTEM.formatWitaDateTime ? ALTA_ECOSYSTEM.formatWitaDateTime(Date.now()) : new Date().toISOString()}`,
                `UI_Version     : ${typeof UI_VERSION_CODE !== 'undefined' ? UI_VERSION_CODE : BUILD_VERSION}`,
                `Eco_Version    : ${eco.gameVersion || BUILD_VERSION}`,
                `Chain_Protocol : ALTA-Chain v17 (${sealStatus})`,
                `Account_ID     : ${(worldState && worldState.accountId) || '-'}`,
                `State_Revision : ${(worldState && worldState.stateRevision) || 0}`,
                `Player_Snapshot: Name=${p.name || '-'} | Lv.${p.level || 1} | Rank=${p.rankTier || 'F'}(${p.rankStars || 0}*) | Gold=${p.gold || 0} | GoldSpent=${(p.stats && p.stats.goldSpent) || 0}`,
                `User_Agent     : ${ua}`,
                `Merkle_Root    : ${(worldState && worldState.altaChainSeal && worldState.altaChainSeal.merkleRoot) ? worldState.altaChainSeal.merkleRoot.slice(0, 24) + '...' : '-'}`,
                `Chain_Verify   : ${lastBugDiagCache.chainOk}`,
                `Audit_8_Bucket : ${lastBugDiagCache.auditNote}`,
                `Vault_Status   : AdminVault=${vault.adminVaultGold ?? '-'} | Pool=${vault.towerPoolGold ?? '-'} | Supply=${vault.universeTotalGold ?? 10000000}`,
                `User_Note      : ${String(userMessage || '-').trim() || '-'}`,
                '',
                '--- LOG TERAKHIR GAME (20 EVENT) ---',
                ...(logs20.length ? logs20.map((l, i) => `${String(i + 1).padStart(2, '0')}. [${l.wita}] [${l.tag}] ${l.text}`) : ['(Belum ada aktivitas tercatat)']),
                '',
                '--- RUNTIME ERRORS ---',
                ...(errs.length ? errs.map((e, i) => `${i + 1}. [${e.at}] ${e.msg} (${e.src}:${e.line})`) : ['(Tidak ada error runtime JS)'])
            ];
            return lines.join('\n');
        }

        async function refreshBugAiV2DiagAsync() {
            const box = document.getElementById('bug-v2-diag-summary');
            const apiBase = ALTA_ECOSYSTEM.getApiBase ? ALTA_ECOSYSTEM.getApiBase() : 'https://alta-social-backend.opguwehmc.workers.dev';
            const sealStatus = computeLocalChainSealStatus();
            try {
                const [chainRes, ecoStatusRes] = await Promise.all([
                    fetch(`${apiBase}/api/chain/verify?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
                    fetch(`${apiBase}/api/economy/status?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null)
                ]);
                if (chainRes && chainRes.ok) {
                    lastBugDiagCache.chainOk = chainRes.intact ? `MATCH (${chainRes.totalBlocks || 0} blok utuh)` : `MISMATCH (blok #${chainRes.brokenIndex})`;
                }
                if (ALTA_ECOSYSTEM.isMasterUnlocked()) {
                    const auditRes = await fetch(`${apiBase}/api/economy/audit?t=${Date.now()}`, { headers: { ...ALTA_ECOSYSTEM.getMasterHeaders() }, cache: 'no-store' })
                        .then(r => r.ok ? r.json() : null).catch(() => null);
                    if (auditRes && auditRes.audit) {
                        const a = auditRes.audit;
                        lastBugDiagCache.auditNote = `${a.status || 'OK'} (Diff: ${a.diff ?? 0} G • Supply: ${a.observedTotal ?? '-'} / ${a.universeTotal ?? 10000000})`;
                    }
                } else if (ecoStatusRes && ecoStatusRes.vault) {
                    const v = ecoStatusRes.vault;
                    lastBugDiagCache.auditNote = `Publik Vault OK (Brankas:${v.adminVaultGold}, Pool:${v.towerPoolGold}, Cap:${v.universeTotalGold})`;
                }
            } catch (_) {}
            if (box) {
                box.innerHTML = `
                    <div>🛡️ <strong>ALTA-Chain v17:</strong> ${escapeHtml(sealStatus)} • Ledger: ${escapeHtml(lastBugDiagCache.chainOk)}</div>
                    <div class="truncate">📊 <strong>Audit 8-Bucket:</strong> ${escapeHtml(lastBugDiagCache.auditNote)}</div>
                    <div>📋 <strong>Log Game:</strong> ${ALTA_DIAG_LOGS.list().length}/20 event • <strong>UI:</strong> ${escapeHtml(typeof UI_VERSION_CODE !== 'undefined' ? UI_VERSION_CODE : BUILD_VERSION)}</div>
                `;
            }
        }

        function downloadBugAiV2Txt() {
            const msg = document.getElementById('bug-report-message')?.value || '';
            const txt = generateBugAiV2ReportText(msg);
            const accId = (worldState && worldState.accountId) ? worldState.accountId : 'ALTA';
            try {
                const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `bug-ai-v2-${accId}.txt`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1500);
                showToast('📄 File Bug AI v2 (.txt) berhasil diunduh!');
            } catch (_) {
                showToast('Gagal mengunduh file Bug AI v2.', true);
            }
        }

        function openBugReportModal() {
            const prev = document.getElementById('bug-runtime-preview');
            const errs = ALTA_ECOSYSTEM.getErrorBuffer();
            if (prev) {
                prev.innerHTML = errs.length
                    ? errs.slice(0, 5).map(e => `<div class="text-rose-300 truncate">[${escapeHtml(e.at.slice(11, 19))}] ${escapeHtml(e.msg)}</div>`).join('')
                    : 'Tidak ada error JS runtime tercatat di sesi ini.';
            }
            const st = document.getElementById('bug-report-status');
            if (st) st.textContent = '';
            openModal('modal-bug-report');
            refreshBugAiV2DiagAsync();
        }

        async function submitBugReport() {
            const cat = document.getElementById('bug-report-category')?.value || 'gameplay_bug';
            const msg = String(document.getElementById('bug-report-message')?.value || '').trim();
            const st = document.getElementById('bug-report-status');
            const btn = document.getElementById('btn-submit-bug-report');
            if (!msg) {
                if (st) st.textContent = 'Pesan laporan wajib diisi.';
                return;
            }
            if (btn) btn.disabled = true;
            if (st) st.textContent = 'Mengirim laporan + diagnostik Bug AI v2 ke Admin...';
            try {
                const p = (worldState && worldState.player) || {};
                const bugAiV2Txt = generateBugAiV2ReportText(msg);
                const res = await fetch('https://alta-social-backend.opguwehmc.workers.dev/api/bugs/report', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        accountId: worldState && worldState.accountId ? worldState.accountId : '',
                        category: cat,
                        severity: ALTA_ECOSYSTEM.getErrorBuffer().length > 0 ? 'high' : 'medium',
                        message: msg,
                        context: {
                            version: (ALTA_ECOSYSTEM.getEcosystem() && ALTA_ECOSYSTEM.getEcosystem().gameVersion) || BUILD_VERSION,
                            uiVersion: typeof UI_VERSION_CODE !== 'undefined' ? UI_VERSION_CODE : BUILD_VERSION,
                            chainVersion: 'v17',
                            chainSealStatus: computeLocalChainSealStatus(),
                            userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
                            stateRevision: (worldState && worldState.stateRevision) || 0,
                            level: p.level || 1,
                            rankTier: p.rankTier || 'F',
                            gold: p.gold || 0,
                            activeTab,
                            appMode,
                            diagLogs20: ALTA_DIAG_LOGS.list(),
                            bugAiV2Report: bugAiV2Txt,
                            runtimeErrors: ALTA_ECOSYSTEM.getErrorBuffer().slice(0, 5)
                        }
                    })
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok && data.ok) {
                    const inp = document.getElementById('bug-report-message');
                    if (inp) inp.value = '';
                    closeModal('modal-bug-report');
                    showToast('🐞 Laporan Bug AI v2 & log diagnostik terkirim ke Admin!');
                } else if (st) {
                    st.textContent = data.error || 'Gagal mengirim laporan.';
                }
            } catch (e) {
                if (st) st.textContent = 'Koneksi gagal saat mengirim laporan.';
            } finally {
                if (btn) btn.disabled = false;
            }
        }

        function openUpdateLogsModal() {
            const eco = ALTA_ECOSYSTEM.getEcosystem();
            const ver = (typeof window !== 'undefined' && window.__ALTA_UI_VERSION_LABEL) ? window.__ALTA_UI_VERSION_LABEL : formatAltaVersion(BUILD_VERSION);
            setText('modal-update-ver-label', ver);
            const listEl = document.getElementById('modal-update-logs-list');
            const logs = (eco && Array.isArray(eco.updateLogs) && eco.updateLogs.length > 0)
                ? eco.updateLogs
                : UPDATE_LOG.map(u => ({ version: u.version, tag: 'MAJOR', title: u.title, note: '', bullets: [], witaDate: u.date, releasedAt: Date.now() }));
            if (listEl) {
                listEl.innerHTML = logs.map(l => {
                    const bulletsHtml = Array.isArray(l.bullets) && l.bullets.length
                        ? `<ul class="update-feature-list mt-1.5">${l.bullets.map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
                        : '';
                    return `
                        <div class="rounded-lg bg-slate-950/90 border border-amber-500/35 p-3 space-y-1.5">
                            <div class="flex items-center justify-between gap-2 flex-wrap">
                                <div class="flex items-center gap-1.5">
                                    <span class="alta-info-pill">${escapeHtml(l.tag || 'MAJOR')}</span>
                                    <span class="font-black text-amber-300">v${escapeHtml(String(l.version || '').replace(/^v/i, ''))}</span>
                                </div>
                                <span class="text-[10px] text-slate-400">${escapeHtml(l.witaDate || (l.releasedAt ? ALTA_ECOSYSTEM.formatWitaDateTime(l.releasedAt) : '-'))}</span>
                            </div>
                            <div class="font-bold text-white text-xs">${escapeHtml(l.title || l.note || '-')}</div>
                            ${l.note && l.title !== l.note ? `<div class="text-slate-300 leading-snug">${escapeHtml(l.note)}</div>` : ''}
                            ${bulletsHtml}
                        </div>
                    `;
                }).join('');
            }
            openModal('modal-update-logs');
        }

        // Sinkronisasi status ON/OFF & Event Chaos tombol lobi Ruang Wawancara (0 polling)
        (function () {
            const API_BASE_INT = 'https://alta-social-backend.opguwehmc.workers.dev';
            async function refreshLobbyWawancaraBadge() {
                const badge = document.getElementById('lobby-wawancara-badge');
                const sub = document.getElementById('lobby-wawancara-sub');
                if (!badge) return;
                try {
                    const res = await fetch(`${API_BASE_INT}/api/interview/live?t=${Date.now()}`, { cache: 'no-store' });
                    if (!res.ok) return;
                    const d = await res.json().catch(() => null);
                    const m = (d && d.merged) || {};
                    if (m.enabled === false) {
                        badge.textContent = 'TUTUP';
                        badge.className = 'px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-400/50 text-rose-300 text-[9px] font-black shrink-0';
                        if (sub) sub.textContent = '· Istirahat';
                    } else if (m.activeChaosEvent && Number(m.activeChaosEvent.expiresAt) > Date.now()) {
                        badge.textContent = `${m.activeChaosEvent.icon || '⚡'} CHAOS`;
                        badge.className = 'px-1.5 py-0.5 rounded bg-amber-950/90 border border-amber-400/70 text-amber-200 text-[9px] font-black shrink-0';
                        if (sub) sub.textContent = `· ${m.activeChaosEvent.name || 'Event Live'}`;
                    } else {
                        badge.textContent = 'BUKA';
                        badge.className = 'px-1.5 py-0.5 rounded bg-emerald-950/90 border border-emerald-400/50 text-emerald-300 text-[9px] font-black shrink-0';
                        if (sub) sub.textContent = '· AI & PvP';
                    }
                } catch (_) {}
            }
            window.refreshLobbyWawancaraBadge = refreshLobbyWawancaraBadge;
            if (typeof BroadcastChannel === 'function') {
                try {
                    const ch = new BroadcastChannel('alta_config_sync');
                    ch.addEventListener('message', (ev) => {
                        const t = ev && ev.data && ev.data.type;
                        if (t === 'INTERVIEW_CONFIG_UPDATED' || t === 'INTERVIEW_CHAOS_UPDATED') {
                            refreshLobbyWawancaraBadge();
                        }
                    });
                } catch (_) {}
            }
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => setTimeout(refreshLobbyWawancaraBadge, 600));
            } else {
                setTimeout(refreshLobbyWawancaraBadge, 600);
            }
        })();


