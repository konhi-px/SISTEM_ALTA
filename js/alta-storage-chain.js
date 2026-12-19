        /* ==========================================================================
           2. PENYIMPANAN BERLAPIS LINTAS BROWSER (LOCALSTORAGE + BACKUP + RECOVERY + IDB)
           ========================================================================== */
        function idbOpen() {
            return new Promise((resolve, reject) => {
                try {
                    if (typeof indexedDB === 'undefined') {
                        reject(new Error('IndexedDB tidak tersedia'));
                        return;
                    }
                    const req = indexedDB.open(IDB_NAME, 1);
                    req.onupgradeneeded = (ev) => {
                        const db = ev.target.result;
                        if (!db.objectStoreNames.contains(IDB_STORE)) {
                            db.createObjectStore(IDB_STORE, { keyPath: 'id' });
                        }
                    };
                    req.onsuccess = () => { idbReady = true; resolve(req.result); };
                    req.onerror = () => reject(req.error || new Error('Gagal membuka IndexedDB'));
                } catch (err) {
                    reject(err);
                }
            });
        }

        async function idbPutSave(id, raw) {
            try {
                const db = await idbOpen();
                return await new Promise((resolve) => {
                    const tx = db.transaction(IDB_STORE, 'readwrite');
                    tx.objectStore(IDB_STORE).put({ id, raw, updatedAt: Date.now() });
                    tx.oncomplete = () => resolve(true);
                    tx.onerror = () => resolve(false);
                });
            } catch (e) {
                return false;
            }
        }

        async function idbReadAllSaves() {
            try {
                const db = await idbOpen();
                return await new Promise((resolve) => {
                    const tx = db.transaction(IDB_STORE, 'readonly');
                    const store = tx.objectStore(IDB_STORE);
                    const req = store.getAll();
                    req.onsuccess = () => {
                        const rows = Array.isArray(req.result) ? req.result : [];
                        resolve(rows.filter(r => r && r.raw && !String(r.id).startsWith('__alta_')).map(r => ({ key: `idb:${r.id}`, raw: r.raw })));
                    };
                    req.onerror = () => resolve([]);
                });
            } catch (e) {
                return [];
            }
        }

        async function idbGetRecord(id) {
            try {
                const db = await idbOpen();
                return await new Promise((resolve) => {
                    const tx = db.transaction(IDB_STORE, 'readonly');
                    const req = tx.objectStore(IDB_STORE).get(id);
                    req.onsuccess = () => resolve(req.result || null);
                    req.onerror = () => resolve(null);
                });
            } catch (e) {
                return null;
            }
        }

        async function idbPutRecord(record) {
            try {
                const db = await idbOpen();
                return await new Promise((resolve) => {
                    const tx = db.transaction(IDB_STORE, 'readwrite');
                    tx.objectStore(IDB_STORE).put({ ...record, updatedAt: Date.now() });
                    tx.oncomplete = () => resolve(true);
                    tx.onerror = () => resolve(false);
                });
            } catch (e) {
                return false;
            }
        }

        async function idbDeleteRecord(id) {
            try {
                const db = await idbOpen();
                return await new Promise((resolve) => {
                    const tx = db.transaction(IDB_STORE, 'readwrite');
                    tx.objectStore(IDB_STORE).delete(id);
                    tx.oncomplete = () => resolve(true);
                    tx.onerror = () => resolve(false);
                });
            } catch (e) {
                return false;
            }
        }

        /* ==========================================================================
           2B. ALTA-CHAIN 4-PILAR MERKLE VAULT (SHA-256 + HMAC-SHA256 NON-EXTRACTABLE)
           ========================================================================== */
        let preBootLoadedRaw = null;
        let preBootHadCandidate = false;
        (() => {
            const IDB_DEVICE_KEY_ID = '__alta_device_key__';
            const IDB_VERIFIED_SNAPSHOT_ID = '__alta_verified_snapshot__';
            const BACKUP_INTEGRITY_DOMAIN = 'ALTA_BACKUP_CHAIN_V13';

            let cachedDeviceKey = null;
            let keyInitPromise = null;
            let commitQueue = Promise.resolve();
            let bootVerified = false;
            let bootVerifyPromise = null;
            let lastTamperReport = null;

            function canonicalStringify(value) {
                if (value === null) return 'null';
                const t = typeof value;
                if (t === 'boolean' || t === 'string') return JSON.stringify(value);
                if (t === 'number') {
                    if (!Number.isFinite(value)) return 'null';
                    return Object.is(value, -0) ? '0' : JSON.stringify(value);
                }
                if (t === 'undefined' || t === 'function' || t === 'symbol') return 'null';
                if (Array.isArray(value)) {
                    const items = new Array(value.length);
                    for (let i = 0; i < value.length; i++) {
                        const v = value[i];
                        items[i] = (v === undefined || typeof v === 'function' || typeof v === 'symbol')
                            ? 'null'
                            : canonicalStringify(v);
                    }
                    return '[' + items.join(',') + ']';
                }
                const keys = Object.keys(value).sort();
                const parts = [];
                for (let i = 0; i < keys.length; i++) {
                    const k = keys[i];
                    const v = value[k];
                    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
                    parts.push(JSON.stringify(k) + ':' + canonicalStringify(v));
                }
                return '{' + parts.join(',') + '}';
            }

            // Implementasi sinkron FIPS 180-4 SHA-256 (identik bit-per-bit dengan Web Crypto SHA-256)
            // Dipakai untuk verifikasi sinkron Cadangan Progres & deteksi perubahan cepat; commit/verifikasi vault tetap memakai crypto.subtle.
            const SHA256_K = new Uint32Array([
                0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
                0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
                0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
                0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
                0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
                0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
                0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
                0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
            ]);

            function sha256HexSync(str) {
                const msg = new TextEncoder().encode(String(str));
                const bitLen = msg.length * 8;
                const paddedLen = (((msg.length + 8) >> 6) + 1) << 6;
                const buf = new Uint8Array(paddedLen);
                buf.set(msg);
                buf[msg.length] = 0x80;
                const view = new DataView(buf.buffer);
                view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
                view.setUint32(paddedLen - 4, bitLen >>> 0, false);

                let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
                let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
                const w = new Uint32Array(64);
                const rotr = (x, n) => (x >>> n) | (x << (32 - n));

                for (let offset = 0; offset < paddedLen; offset += 64) {
                    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
                    for (let i = 16; i < 64; i++) {
                        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
                        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
                        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
                    }
                    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
                    for (let i = 0; i < 64; i++) {
                        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
                        const ch = (e & f) ^ ((~e) & g);
                        const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) | 0;
                        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
                        const maj = (a & b) ^ (a & c) ^ (b & c);
                        const temp2 = (S0 + maj) | 0;
                        h = g; g = f; f = e; e = (d + temp1) | 0;
                        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
                    }
                    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
                    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
                }
                const out = [h0, h1, h2, h3, h4, h5, h6, h7];
                return out.map(n => (n >>> 0).toString(16).padStart(8, '0')).join('');
            }

            function bytesToHex(uint8) {
                let s = '';
                for (let i = 0; i < uint8.length; i++) {
                    s += uint8[i].toString(16).padStart(2, '0');
                }
                return s;
            }

            function hexToBytes(hex) {
                const clean = String(hex || '').trim().toLowerCase();
                if (!/^[a-f0-9]+$/.test(clean) || clean.length % 2 !== 0) return new Uint8Array(0);
                const arr = new Uint8Array(clean.length / 2);
                for (let i = 0; i < arr.length; i++) {
                    arr[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
                }
                return arr;
            }

            function getSubtleCrypto() {
                if (typeof crypto !== 'undefined' && crypto && crypto.subtle) return crypto.subtle;
                return null;
            }

            async function sha256HexAsync(str) {
                const subtle = getSubtleCrypto();
                if (!subtle || typeof subtle.digest !== 'function') {
                    return sha256HexSync(str);
                }
                const bytes = new TextEncoder().encode(String(str));
                const digest = await subtle.digest('SHA-256', bytes);
                return bytesToHex(new Uint8Array(digest));
            }

            async function getOrCreateDeviceKey() {
                if (cachedDeviceKey) return cachedDeviceKey;
                if (keyInitPromise) return keyInitPromise;
                keyInitPromise = (async () => {
                    const subtle = getSubtleCrypto();
                    if (!subtle || typeof subtle.generateKey !== 'function') {
                        throw new Error('Web Crypto API (HMAC-SHA256) tidak tersedia di lingkungan ini.');
                    }
                    const existing = await idbGetRecord(IDB_DEVICE_KEY_ID);
                    if (existing && existing.cryptoKey && existing.cryptoKey.extractable === false) {
                        try {
                            await subtle.sign('HMAC', existing.cryptoKey, new Uint8Array([1]));
                            cachedDeviceKey = existing.cryptoKey;
                            return cachedDeviceKey;
                        } catch (e) {}
                    }
                    const generated = await subtle.generateKey(
                        { name: 'HMAC', hash: 'SHA-256' },
                        false,
                        ['sign', 'verify']
                    );
                    cachedDeviceKey = generated;
                    await idbPutRecord({ id: IDB_DEVICE_KEY_ID, cryptoKey: generated });
                    return cachedDeviceKey;
                })();
                try {
                    return await keyInitPromise;
                } finally {
                    keyInitPromise = null;
                }
            }

            async function signBlockHash(blockHashHex) {
                const key = await getOrCreateDeviceKey();
                const subtle = getSubtleCrypto();
                const sig = await subtle.sign('HMAC', key, new TextEncoder().encode(String(blockHashHex)));
                return bytesToHex(new Uint8Array(sig));
            }

            async function verifyBlockSignature(blockHashHex, sigHex) {
                const sigBytes = hexToBytes(sigHex);
                if (sigBytes.length === 0) return false;
                try {
                    const key = await getOrCreateDeviceKey();
                    const subtle = getSubtleCrypto();
                    return await subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(String(blockHashHex)));
                } catch (e) {
                    return false;
                }
            }

            function extractFourPillars(state) {
                const s = (state && typeof state === 'object') ? state : {};
                const p = (s.player && typeof s.player === 'object') ? s.player : {};
                const sr = (s.showroom && typeof s.showroom === 'object') ? s.showroom : {};
                const ev = (s.event && typeof s.event === 'object') ? s.event : {};
                const mats = (p.materials && typeof p.materials === 'object') ? p.materials : {};
                const eq = (p.equip && typeof p.equip === 'object') ? p.equip : {};
                const pots = (p.potions && typeof p.potions === 'object') ? p.potions : {};

                const userPillar = {
                    level: Math.max(1, parseInt(p.level, 10) || 1),
                    exp: Math.max(0, parseInt(p.exp, 10) || 0),
                    job: String(p.job || 'Warrior'),
                    maxFloor: Math.max(1, parseInt(p.highestFloor, 10) || 1),
                    unlockedFloor: Math.max(1, parseInt(p.unlockedFloor, 10) || 1),
                    clearedFloors: Array.isArray(p.clearedFloors) ? p.clearedFloors.slice().map(n => parseInt(n, 10) || 0).sort((a, b) => a - b) : [],
                    stats: {
                        sp: Math.max(0, parseInt(p.sp, 10) || 0),
                        alloc: {
                            atk: Math.max(0, parseInt(p.alloc && p.alloc.atk, 10) || 0),
                            def: Math.max(0, parseInt(p.alloc && p.alloc.def, 10) || 0),
                            agi: Math.max(0, parseInt(p.alloc && p.alloc.agi, 10) || 0),
                            int: Math.max(0, parseInt(p.alloc && p.alloc.int, 10) || 0),
                            vit: Math.max(0, parseInt(p.alloc && p.alloc.vit, 10) || 0),
                            luk: Math.max(0, parseInt(p.alloc && p.alloc.luk, 10) || 0)
                        }
                    },
                    showroomRating: Number.isFinite(Number(sr.rating)) ? Math.round(Number(sr.rating) * 100) / 100 : 3.0,
                    showroomRep: Math.max(0, parseInt(sr.reputasiXp, 10) || 0),
                    redeemedLocks: Array.isArray(s.redeemedHashes) ? s.redeemedHashes.slice().map(x => String(x)) : []
                };
                const mergedHelpLocks = (Array.isArray(s.helpRedeemedLocks) ? s.helpRedeemedLocks : [])
                    .concat(Array.isArray(sr.helpRedeemedLocks) ? sr.helpRedeemedLocks : []);
                const helpRedeemedLocks = Array.from(new Set(mergedHelpLocks.map(x => String(x).trim().toLowerCase()).filter(Boolean))).sort();
                if (helpRedeemedLocks.length > 0) {
                    userPillar.helpRedeemedLocks = helpRedeemedLocks;
                }
                if (isValidAltaAccountId(s.accountId)) {
                    userPillar.accountId = normalizeAltaAccountId(s.accountId);
                }

                const rawDisc = Number(p.shopDiscount1x);
                const validDisc = [20, 50, 100].includes(rawDisc) ? rawDisc : 0;
                const goldPillar = {
                    goldAlta: Math.max(0, parseInt(p.gold, 10) || 0),
                    shopDiscount1x: validDisc,
                    poinWarisan: Math.max(0, parseInt(p.legacyMarks, 10) || 0)
                };

                const uangPillar = {
                    kasRp: Math.max(0, Math.round(Number(sr.kasRp) || 0)),
                    hariBisnis: Math.max(1, parseInt(sr.hariBisnis, 10) || 1),
                    dailyExchangeCount: (sr.dailyExchangeCount && typeof sr.dailyExchangeCount === 'object') ? sr.dailyExchangeCount : {},
                    riwayatTransaksi: Array.isArray(sr.riwayatTransaksi) ? sr.riwayatTransaksi.slice(0, 80) : []
                };

                const itemPillar = {
                    inventory: {
                        items: Array.isArray(p.items) ? p.items.slice().map(x => String(x)) : [],
                        potions: {
                            hp: Math.max(0, parseInt(pots.hp, 10) || 0),
                            mp: Math.max(0, parseInt(pots.mp, 10) || 0),
                            o2: Math.max(0, parseInt(pots.o2, 10) || 0),
                            elixir: Math.max(0, parseInt(pots.elixir, 10) || 0)
                        },
                        consumables: (p.consumables && typeof p.consumables === 'object') ? p.consumables : {},
                        materials: {
                            elemShards: Math.max(0, parseInt(mats.elemShards, 10) || 0),
                            appraisalLock: Math.max(0, parseInt(mats.appraisalLock, 10) || 0)
                        },
                        sealed: Math.max(0, parseInt(p.sealed, 10) || 0),
                        fused: (p.fused && typeof p.fused === 'object') ? p.fused : {},
                        aetherMutations: (p.aetherMutations && typeof p.aetherMutations === 'object') ? p.aetherMutations : {},
                        skills: Array.isArray(p.skills) ? p.skills.map(sk => ({
                            id: sk && sk.id !== undefined ? sk.id : null,
                            catalogId: sk && sk.catalogId ? String(sk.catalogId) : null,
                            name: String((sk && sk.name) || ''),
                            tier: String((sk && sk.tier) || ''),
                            type: String((sk && sk.type) || '')
                        })) : [],
                        legacyOwned: Array.isArray(p.legacyOwned) ? p.legacyOwned.slice().map(x => String(x)) : []
                    },
                    equippedItems: {
                        equip: {
                            weapon: eq.weapon ? String(eq.weapon) : null,
                            artifact: eq.artifact ? String(eq.artifact) : null
                        },
                        skillComboSlots: Array.isArray(p.skillComboSlots) ? p.skillComboSlots.map(x => String(x)) : []
                    },
                    showroomGarasi: Array.isArray(sr.garasi) ? sr.garasi : []
                };

                if (Array.isArray(p.customInventory) && p.customInventory.length > 0) {
                    itemPillar.inventory.customInventory = p.customInventory.map(it => ({
                        id: String((it && it.id) || ''),
                        name: String((it && it.name) || ''),
                        qty: Math.max(0, parseInt(it && it.qty, 10) || 0)
                    }));
                }

                return { userPillar, goldPillar, uangPillar, itemPillar };
            }

            async function computePillarHashesAsync(state) {
                const { userPillar, goldPillar, uangPillar, itemPillar } = extractFourPillars(state);
                const [userHash, goldHash, uangHash, itemHash] = await Promise.all([
                    sha256HexAsync(canonicalStringify(userPillar)),
                    sha256HexAsync(canonicalStringify(goldPillar)),
                    sha256HexAsync(canonicalStringify(uangPillar)),
                    sha256HexAsync(canonicalStringify(itemPillar))
                ]);
                const merkleRoot = await sha256HexAsync(`${userHash}|${goldHash}|${uangHash}|${itemHash}`);
                return { userHash, goldHash, uangHash, itemHash, merkleRoot };
            }

            function computePillarHashesSync(state) {
                const { userPillar, goldPillar, uangPillar, itemPillar } = extractFourPillars(state);
                const userHash = sha256HexSync(canonicalStringify(userPillar));
                const goldHash = sha256HexSync(canonicalStringify(goldPillar));
                const uangHash = sha256HexSync(canonicalStringify(uangPillar));
                const itemHash = sha256HexSync(canonicalStringify(itemPillar));
                const merkleRoot = sha256HexSync(`${userHash}|${goldHash}|${uangHash}|${itemHash}`);
                return { userHash, goldHash, uangHash, itemHash, merkleRoot };
            }

            function hasUnsavedPillarChanges(state) {
                if (!state || typeof state !== 'object') return false;
                const seal = state.altaChainSeal;
                if (!seal || typeof seal !== 'object' || !seal.merkleRoot) return true;
                const actual = computePillarHashesSync(state);
                return actual.merkleRoot !== seal.merkleRoot;
            }

            async function verifyStateIntegrity(state, opts = {}) {
                const actual = await computePillarHashesAsync(state);
                const seal = state && state.altaChainSeal;
                if (!seal || typeof seal !== 'object' || !seal.merkleRoot || !seal.blockHash || !seal.hmacSignature) {
                    return { ok: false, status: 'unsealed', mismatchedPillars: [], actual, seal: null };
                }

                // Kompatibilitas mundur 1x untuk save lama sebelum migrasi Kupon Emas -> shopDiscount1x
                if (actual.goldHash !== seal.goldHash && actual.userHash === seal.userHash && actual.uangHash === seal.uangHash && actual.itemHash === seal.itemHash) {
                    const pOld = (state && state.player && typeof state.player === 'object') ? state.player : {};
                    const evOld = (state && state.event && typeof state.event === 'object') ? state.event : {};
                    const matsOld = (pOld.materials && typeof pOld.materials === 'object') ? pOld.materials : {};
                    const legacyGoldPillar = {
                        goldAlta: Math.max(0, parseInt(pOld.gold, 10) || 0),
                        kuponEmas: {
                            claimed: Boolean(evOld.goldenCouponClaimed),
                            active: Boolean(evOld.goldenCouponActive),
                            used: Boolean(evOld.goldenCouponUsed),
                            scraps: Math.max(0, parseInt(matsOld.couponScraps, 10) || 0),
                            crafted: Math.max(0, parseInt(matsOld.craftedCoupons, 10) || 0)
                        },
                        poinWarisan: Math.max(0, parseInt(pOld.legacyMarks, 10) || 0)
                    };
                    const legacyGoldHash = await sha256HexAsync(canonicalStringify(legacyGoldPillar));
                    if (legacyGoldHash === seal.goldHash) {
                        const legacyMerkle = await sha256HexAsync(`${actual.userHash}|${legacyGoldHash}|${actual.uangHash}|${actual.itemHash}`);
                        if (legacyMerkle === seal.merkleRoot) {
                            actual.goldHash = legacyGoldHash;
                            actual.merkleRoot = legacyMerkle;
                        }
                    }
                }

                const mismatched = [];
                if (actual.userHash !== seal.userHash) mismatched.push('Data User');
                if (actual.goldHash !== seal.goldHash) mismatched.push('Gold');
                if (actual.uangHash !== seal.uangHash) mismatched.push('Uang');
                if (actual.itemHash !== seal.itemHash) mismatched.push('Item');

                const merkleOk = (actual.merkleRoot === seal.merkleRoot);
                const expectedBlockHash = await sha256HexAsync(
                    `${String(seal.prevBlockHash || '')}|${String(seal.merkleRoot || '')}|${Number(seal.txCount) || 1}|${Number(seal.timestamp) || 0}`
                );
                const blockOk = (expectedBlockHash === seal.blockHash);
                const sigOk = await verifyBlockSignature(seal.blockHash, seal.hmacSignature);

                if (opts.referenceHashes && typeof opts.referenceHashes === 'object') {
                    const ref = opts.referenceHashes;
                    if (ref.userHash && actual.userHash !== ref.userHash && !mismatched.includes('Data User')) mismatched.push('Data User');
                    if (ref.goldHash && actual.goldHash !== ref.goldHash && !mismatched.includes('Gold')) mismatched.push('Gold');
                    if (ref.uangHash && actual.uangHash !== ref.uangHash && !mismatched.includes('Uang')) mismatched.push('Uang');
                    if (ref.itemHash && actual.itemHash !== ref.itemHash && !mismatched.includes('Item')) mismatched.push('Item');
                }

                if (!merkleOk || !blockOk || !sigOk) {
                    if (!sigOk || !blockOk) mismatched.push('Signature / Block Hash');
                    else if (mismatched.length === 0) mismatched.push('Merkle Root');
                }

                const ok = mismatched.length === 0 && merkleOk && blockOk && sigOk;
                return {
                    ok,
                    status: ok ? 'valid' : 'tampered',
                    mismatchedPillars: mismatched,
                    actual,
                    seal
                };
            }

            function enqueueCommit(taskFn) {
                const run = commitQueue.then(taskFn, taskFn);
                commitQueue = run.catch(() => {});
                return run;
            }

            async function sealCommit(pillarTag = 'state', reason = 'Pembaruan Memori Sistem v13', opts = {}) {
                return enqueueCommit(async () => {
                    if (!worldState || migrationAborted || higherSchemaBlocked) {
                        return { ok: false, reason: 'State diblokir atau tidak tersedia.' };
                    }
                    if (!bootVerified && !opts.isBootSeal) {
                        if (bootVerifyPromise) {
                            try { await bootVerifyPromise; } catch (e) {}
                        }
                    }
                    await getOrCreateDeviceKey();
                    worldState.schemaVersion = SAVE_SCHEMA;
                    compactWorldStateForStorage(worldState);

                    // Ambil snapshot imutabel sinkron sebelum operasi WebCrypto async
                    // agar mutasi gameplay saat await (EXP/SP/Job/Lantai/dll.) tidak merusak hash blok.
                    const snapshot = JSON.parse(JSON.stringify(worldState));
                    snapshot.schemaVersion = SAVE_SCHEMA;
                    compactWorldStateForStorage(snapshot);

                    const { userHash, goldHash, uangHash, itemHash, merkleRoot } = await computePillarHashesAsync(snapshot);
                    const prevSeal = (snapshot.altaChainSeal && typeof snapshot.altaChainSeal === 'object')
                        ? snapshot.altaChainSeal
                        : null;
                    const isGenesis = Boolean(opts.forceGenesis) || !prevSeal || !prevSeal.blockHash;
                    const txCount = isGenesis ? 1 : (Math.max(1, parseInt(prevSeal.txCount, 10) || 1) + 1);
                    const prevBlockHash = isGenesis ? 'GENESIS_ALTA_V13' : String(prevSeal.blockHash);
                    const timestamp = Date.now();
                    const blockHash = await sha256HexAsync(`${prevBlockHash}|${merkleRoot}|${txCount}|${timestamp}`);
                    const hmacSignature = await signBlockHash(blockHash);

                    const newSeal = {
                        version: 1,
                        txCount,
                        prevBlockHash,
                        userHash,
                        goldHash,
                        uangHash,
                        itemHash,
                        merkleRoot,
                        blockHash,
                        hmacSignature,
                        timestamp,
                        lastPillar: String(pillarTag || 'state'),
                        lastReason: String(reason || '')
                    };

                    snapshot.altaChainSeal = newSeal;
                    const serialized = JSON.stringify(snapshot);

                    // Tulis localStorage TERLEBIH DAHULU secara sinkron sebelum IndexedDB
                    // agar __alta_verified_snapshot__ di IDB tidak pernah mendahului localStorage saat refresh manual.
                    const wroteLocal = writePersistentRaw(serialized, {
                        ...opts,
                        forceOverwrite: true,
                        fromVaultCommit: true
                    });
                    if (!wroteLocal) {
                        return { ok: false, reason: 'Gagal menulis state tersegel ke penyimpanan lokal.' };
                    }

                    worldState.altaChainSeal = JSON.parse(JSON.stringify(newSeal));

                    await idbPutRecord({
                        id: IDB_VERIFIED_SNAPSHOT_ID,
                        raw: serialized,
                        userHash,
                        goldHash,
                        uangHash,
                        itemHash,
                        merkleRoot,
                        blockHash,
                        txCount
                    });

                    if (typeof document !== 'undefined') {
                        setText('sys-storage-status', idbReady ? 'Memori v13 + IndexedDB • ALTA-Chain' : 'Memori v13 + ALTA-Chain');
                    }

                    if (!opts.skipCloudSync && !opts.isBootSeal && typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.notifyLocalStateSealed === 'function') {
                        ALTA_CLOUD_KEY.notifyLocalStateSealed(pillarTag, reason);
                    }

                    const followUpDepth = Number(opts._followUpDepth) || 0;
                    if (!opts.skipFollowUpSeal && followUpDepth < 3 && bootVerified && hasUnsavedPillarChanges(worldState)) {
                        Promise.resolve().then(() => {
                            if (worldState && !migrationAborted && !higherSchemaBlocked && bootVerified && hasUnsavedPillarChanges(worldState)) {
                                sealCommit('gameplay_sync', 'Sinkronisasi Progres Pasca-Commit ALTA-Chain', {
                                    ...opts,
                                    forceGenesis: false,
                                    _followUpDepth: followUpDepth + 1
                                });
                            }
                        });
                    }

                    return { ok: true, seal: newSeal, serialized };
                });
            }

            function showTamperSecurityNotice(pillars, recoveryText) {
                const pillarStr = (Array.isArray(pillars) && pillars.length > 0) ? pillars.join(', ') : 'Data Penyimpanan';
                lastTamperReport = {
                    detectedAt: Date.now(),
                    pillars: pillars.slice(),
                    recoveryText
                };
                try {
                    addLog(`[KEAMANAN ALTA-CHAIN] Manipulasi ilegal terdeteksi pada pilar: ${pillarStr}. ${recoveryText}`, 'system');
                    showToast(`🛡️ KEAMANAN ALTA-CHAIN: Manipulasi pilar [${pillarStr}] ditolak & di-rollback!`, true);
                    if (typeof document !== 'undefined') {
                        const msgEl = document.getElementById('alta-sec-msg');
                        const pilEl = document.getElementById('alta-sec-pillars');
                        const recEl = document.getElementById('alta-sec-recovery');
                        const modalEl = document.getElementById('modal-alta-security');
                        if (msgEl) msgEl.textContent = `Sistem ALTA-Chain mendeteksi perubahan tidak sah di penyimpanan lokal pada pilar ${pillarStr}. Perubahan ilegal dibatalkan.`;
                        if (pilEl) pilEl.textContent = pillarStr;
                        if (recEl) recEl.textContent = recoveryText;
                        if (modalEl) modalEl.classList.remove('hidden');
                    }
                } catch (e) {}
            }

            async function findVerifiedRecoveryState(verifiedRec) {
                const rawCandidates = [];
                if (verifiedRec && typeof verifiedRec.raw === 'string') rawCandidates.push(verifiedRec.raw);
                try {
                    if (typeof window !== 'undefined' && window.localStorage) {
                        const bak = window.localStorage.getItem(STORAGE_BACKUP_KEY);
                        if (bak) rawCandidates.push(bak);
                        const rec = window.localStorage.getItem(STORAGE_RECOVERY_KEY);
                        if (rec) rawCandidates.push(rec);
                    }
                } catch (e) {}
                try {
                    const idbSaves = await idbReadAllSaves();
                    idbSaves.forEach(s => { if (s && s.raw) rawCandidates.push(s.raw); });
                } catch (e) {}

                for (const raw of rawCandidates) {
                    try {
                        const parsed = JSON.parse(raw);
                        if (!parsed || typeof parsed !== 'object' || !parsed.player) continue;
                        const directCheck = await verifyStateIntegrity(parsed);
                        if (directCheck.ok) {
                            return { state: sanitizeState(parsed), raw };
                        }
                        const sanitized = sanitizeState(parsed);
                        const check = await verifyStateIntegrity(sanitized);
                        if (check.ok) return { state: sanitized, raw };
                    } catch (e) {}
                }
                return null;
            }

            async function verifyBootState(preLifecycleRaw, bootContext = {}) {
                if (bootVerifyPromise) return bootVerifyPromise;
                bootVerifyPromise = (async () => {
                    if (higherSchemaBlocked || migrationAborted) {
                        bootVerified = true;
                        return { ok: true, status: 'blocked_schema' };
                    }
                    await getOrCreateDeviceKey();
                    const verifiedRec = await idbGetRecord(IDB_VERIFIED_SNAPSHOT_ID);

                    let rawCandidate = null;
                    let preState = null;
                    try {
                        if (preLifecycleRaw) {
                            rawCandidate = JSON.parse(preLifecycleRaw);
                            preState = sanitizeState(rawCandidate);
                        }
                    } catch (e) {}

                    if (!bootContext.hadCandidate || !rawCandidate) {
                        if (verifiedRec && verifiedRec.raw) {
                            const idbRecovery = await findVerifiedRecoveryState(verifiedRec);
                            if (idbRecovery && idbRecovery.state) {
                                worldState = idbRecovery.state;
                                const now = Date.now();
                                try {
                                    checkAndApplySeasonRollover(now);
                                    processEventLifecycle(now);
                                    processBatuanLifecycle(now);
                                    processBantuanLifecycle(now);
                                    processScrollBuffLifecycle(now);
                                    processRealtimeRegen(worldState.player, now);
                                    selectedFloor = worldState.player.unlockedFloor || 1;
                                } catch (e) {}
                                bootVerified = true;
                                if (hasUnsavedPillarChanges(worldState)) {
                                    await sealCommit('idb_recovery', 'Pemulihan Otomatis Snapshot IndexedDB', { isBootSeal: true, forceBackup: true });
                                } else {
                                    writePersistentRaw(JSON.stringify(worldState), { forceOverwrite: true, forceBackup: true, fromVaultCommit: true });
                                }
                                return { ok: true, status: 'recovered_idb' };
                            }
                        }
                        bootVerified = true;
                        await sealCommit('genesis', 'Inisialisasi Awal ALTA-Chain v13', { isBootSeal: true, forceGenesis: true });
                        return { ok: true, status: 'fresh_genesis' };
                    }

                    const referenceHashes = (verifiedRec && verifiedRec.merkleRoot)
                        ? {
                            userHash: verifiedRec.userHash,
                            goldHash: verifiedRec.goldHash,
                            uangHash: verifiedRec.uangHash,
                            itemHash: verifiedRec.itemHash
                        }
                        : null;

                    const rawTxCount = (rawCandidate && rawCandidate.altaChainSeal && Number(rawCandidate.altaChainSeal.txCount)) || 0;
                    const refTxCount = (verifiedRec && Number(verifiedRec.txCount)) || 0;
                    const directNoRefCheck = await verifyStateIntegrity(rawCandidate);
                    const canSkipStaleRef = Boolean(directNoRefCheck.ok && (!verifiedRec || rawTxCount >= refTxCount));

                    let check = canSkipStaleRef
                        ? directNoRefCheck
                        : await verifyStateIntegrity(rawCandidate, { referenceHashes });

                    let verifiedObjForIdb = rawCandidate;
                    if (check.status !== 'valid' && check.status !== 'unsealed' && preState) {
                        const sanNoRef = await verifyStateIntegrity(preState);
                        const sanTxCount = (preState.altaChainSeal && Number(preState.altaChainSeal.txCount)) || 0;
                        const sanCheck = (sanNoRef.ok && (!verifiedRec || sanTxCount >= refTxCount))
                            ? sanNoRef
                            : await verifyStateIntegrity(preState, { referenceHashes });
                        if (sanCheck.status === 'valid') {
                            check = sanCheck;
                            verifiedObjForIdb = preState;
                        }
                    }

                    if (check.status === 'valid') {
                        bootVerified = true;
                        if (!verifiedRec || verifiedRec.blockHash !== check.seal.blockHash) {
                            await idbPutRecord({
                                id: IDB_VERIFIED_SNAPSHOT_ID,
                                raw: JSON.stringify(verifiedObjForIdb),
                                userHash: check.actual.userHash,
                                goldHash: check.actual.goldHash,
                                uangHash: check.actual.uangHash,
                                itemHash: check.actual.itemHash,
                                merkleRoot: check.actual.merkleRoot,
                                blockHash: check.seal.blockHash,
                                txCount: check.seal.txCount
                            });
                        }
                        if (hasUnsavedPillarChanges(worldState)) {
                            await sealCommit('lifecycle', 'Pembaruan Siklus Boot', { isBootSeal: true });
                        }
                        if (typeof document !== 'undefined') {
                            setText('sys-storage-status', idbReady ? 'Memori v13 + IndexedDB • ALTA-Chain' : 'Memori v13 + ALTA-Chain');
                        }
                        return { ok: true, status: 'valid' };
                    }

                    const strippedSealAttack = (
                        check.status === 'unsealed'
                        && verifiedRec
                        && verifiedRec.merkleRoot
                        && !isUntouchedDefaultStarter(preState)
                        && check.actual.merkleRoot !== verifiedRec.merkleRoot
                    );

                    if (check.status === 'unsealed' && !strippedSealAttack) {
                        // Migrasi legal 1x untuk save Memori v13 lama sebelum ALTA-Chain (tanpa reset progres!)
                        bootVerified = true;
                        await sealCommit('genesis', 'Migrasi Segel ALTA-Chain v13 (Save Lama)', {
                            isBootSeal: true,
                            forceGenesis: true,
                            forceBackup: true
                        });
                        addLog('[ALTA-CHAIN] Memori Sistem v13 berhasil disegel pertama kali ke Merkle Vault 4-Pilar tanpa reset data.', 'system');
                        return { ok: true, status: 'migrated_genesis' };
                    }

                    // Tamper terdeteksi (atau segel dihapus secara ilegal)!
                    const compromisedPillars = check.mismatchedPillars.slice();
                    if (strippedSealAttack) {
                        if (referenceHashes) {
                            if (check.actual.userHash !== referenceHashes.userHash) compromisedPillars.push('Data User');
                            if (check.actual.goldHash !== referenceHashes.goldHash) compromisedPillars.push('Gold');
                            if (check.actual.uangHash !== referenceHashes.uangHash) compromisedPillars.push('Uang');
                            if (check.actual.itemHash !== referenceHashes.itemHash) compromisedPillars.push('Item');
                        }
                        compromisedPillars.push('Segel ALTA-Chain Dihapus');
                    }

                    const recovery = await findVerifiedRecoveryState(verifiedRec);
                    if (recovery && recovery.state) {
                        worldState = recovery.state;
                        const now = Date.now();
                        try {
                            checkAndApplySeasonRollover(now);
                            processEventLifecycle(now);
                            processBatuanLifecycle(now);
                            processBantuanLifecycle(now);
                            processScrollBuffLifecycle(now);
                            processRealtimeRegen(worldState.player, now);
                            selectedFloor = worldState.player.unlockedFloor || 1;
                        } catch (e) {}

                        bootVerified = true;
                        if (hasUnsavedPillarChanges(worldState)) {
                            await sealCommit('rollback_lifecycle', 'Pemulihan Rollback Terverifikasi', { isBootSeal: true, forceBackup: true });
                        } else {
                            const restoredRaw = JSON.stringify(worldState);
                            writePersistentRaw(restoredRaw, { forceOverwrite: true, forceBackup: true, fromVaultCommit: true });
                        }
                        showTamperSecurityNotice(
                            compromisedPillars,
                            `Rollback berhasil ke blok terverifikasi #${worldState.altaChainSeal ? worldState.altaChainSeal.txCount : 1} (Merkle ${(worldState.altaChainSeal && worldState.altaChainSeal.merkleRoot || '').slice(0, 12)}...).`
                        );
                    } else {
                        // Tidak ada snapshot terverifikasi yang tersisa — amankan ulang dengan state awal tersegel
                        worldState = createDefaultState();
                        bootVerified = true;
                        await sealCommit('security_reset', 'Reset Keamanan (Tidak Ada Snapshot Terverifikasi)', {
                            isBootSeal: true,
                            forceGenesis: true,
                            forceBackup: true
                        });
                        showTamperSecurityNotice(
                            compromisedPillars,
                            'Tidak ditemukan snapshot cadangan terverifikasi yang utuh. State diamankan ulang.'
                        );
                    }

                    try {
                        if (typeof renderStatic === 'function') renderStatic();
                        if (typeof appMode !== 'undefined' && appMode === 'quiz' && typeof renderQuizView === 'function') {
                            renderQuizView();
                        } else if (typeof activeTab !== 'undefined') {
                            if (activeTab === 'dungeon' && typeof renderDungeonView === 'function') renderDungeonView();
                            if (activeTab === 'toko' && typeof renderTokoView === 'function') renderTokoView();
                            if (activeTab === 'chars' && typeof renderCharsView === 'function') renderCharsView();
                        }
                    } catch (e) {}

                    return { ok: false, tampered: true, compromisedPillars, rolledBack: Boolean(recovery) };
                })();
                return bootVerifyPromise;
            }

            function computeBackupSealDigest(merkleRoot, backupObj) {
                const meta = {
                    schemaVersion: Number(backupObj && backupObj.schemaVersion) || SAVE_SCHEMA,
                    memoryVersion: Number(backupObj && backupObj.memoryVersion) || MEMORY_SYSTEM_VERSION,
                    seasonNumber: Number(backupObj && backupObj.seasonNumber) || 1,
                    seasonKey: String((backupObj && backupObj.seasonKey) || '')
                };
                return sha256HexSync(`${BACKUP_INTEGRITY_DOMAIN}|${String(merkleRoot || '')}|${canonicalStringify(meta)}`);
            }

            function verifyBackupPayloadIntegrity(parsedObj, opts = {}) {
                if (!parsedObj || typeof parsedObj !== 'object') {
                    throw new Error('isi');
                }
                const bi = parsedObj.backupIntegrity;
                const seal = parsedObj.altaChainSeal;
                if (opts.requireIntegrity && (!bi || typeof bi !== 'object' || !bi.merkleRoot || !bi.sealDigest)) {
                    throw new Error('Kode cadangan tidak memiliki segel Merkle Root yang valid.');
                }
                if (bi && typeof bi === 'object') {
                    const actual = computePillarHashesSync(parsedObj);
                    const bad = [];
                    if (actual.userHash !== bi.userHash) bad.push('Data User');
                    if (actual.goldHash !== bi.goldHash) bad.push('Gold');
                    if (actual.uangHash !== bi.uangHash) bad.push('Uang');
                    if (actual.itemHash !== bi.itemHash) bad.push('Item');
                    if (actual.merkleRoot !== bi.merkleRoot) {
                        if (bad.length === 0) bad.push('Merkle Root');
                    }
                    const expectedDigest = computeBackupSealDigest(bi.merkleRoot, parsedObj);
                    if (expectedDigest !== bi.sealDigest) {
                        bad.push('Digest Integritas');
                    }
                    if (bad.length > 0) {
                        throw new Error(`Merkle/integritas tidak cocok pada pilar: ${bad.join(', ')}`);
                    }
                } else if (seal && typeof seal === 'object' && seal.merkleRoot) {
                    const actual = computePillarHashesSync(parsedObj);
                    const bad = [];
                    if (seal.userHash && actual.userHash !== seal.userHash) bad.push('Data User');
                    if (seal.goldHash && actual.goldHash !== seal.goldHash) bad.push('Gold');
                    if (seal.uangHash && actual.uangHash !== seal.uangHash) bad.push('Uang');
                    if (seal.itemHash && actual.itemHash !== seal.itemHash) bad.push('Item');
                    if (actual.merkleRoot !== seal.merkleRoot || bad.length > 0) {
                        throw new Error(`Merkle Root ALTA-Chain tidak cocok (${bad.join(', ') || 'Data Termodifikasi'})`);
                    }
                }
                return true;
            }

            const vaultApi = Object.freeze({
                canonicalStringify,
                computePillarHashesSync,
                computePillarHashesAsync,
                hasUnsavedPillarChanges,
                verifyStateIntegrity,
                sealCommit,
                verifyBootState,
                computeBackupSealDigest,
                verifyBackupPayloadIntegrity,
                whenIdle: () => commitQueue,
                isBootVerified: () => bootVerified,
                getLastTamperReport: () => lastTamperReport ? { ...lastTamperReport, pillars: lastTamperReport.pillars.slice() } : null,
                getStatus: () => ({
                    bootVerified,
                    hasDeviceKey: Boolean(cachedDeviceKey)
                })
            });

            const globalScope = typeof window !== 'undefined' ? window : globalThis;
            try {
                Object.defineProperty(globalScope, 'ALTA_VAULT', {
                    value: vaultApi,
                    writable: false,
                    enumerable: true,
                    configurable: false
                });
            } catch (e) {
                globalScope.ALTA_VAULT = vaultApi;
            }
        })();

        function scoreSaveProgress(state) {
            if (!state || typeof state !== 'object' || !state.player) return -1;
            const p = state.player;
            let score = 0;
            if (state.locked) score += 50000;
            score += (Number(p.level) || 1) * 1000;
            score += Math.min(999, Number(p.exp) || 0);
            score += (Array.isArray(p.clearedFloors) ? p.clearedFloors.length : 0) * 500;
            score += Math.max(0, (Number(p.unlockedFloor) || 1) - 1) * 400;
            if (p.floorWaves && typeof p.floorWaves === 'object') {
                Object.values(p.floorWaves).forEach(w => { score += Math.max(0, (Number(w) || 1) - 1) * 10; });
            }
            score += Math.min(5000, Number(p.gold) || 0);
            score += (Array.isArray(p.items) ? p.items.length : 0) * 120;
            score += (Array.isArray(p.skills) ? Math.max(0, p.skills.length - 2) : 0) * 100;
            score += (Array.isArray(p.titles) ? p.titles.length : 0) * 80;
            if (p.alloc && typeof p.alloc === 'object') {
                STAT_KEYS.forEach(k => { score += (Number(p.alloc[k]) || 0) * 25; });
            }
            score += (Number(p.legacyMarks) || 0) * 200;
            score += Object.keys(p.aetherMutations || {}).length * 160;
            if (p.consumables && typeof p.consumables === 'object') {
                Object.values(p.consumables).forEach(q => { score += Math.max(0, Number(q) || 0) * 35; });
            }
            if (state.scrollBuff && Array.isArray(state.scrollBuff.activeBuffs) && state.scrollBuff.activeBuffs.length > 0) {
                score += state.scrollBuff.activeBuffs.length * 35;
            }
            if (p.name && p.name !== 'Atl') score += 150;
            if (p.title && p.title !== 'Pendatang Baru') score += 50;
            if (state.event && (state.event.goldClaimed || state.event.bantuanClaimed)) {
                score += 30;
            }
            if (state.dailyLogin && state.dailyLogin.lastClaimDate) score += 15;
            if (state.bantuan && Array.isArray(state.bantuan.usedTodayIds)) score += state.bantuan.usedTodayIds.length * 10;
            if (!isUntouchedDefaultStarter(state)) {
                score += Math.max(0, (parseInt(state.seasonNumber, 10) || 1) - 1) * 500000;
                if (state.seasonKey && state.seasonRecapDismissedKey === state.seasonKey) score += 2;
            }
            if ((Number(state.quizCurrentLevel) || 1) > 1) {
                score += ((Number(state.quizCurrentLevel) || 1) - 1) * 150;
            }
            return score;
        }

        function isUntouchedDefaultStarter(state) {
            if (!state || typeof state !== 'object' || !state.player) return true;
            const p = state.player;
            const allocSum = STAT_KEYS.reduce((s, k) => s + (Number(p.alloc && p.alloc[k]) || 0), 0);
            const ev = state.event || {};
            const hasConsumables = p.consumables && typeof p.consumables === 'object' && Object.values(p.consumables).some(q => Number(q) > 0);
            const hasCustomInv = Array.isArray(p.customInventory) && p.customInventory.length > 0;
            const hasScrollBuff = state.scrollBuff && Array.isArray(state.scrollBuff.activeBuffs) && state.scrollBuff.activeBuffs.length > 0;
            return !state.locked
                && (Number(p.level) || 1) === 1
                && (Number(p.exp) || 0) === 0
                && (Number(p.gold) || 0) === 0
                && (Number(p.legacyMarks) || 0) === 0
                && (!p.clearedFloors || p.clearedFloors.length === 0)
                && (Number(p.unlockedFloor) || 1) <= 1
                && (Number(state.quizCurrentLevel) || 1) <= 1
                && (!p.items || p.items.length === 0)
                && !hasConsumables
                && !hasCustomInv
                && !hasScrollBuff
                && (!p.skills || p.skills.length <= 2)
                && allocSum === 0
                && (p.name === 'Atl' || !p.name)
                && !ev.goldClaimed && !ev.bantuanClaimed
                && !(state.dailyLogin && state.dailyLogin.lastClaimDate)
                && (!Array.isArray(state.redeemedHashes) || state.redeemedHashes.length === 0)
                && (!Array.isArray(state.helpRedeemedLocks) || state.helpRedeemedLocks.length === 0);
        }

        function readPersistentCandidates() {
            const out = [];
            const seenKeys = new Set();
            const priorityKeys = [STORAGE_KEY, STORAGE_BACKUP_KEY, STORAGE_RECOVERY_KEY, PRE_V20_BACKUP_KEY, PRE_V19_BACKUP_KEY, ...LEGACY_KEYS];
            try {
                if (typeof window !== 'undefined' && window.localStorage) {
                    priorityKeys.forEach(k => {
                        if (!k || seenKeys.has(k)) return;
                        seenKeys.add(k);
                        const v = window.localStorage.getItem(k);
                        if (v) out.push({ key: k, raw: v });
                    });
                    // Pindai seluruh key penyimpanan lokal lain milik ALTA yang mungkin tersisa dari versi lama
                    for (let i = 0; i < window.localStorage.length; i++) {
                        const k = window.localStorage.key(i);
                        if (!k || seenKeys.has(k)) continue;
                        if (!/^(SISTEM_ALTA|ALTA_)/i.test(k)) continue;
                        if (/^(ALTA_VAULT_|ALTA_KV_|ALTA_PLAYER_KEY$|ALTA_SOCIAL_|ALTA_CLOUD_|ALTA_DISMISSED_|ALTA_APPLIED_|SISTEM_ALTA_MEMORY_VER|SISTEM_ALTA_COUPON_LOCK|SISTEM_ALTA_SHOP_COUPON)/i.test(k)) {
                            continue;
                        }
                        seenKeys.add(k);
                        const v = window.localStorage.getItem(k);
                        if (v && v.length > 40 && v.charAt(0) === '{') {
                            out.push({ key: k, raw: v });
                        }
                    }
                }
            } catch (e) {
                // Safari Private Mode dapat memblokir localStorage
            }
            if (memoryFallbackStorage) out.push({ key: 'memory', raw: memoryFallbackStorage });
            return out;
        }

        function safeLocalStorageSet(key, val) {
            if (typeof window === 'undefined' || !window.localStorage) return false;
            try {
                window.localStorage.setItem(key, val);
                return true;
            } catch (err) {
                // Jika kuota penuh (QuotaExceededError), pangkas log lama lalu coba simpan ulang
                try {
                    const obj = JSON.parse(val);
                    if (obj && Array.isArray(obj.logs) && obj.logs.length > 30) {
                        obj.logs = obj.logs.slice(0, 30);
                    }
                    if (obj && obj.activeBattle && Array.isArray(obj.activeBattle.battleLogs) && obj.activeBattle.battleLogs.length > 20) {
                        obj.activeBattle.battleLogs = obj.activeBattle.battleLogs.slice(-20);
                    }
                    window.localStorage.setItem(key, JSON.stringify(obj));
                    return true;
                } catch (e2) {
                    return false;
                }
            }
        }

        let lastWrittenRaw = '';
        function compactWorldStateForStorage(state, nowMs = Date.now()) {
            if (!state || typeof state !== 'object') return;
            state.memoryVersion = MEMORY_SYSTEM_VERSION;
            if (Array.isArray(state.logs) && state.logs.length > 150) {
                state.logs = state.logs.slice(0, 150);
            }
            if (state.bantuan && state.bantuan.cooldowns && typeof state.bantuan.cooldowns === 'object') {
                Object.keys(state.bantuan.cooldowns).forEach(k => {
                    if (!(Number(state.bantuan.cooldowns[k]) > 0)) delete state.bantuan.cooldowns[k];
                });
            }
            if (state.batuan && state.batuan.cooldowns && typeof state.batuan.cooldowns === 'object') {
                Object.keys(state.batuan.cooldowns).forEach(k => {
                    if (!(Number(state.batuan.cooldowns[k]) > nowMs)) delete state.batuan.cooldowns[k];
                });
            }
            if (state.activeBattle && typeof state.activeBattle === 'object') {
                if (Array.isArray(state.activeBattle.battleLogs) && state.activeBattle.battleLogs.length > 50) {
                    state.activeBattle.battleLogs = state.activeBattle.battleLogs.slice(-50);
                }
                if (state.activeBattle.skillCds && typeof state.activeBattle.skillCds === 'object') {
                    Object.keys(state.activeBattle.skillCds).forEach(k => {
                        const c = state.activeBattle.skillCds[k];
                        const rem = c && typeof c === 'object' ? (Number(c.remMs) || 0) : 0;
                        if (rem <= 0) delete state.activeBattle.skillCds[k];
                    });
                }
            }
            if (state.showroom !== undefined) delete state.showroom;
        }

        function cleanupLocalStorageBugV13() {
            try {
                if (typeof window === 'undefined' || !window.localStorage) return;
                const ls = window.localStorage;
                const rec = ls.getItem(STORAGE_RECOVERY_KEY);
                if (rec) {
                    try {
                        const parsedRec = JSON.parse(rec);
                        const primRaw = ls.getItem(STORAGE_KEY);
                        if (primRaw) {
                            const parsedPrim = JSON.parse(primRaw);
                            const primTx = (parsedPrim && parsedPrim.altaChainSeal && parseInt(parsedPrim.altaChainSeal.txCount, 10)) || 0;
                            const recTx = (parsedRec && parsedRec.altaChainSeal && parseInt(parsedRec.altaChainSeal.txCount, 10)) || 0;
                            if (parsedPrim && parsedPrim.player && (!parsedRec || !parsedRec.player || primTx > recTx || (primTx === recTx && scoreSaveProgress(parsedPrim) >= scoreSaveProgress(parsedRec)))) {
                                ls.removeItem(STORAGE_RECOVERY_KEY);
                            }
                        }
                    } catch (e) {
                        ls.removeItem(STORAGE_RECOVERY_KEY);
                    }
                }
                const bak = ls.getItem(STORAGE_BACKUP_KEY);
                if (bak) {
                    try {
                        const parsedBak = JSON.parse(bak);
                        if (!parsedBak || typeof parsedBak !== 'object' || !parsedBak.player) {
                            ls.removeItem(STORAGE_BACKUP_KEY);
                        }
                    } catch (e) {
                        ls.removeItem(STORAGE_BACKUP_KEY);
                    }
                }
                ls.setItem('SISTEM_ALTA_MEMORY_VER', String(MEMORY_SYSTEM_VERSION));
            } catch (e) {}
        }

        function getMemoryFootprintText() {
            if (!worldState) return 'Schema v20 • Memori v13';
            try {
                const bytes = JSON.stringify(worldState).length;
                const kb = (bytes / 1024).toFixed(1);
                return `Schema v${worldState.schemaVersion || SAVE_SCHEMA} • v${MEMORY_SYSTEM_VERSION} (${kb} KB)`;
            } catch (e) {
                return `Schema v${SAVE_SCHEMA} • Memori v13`;
            }
        }

        function optimizeMemoryV13() {
            if (!worldState) return;
            const now = Date.now();
            cleanupLocalStorageBugV13();
            compactWorldStateForStorage(worldState, now);
            lastWrittenRaw = '';
            const btnImp = document.getElementById('btn-import-backup');
            if (btnImp && !btnImp.dataset.armed) {
                btnImp.textContent = 'Pulihkan dari Kode';
            }
            addLog(`[MEMORI v13] Optimalisasi penyimpanan lokal & pembersihan cache selesai (${getMemoryFootprintText()}).`, 'system');
            flushSave({ userAction: true, forceOverwrite: true });
            setText('sys-memory-footprint', getMemoryFootprintText());
            setText('sys-storage-status', idbReady ? 'Memori v13 + IndexedDB (Optimal)' : 'Memori v13 + Backup Lokal');
            if (activeTab === 'chars' && systemSubTab === 'log') renderLogListOnly();
            showToast('⚡ Memori Sistem v13 dioptimalkan & bebas bug cache!');
        }

        function writePersistentRaw(serialized, opts = {}) {
            if (migrationAborted || higherSchemaBlocked) return false; // Jaga save utama tetap utuh jika migrasi dibatalkan / skema > 20
            if (!opts.forceOverwrite && !opts.strict && serialized === lastWrittenRaw) return true;
            const prevMemFallback = memoryFallbackStorage;
            memoryFallbackStorage = serialized;
            const hasLocalStorage = (typeof window !== 'undefined' && Boolean(window.localStorage));
            let localOk = !hasLocalStorage;
            try {
                if (hasLocalStorage) {
                    if (!opts.forceOverwrite) {
                        try {
                            const incomingObj = JSON.parse(serialized);
                            const prevRaw = window.localStorage.getItem(STORAGE_KEY);
                            if (prevRaw && isUntouchedDefaultStarter(incomingObj)) {
                                const prevObj = JSON.parse(prevRaw);
                                if (!isUntouchedDefaultStarter(prevObj) && scoreSaveProgress(prevObj) > scoreSaveProgress(incomingObj)) {
                                    memoryFallbackStorage = prevMemFallback;
                                    return false; // Jangan pernah timpa progres nyata dengan starter kosong!
                                }
                            }
                        } catch (guardErr) {}
                    }

                    const now = Date.now();
                    if (opts.forceBackup || (now - lastBackupAt > BACKUP_INTERVAL_MS)) {
                        const prev = window.localStorage.getItem(STORAGE_KEY);
                        if (prev && prev !== serialized) safeLocalStorageSet(STORAGE_BACKUP_KEY, prev);
                        lastBackupAt = now;
                    }
                    if (safeLocalStorageSet(STORAGE_KEY, serialized)) {
                        const verifiedRaw = typeof window.localStorage.getItem === 'function'
                            ? window.localStorage.getItem(STORAGE_KEY)
                            : serialized;
                        if (typeof verifiedRaw === 'string' && verifiedRaw.length > 0) {
                            lastWrittenRaw = verifiedRaw;
                            localOk = true;
                        }
                    }
                }
            } catch (e) {
                localOk = false;
            }
            if (!localOk) {
                memoryFallbackStorage = prevMemFallback;
                return false;
            }
            idbPutSave('primary', serialized);
            return true;
        }

        function enforceSkillMpByTier(tier, rawMp) {
            const cfg = TIER_MP_RANGES[tier] || TIER_MP_RANGES['Skill'];
            const parsed = parseInt(rawMp, 10);
            if (!Number.isFinite(parsed)) return cfg.defaultMp;
            return Math.min(cfg.max, Math.max(cfg.min, parsed));
        }

        function getTodayDateKey(nowMs = Date.now()) {
            const d = new Date(nowMs);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
        }

        function getCurrentMonthKey(nowMs = Date.now()) {
            const d = new Date(nowMs);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            return `${y}-${m}`;
        }

        function isValidMonthKey(key) {
            return typeof key === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(key);
        }

        function computeSequentialUnlockedFloor(clearedFloors) {
            const clearedSet = new Set(Array.isArray(clearedFloors) ? clearedFloors : []);
            let seq = 1;
            while (seq < 100 && clearedSet.has(seq)) {
                seq += 1;
            }
            return Math.min(100, Math.max(1, seq));
        }

        function checkAndApplySeasonRollover(nowMs = Date.now()) {
            if (!worldState || !worldState.player || higherSchemaBlocked) return false;
            const curKey = getCurrentMonthKey(nowMs);
            if (!isValidMonthKey(worldState.seasonKey)) {
                worldState.seasonNumber = Math.max(1, parseInt(worldState.seasonNumber, 10) || 1);
                worldState.seasonKey = curKey;
                worldState.prevLevel = null;
                worldState.prevFloor = null;
                worldState.seasonRecapDismissedKey = curKey;
                return false;
            }
            // Perbandingan maju (YYYY-MM): mundurkan jam / reload tidak pernah memicu reset ganda
            if (!(curKey > worldState.seasonKey)) return false;

            const char = worldState.player;
            const oldSeasonKey = worldState.seasonKey;
            const oldLevel = Math.min(MAX_LEVEL, Math.max(1, parseInt(char.level, 10) || 1));
            const oldFloor = Math.min(100, Math.max(1, parseInt(char.unlockedFloor, 10) || 1));
            const peakFloor = Math.min(100, Math.max(oldFloor, parseInt(char.highestFloor, 10) || 1, ...((Array.isArray(char.clearedFloors) && char.clearedFloors.length) ? char.clearedFloors : [1])));

            // ALTA v13.0: Anugerahkan Poin Warisan ALTA berdasarkan puncak lantai & level sebelum reset musim
            const earnedMarks = Math.max(1, Math.floor(peakFloor / 5) + Math.floor(oldLevel / 20));
            char.legacyMarks = Math.max(0, (parseInt(char.legacyMarks, 10) || 0) + earnedMarks);
            char.highestFloor = Math.max(peakFloor, parseInt(char.highestFloor, 10) || 1);

            const newLevel = oldLevel > 5 ? Math.max(5, Math.floor(oldLevel * 0.5)) : oldLevel;
            const newFloor = oldFloor > 5 ? Math.max(5, Math.floor(oldFloor * 0.5)) : oldFloor;

            char.level = newLevel;
            if (newFloor < oldFloor) {
                char.clearedFloors = (Array.isArray(char.clearedFloors) ? char.clearedFloors : []).filter(f => f < newFloor);
                if (char.floorWaves && typeof char.floorWaves === 'object') {
                    Object.keys(char.floorWaves).forEach(k => {
                        if (parseInt(k, 10) >= newFloor) delete char.floorWaves[k];
                    });
                }
            }
            char.unlockedFloor = computeSequentialUnlockedFloor(char.clearedFloors);
            char.apexTrialEnabled = Boolean(char.apexTrialEnabled) && Array.isArray(char.clearedFloors) && char.clearedFloors.includes(100);

            char.exp = 0;
            char.exhausted = false;
            char.overdriveStreak = 0;
            char.debuffs = [];
            char.hpAccumMs = 0;
            char.mpAccumMs = 0;
            char.lastTickAt = nowMs;

            if (typeof stopAutoWave === 'function') stopAutoWave();
            worldState.activeBattle = null;
            wasDungeonSealed = false;

            try { if (typeof checkTitles === 'function') checkTitles(); } catch (e) {}
            const newStats = computeStats(char);
            char.hp = newStats.maxHp;
            char.mp = newStats.maxMp;

            worldState.seasonNumber = Math.max(1, parseInt(worldState.seasonNumber, 10) || 1) + 1;
            worldState.seasonKey = curKey;
            worldState.prevLevel = oldLevel;
            worldState.prevFloor = oldFloor;
            worldState.prevLegacyEarned = earnedMarks;
            worldState.seasonRecapDismissedKey = '';
            selectedFloor = char.unlockedFloor || 1;

            addLog(`[SEASON ${worldState.seasonNumber}] Siklus bulanan (${oldSeasonKey} → ${curKey}): Lv. ${oldLevel} → Lv. ${newLevel}, Lantai ${oldFloor} → Lantai ${newFloor}. Poin Warisan +${earnedMarks} (Total: ${char.legacyMarks}). EXP di-reset ke 0, HP/MP pulih 100%, aset tetap utuh.`, 'system');
            return true;
        }

        function maybeShowSeasonRecapModal() {
            if (!worldState || !worldState.player) return false;
            const modal = document.getElementById('modal-season-recap');
            if (!modal) return false;
            if (worldState.prevLevel === null || worldState.prevFloor === null) return false;
            if (!isValidMonthKey(worldState.seasonKey)) return false;
            if (worldState.seasonRecapDismissedKey === worldState.seasonKey) return false;

            const char = worldState.player;
            const prevLv = Math.max(1, parseInt(worldState.prevLevel, 10) || char.level);
            const prevFl = Math.max(1, parseInt(worldState.prevFloor, 10) || char.unlockedFloor);
            const curLv = Math.max(1, parseInt(char.level, 10) || 1);
            const curFl = Math.max(1, parseInt(char.unlockedFloor, 10) || 1);
            const earned = Math.max(0, parseInt(worldState.prevLegacyEarned, 10) || 0);
            const totalMarks = Math.max(0, parseInt(char.legacyMarks, 10) || 0);

            const ecoSeason = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getEcosystem() && ALTA_ECOSYSTEM.getEcosystem().season) || null;
            const seasonLabel = (ecoSeason && (ecoSeason.name || (ecoSeason.number ? `Season ${ecoSeason.number}` : ''))) || `Season ${Math.max(2, Number(worldState.seasonNumber) || 2)}`;
            setText('sr-season-badge', seasonLabel);
            setText('sr-month-key', worldState.seasonKey);
            setText('sr-level-change', prevLv <= 5 && prevLv === curLv ? `Lv. ${prevLv} → Lv. ${curLv} (Aman Pemula)` : `Lv. ${prevLv} → Lv. ${curLv}`);
            setText('sr-floor-change', prevFl <= 5 && prevFl === curFl ? `Lantai ${prevFl} → Lantai ${curFl} (Aman Pemula)` : `Lantai ${prevFl} → Lantai ${curFl}`);
            setText('sr-legacy-marks', `🏅 Poin Warisan ALTA: +${earned} Poin (Total: ${totalMarks})`);
            modal.classList.remove('hidden');
            return true;
        }

        function closeSeasonRecapModal() {
            if (worldState && isValidMonthKey(worldState.seasonKey)) {
                worldState.seasonRecapDismissedKey = worldState.seasonKey;
                flushSave({ userAction: true });
            }
            closeModal('modal-season-recap');
        }

        /* ==========================================================================
           2B. SISTEM EVENT SERVER, DISKON TOKO 1x & LOGIN HARIAN (1x / HARI)
           ========================================================================== */
        function clearDeprecatedCouponStorage() {
            try {
                if (typeof window !== 'undefined' && window.localStorage) {
                    window.localStorage.removeItem('SISTEM_ALTA_SHOP_COUPON_V1');
                    window.localStorage.removeItem('SISTEM_ALTA_GOLDEN_COUPON_LOCK_V1');
                    window.localStorage.removeItem('SISTEM_ALTA_GOLDEN_COUPON_LOCK');
                }
            } catch (e) {}
        }

        function createDefaultEventState(nowMs = Date.now()) {
            return {
                startedAt: nowMs
            };
        }

        function sanitizeEventState(rawEv, nowMs = Date.now()) {
            const rawObj = (rawEv && typeof rawEv === 'object') ? rawEv : {};
            clearDeprecatedCouponStorage();
            const out = {
                startedAt: Number(rawObj.startedAt) || nowMs
            };
            if (rawObj.goldClaimed) out.goldClaimed = true;
            if (rawObj.bantuanClaimed) out.bantuanClaimed = true;
            return out;
        }

        function createDefaultDailyLoginState() {
            return {
                lastClaimDate: null,
                totalClaims: 0
            };
        }

        function sanitizeDailyLoginState(rawDl) {
            if (!rawDl || typeof rawDl !== 'object') return createDefaultDailyLoginState();
            const validDate = (typeof rawDl.lastClaimDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDl.lastClaimDate))
                ? rawDl.lastClaimDate
                : null;
            return {
                lastClaimDate: validDate,
                totalClaims: Math.max(0, parseInt(rawDl.totalClaims, 10) || 0)
            };
        }

        function hasClaimedDailyLoginToday(nowMs = Date.now()) {
            const dl = worldState && worldState.dailyLogin;
            return Boolean(dl && dl.lastClaimDate === getTodayDateKey(nowMs));
        }

        function renderDailyLoginUI(nowMs = Date.now()) {
            const badge = document.getElementById('daily-login-badge');
            const btn = document.getElementById('btn-claim-daily-login');
            if (!badge || !btn || !worldState) return;
            const claimed = hasClaimedDailyLoginToday(nowMs);
            if (claimed) {
                badge.textContent = '✓ DIKLAIM HARI INI';
                badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-950 border border-emerald-500/50 text-emerald-300 shrink-0';
                btn.disabled = true;
                btn.textContent = `✓ SUDAH DIKLAIM HARI INI (Reset ${formatHms(getSecondsUntilMidnight(nowMs))})`;
                btn.className = 'w-full py-2 rounded text-[11px] font-bold bg-slate-900 text-slate-400 border border-slate-700 cursor-not-allowed';
            } else {
                badge.textContent = 'SIAP KLAIM';
                badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-amber-200 shrink-0';
                btn.disabled = false;
                btn.textContent = '🎁 KLAIM HADIAH LOGIN HARIAN';
                btn.className = 'sys-btn w-full py-2 rounded text-[11px] font-bold text-amber-200 border-amber-400/70';
            }
        }

        function claimDailyLoginReward() {
            if (!worldState || !worldState.player) return false;
            const now = Date.now();
            if (!worldState.dailyLogin) worldState.dailyLogin = createDefaultDailyLoginState();
            const todayKey = getTodayDateKey(now);
            if (worldState.dailyLogin.lastClaimDate === todayKey) {
                showToast('Hadiah Login Harian hari ini sudah diklaim! Kembali lagi besok.', true);
                renderDailyLoginUI(now);
                return false;
            }

            const char = worldState.player;
            if (!char.potions) char.potions = {};
            if (ALTA_KV_CATALOG.isPotionActive('hp')) char.potions.hp = Math.min(POTION_CAP, (char.potions.hp || 0) + DAILY_LOGIN_REWARDS.hpPotion);
            if (ALTA_KV_CATALOG.isPotionActive('mp')) char.potions.mp = Math.min(POTION_CAP, (char.potions.mp || 0) + DAILY_LOGIN_REWARDS.mpPotion);
            if (char.level < MAX_LEVEL) {
                grantExp(char, DAILY_LOGIN_REWARDS.exp);
            }

            worldState.dailyLogin.lastClaimDate = todayKey;
            worldState.dailyLogin.totalClaims = (worldState.dailyLogin.totalClaims || 0) + 1;

            addLog(`[LOGIN HARIAN] ${char.name} mengklaim hadiah harian (${todayKey}): +${DAILY_LOGIN_REWARDS.exp} EXP, +${DAILY_LOGIN_REWARDS.hpPotion} Potion HP, +${DAILY_LOGIN_REWARDS.mpPotion} Potion MP.`, 'system');
            showToast('🎁 Login Harian diklaim! (+20 EXP, +1 HP, +1 MP)');
            saveState();
            renderDailyLoginUI(now);
            renderStatic();
            if (activeTab === 'toko') renderTokoView();
            return true;
        }

        function hasBonusBantuanActive() {
            return false;
        }

        function getDailyBuffLimit() {
            return DAILY_BUFF_LIMIT;
        }

        function getActiveShopDiscountPct() {
            const p = worldState && worldState.player;
            if (!p) return 0;
            const d = Number(p.shopDiscount1x) || 0;
            return [20, 50, 100].includes(d) ? d : 0;
        }

        function getShopPrice(basePrice) {
            const raw = Math.max(0, Number(basePrice) || 0);
            const pct = getActiveShopDiscountPct();
            if (pct <= 0) return raw;
            if (pct >= 100) return 0;
            return Math.max(0, Math.round((raw * (100 - pct)) / 100));
        }

        function consumeShopDiscount1x(itemName = 'Item Toko') {
            const pct = getActiveShopDiscountPct();
            if (pct <= 0 || !worldState || !worldState.player) return 0;
            worldState.player.shopDiscount1x = 0;
            addLog(`[TIKET] 🎟️ Diskon Toko ${pct}% (1x) telah digunakan untuk [${itemName}].`, 'system');
            return pct;
        }

        function formatRemainingDuration(ms) {
            const totalSec = Math.max(0, Math.floor(ms / 1000));
            const days = Math.floor(totalSec / 86400);
            const hrs = Math.floor((totalSec % 86400) / 3600);
            const mins = Math.floor((totalSec % 3600) / 60);
            const secs = totalSec % 60;
            if (days > 0) {
                return `${days}h ${String(hrs).padStart(2, '0')}j ${String(mins).padStart(2, '0')}m`;
            }
            return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }

        function processEventLifecycle(nowMs = Date.now()) {
            if (!worldState) return false;
            const prev = worldState.event;
            const next = sanitizeEventState(prev, nowMs);
            const changed = !prev
                || Number(prev.startedAt) !== next.startedAt
                || Object.prototype.hasOwnProperty.call(prev, 'goldenCouponUsed')
                || Object.prototype.hasOwnProperty.call(prev, 'goldenCouponActive')
                || Object.prototype.hasOwnProperty.call(prev, 'goldenCouponClaimed');
            worldState.event = next;
            return changed;
        }

        function hasUnclaimedEventRewards() {
            const now = Date.now();
            const liveEvents = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getActiveLiveEvents) ? ALTA_ECOSYSTEM.getActiveLiveEvents(now) : [];
            const claimed = (worldState && Array.isArray(worldState.claimedEventIds)) ? worldState.claimedEventIds : [];
            if (liveEvents.some(ev => (ev.rewardGold > 0 || ev.rewardItemId) && !claimed.includes(ev.id))) return true;
            const feed = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getLiveBalanceFeed24h) ? ALTA_ECOSYSTEM.getLiveBalanceFeed24h(now) : [];
            try {
                const seenAt = Number(localStorage.getItem('ALTA_PESAN_SEEN_AT') || 0);
                if (feed.some(f => Number(f.createdAt || 0) > seenAt)) return true;
                if (liveEvents.some(ev => Number(ev.updatedAt || 0) > seenAt)) return true;
            } catch (e) {}
            return false;
        }

        function syncEventNotifDot() {
            const showDot = hasUnclaimedEventRewards();
            document.querySelectorAll('[data-event-dot]').forEach(el => {
                el.classList.toggle('hidden', !showDot);
            });
        }

        let cachedLiveKvEventsForModal = [];
        let liveKvEventsModalLoadedAt = 0;

        async function refreshLiveEventsForModal() {
            try {
                if (typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.fetchEcosystem === 'function') {
                    await ALTA_ECOSYSTEM.fetchEcosystem(false);
                }
                const ecoEvents = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getActiveLiveEvents)
                    ? ALTA_ECOSYSTEM.getActiveLiveEvents(Date.now())
                    : [];
                if (ecoEvents.length > 0) {
                    cachedLiveKvEventsForModal = ecoEvents;
                } else {
                    const kvApi = (typeof window !== 'undefined' && window.AltaSocial && window.AltaSocial.kv) ? window.AltaSocial.kv : null;
                    const base = 'https://alta-social-backend.opguwehmc.workers.dev';
                    const keys = kvApi
                        ? await kvApi.list('event:')
                        : await fetch(`${base}/list?prefix=event:&t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()).then(j => (j && Array.isArray(j.keys) ? j.keys.map(x => typeof x === 'string' ? x : x.name).filter(Boolean) : []));
                    if (!keys || keys.length === 0) {
                        cachedLiveKvEventsForModal = [];
                    } else {
                        const loaded = await Promise.all(keys.slice(0, 12).map(async (k) => {
                            try {
                                const v = kvApi
                                    ? await kvApi.get(k)
                                    : await fetch(`${base}/get?key=${encodeURIComponent(k)}&t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()).then(j => (j && Object.prototype.hasOwnProperty.call(j, 'value') ? j.value : j));
                                return (v && typeof v === 'object') ? { key: k, ...v } : null;
                            } catch (e) {
                                return null;
                            }
                        }));
                        cachedLiveKvEventsForModal = loaded.filter(ev => ev && ev.active !== false)
                            .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
                    }
                }
                liveKvEventsModalLoadedAt = Date.now();
                const modal = document.getElementById('modal-event');
                if (modal && !modal.classList.contains('hidden')) {
                    renderEventModal();
                }
            } catch (e) {}
        }

        function openEventModal() {
            const now = Date.now();
            processEventLifecycle(now);
            try { localStorage.setItem('ALTA_PESAN_SEEN_AT', String(now)); } catch (e) {}
            syncEventNotifDot();
            renderEventModal(now);
            const modal = document.getElementById('modal-event');
            if (modal) modal.classList.remove('hidden');
            if ((now - liveKvEventsModalLoadedAt) > 5000) {
                refreshLiveEventsForModal();
            }
        }

        function goToShopFromEvent() {
            closeModal('modal-event');
            switchView('toko');
        }

        function renderTrendBadgeGame(trend, deltaText = '') {
            const t = String(trend || 'INFO').toUpperCase();
            const d = deltaText ? ` ${escapeHtml(deltaText)}` : '';
            if (t === 'BUFF') return `<span class="alta-buff-pill">▲ (BUFF↑)${d}</span>`;
            if (t === 'NERFF' || t === 'NERF') return `<span class="alta-nerf-pill">▼ (NERFF↓)${d}</span>`;
            return `<span class="alta-info-pill">• INFO${d}</span>`;
        }

        function renderEventModal(nowArg = Date.now()) {
            const body = document.getElementById('event-modal-body');
            if (!body || !worldState) return;
            const now = Number(nowArg) || Date.now();
            const liveEvents = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getActiveLiveEvents)
                ? ALTA_ECOSYSTEM.getActiveLiveEvents(now)
                : cachedLiveKvEventsForModal;
            const claimedIds = Array.isArray(worldState.claimedEventIds) ? worldState.claimedEventIds : [];

            const liveKvHtml = liveEvents.length > 0
                ? `<div class="space-y-2">
                        <div class="text-[10px] font-mono font-bold text-amber-300 tracking-widest">📣 EVENT &amp; PESAN LIVE SERVER (WITA)</div>
                        ${liveEvents.map(item => {
                            const hasReward = (Number(item.rewardGold) > 0 || Boolean(item.rewardItemId));
                            const alreadyClaimed = claimedIds.includes(item.id);
                            const endRem = item.endAt && Number(item.endAt) > now ? Math.ceil((Number(item.endAt) - now) / 1000) : 0;
                            const mod = item.modifier;
                            const modBadge = mod ? renderTrendBadgeGame(mod.trend, `${Number(mod.deltaPct) > 0 ? '+' : ''}${mod.deltaPct}%`) : '';
                            return `
                                <div class="alta-feed-item space-y-1.5">
                                    <div class="flex items-center justify-between gap-2">
                                        <span class="font-bold text-xs text-amber-200">${escapeHtml(item.title || item.id)}</span>
                                        <span class="text-[10px] font-bold text-emerald-300">${endRem > 0 ? '⏳ ' + formatHms(endRem) : 'AKTIF'}</span>
                                    </div>
                                    ${(item.message || item.description) ? `<p class="text-[11px] text-slate-200 leading-snug">${escapeHtml(item.message || item.description)}</p>` : ''}
                                    ${mod ? `<div class="flex items-center gap-1.5 flex-wrap text-[10px]">${modBadge} <span class="text-slate-300">${escapeHtml(mod.targetName || mod.targetType)}: ${escapeHtml(mod.oldVal)} → ${escapeHtml(mod.newVal)}</span></div>` : ''}
                                    ${(item.rewardText || hasReward) ? `<div class="text-[10px] text-amber-300 font-semibold">🎁 ${Number(item.rewardGold) > 0 ? `🪙 ${formatNumber(item.rewardGold)} Gold ` : ''}${item.rewardItemId ? `[${escapeHtml(item.rewardItemId)}] ` : ''}${escapeHtml(item.rewardText || '')}</div>` : ''}
                                    ${hasReward ? (alreadyClaimed
                                        ? `<div class="text-[10px] text-emerald-300 font-bold">✓ Hadiah sudah diklaim</div>`
                                        : `<button type="button" onclick="ALTA_ECOSYSTEM.claimEventReward('${escapeHtml(item.id)}')" class="sys-btn w-full py-1.5 rounded text-[11px] font-bold text-amber-200 border-amber-400/70">🎁 Klaim Hadiah Event</button>`) : ''}
                                </div>
                            `;
                        }).join('')}
                   </div>`
                : `<div class="space-y-2">
                        <div class="text-[10px] font-mono font-bold text-amber-300 tracking-widest">📣 EVENT &amp; PESAN LIVE SERVER (WITA)</div>
                        <div class="rounded-lg border border-slate-800 bg-slate-950/75 p-3 text-[11px] text-slate-400 text-center">
                            Belum ada Event Live Server yang aktif saat ini.
                        </div>
                   </div>`;

            const feed = (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.getLiveBalanceFeed24h)
                ? ALTA_ECOSYSTEM.getLiveBalanceFeed24h(now)
                : [];
            const feedHtml = `
                <div class="space-y-2 pt-2 border-t border-amber-500/25">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-[10px] font-mono font-bold text-cyan-300 tracking-widest">📰 FEED PERUBAHAN 24 JAM (WITA)</span>
                        <span class="text-[9px] text-slate-400">Kedaluwarsa otomatis 24j</span>
                    </div>
                    ${feed.length > 0 ? feed.slice(0, 15).map(f => {
                        const deltasHtml = Array.isArray(f.deltas) && f.deltas.length
                            ? `<div class="flex flex-wrap gap-1.5 mt-1">${f.deltas.map(d => {
                                const comp = (d.oldVal !== undefined && d.oldVal !== '' && d.newVal !== undefined && d.newVal !== '')
                                    ? ` <span class="text-slate-300">(${escapeHtml(d.oldVal)} → ${escapeHtml(d.newVal)})</span>`
                                    : '';
                                return `<span class="text-[10px] text-slate-200">${escapeHtml(d.label)}: ${renderTrendBadgeGame(d.trend, d.deltaText || '')}${comp}</span>`;
                            }).join('')}</div>`
                            : '';
                        return `
                            <div class="alta-feed-item space-y-1">
                                <div class="flex items-center justify-between gap-2">
                                    <span class="font-bold text-[11px] text-amber-200">${escapeHtml(f.title || f.category || 'INFO')}</span>
                                    <span class="text-[9px] text-slate-400 shrink-0">${escapeHtml(f.witaTime || ALTA_ECOSYSTEM.formatWitaDateTime(f.createdAt))}</span>
                                </div>
                                ${f.message ? `<div class="text-[11px] text-slate-300 leading-snug">${escapeHtml(f.message)}</div>` : ''}
                                ${deltasHtml}
                            </div>
                        `;
                    }).join('') : `<div class="rounded-lg border border-slate-800 bg-slate-950/75 p-3 text-[11px] text-slate-400 text-center">Belum ada catatan buff/nerff dalam 24 jam terakhir.</div>`}
                </div>
            `;

            body.innerHTML = liveKvHtml + feedHtml;
        }

        /* ==========================================================================
           2C. ARTEFAK 3 TIKET EKSKLUSIF SERVER (EMAS, PERAK, KAYU — SOULBOUND)
           ========================================================================== */
        const ALTA_UNIQUE_TICKETS = (() => {
            const WORKER_BASE = 'https://alta-social-backend.opguwehmc.workers.dev';
            const RANK_ORDER = ['EMAS', 'PERAK', 'KAYU'];
            const RANK_META = {
                EMAS: {
                    label: 'Tiket Emas',
                    icon: '🏆',
                    auraCls: 'aura-emas',
                    borderCls: 'border-amber-400/80 bg-gradient-to-br from-amber-950/80 via-slate-950 to-amber-950/50 shadow-[0_0_22px_rgba(245,158,11,0.35)]',
                    badgeCls: 'bg-amber-950 text-amber-200 border-amber-400/70',
                    titleCls: 'text-amber-300',
                    btnCls: 'border-amber-400 text-amber-200 bg-amber-950/70 hover:bg-amber-900/80',
                    effectText: '+5 Level (maks Lv.120), +10 Lantai Tertinggi, & klaim hadiah Brankas.'
                },
                PERAK: {
                    label: 'Tiket Perak',
                    icon: '🥈',
                    auraCls: 'aura-perak',
                    borderCls: 'border-cyan-300/75 bg-gradient-to-br from-slate-900/90 via-slate-950 to-cyan-950/60 shadow-[0_0_20px_rgba(34,211,238,0.28)]',
                    badgeCls: 'bg-cyan-950 text-cyan-200 border-cyan-400/70',
                    titleCls: 'text-cyan-200',
                    btnCls: 'border-cyan-400 text-cyan-200 bg-cyan-950/70 hover:bg-cyan-900/80',
                    effectText: 'Ubah Nama & Job (termasuk saat karakter terkunci) + hadiah Brankas.'
                },
                KAYU: {
                    label: 'Tiket Kayu',
                    icon: '🪵',
                    auraCls: 'aura-kayu',
                    borderCls: 'border-emerald-400/65 bg-gradient-to-br from-emerald-950/70 via-slate-950 to-amber-950/40 shadow-[0_0_16px_rgba(16,185,129,0.25)]',
                    badgeCls: 'bg-emerald-950 text-emerald-200 border-emerald-400/70',
                    titleCls: 'text-emerald-300',
                    btnCls: 'border-emerald-400 text-emerald-200 bg-emerald-950/70 hover:bg-emerald-900/80',
                    effectText: 'Klaim hadiah Brankas (+EXP, Gold Server, atau VIP Musik).'
                }
            };

            let serverTicketsList = []; // STRICT MEMORY-ONLY: Tidak pernah disimpan di localStorage
            let lastFetchAt = 0;
            let fetchPromise = null;
            let useInFlight = false;
            let activePerakTicket = null;

            function getMyId() {
                if (!worldState) return '';
                const raw = worldState.accountId || (typeof ensureSyncAccountId === 'function' ? ensureSyncAccountId() : '');
                return normalizeAltaAccountId(raw);
            }

            function getOwnedTickets(nowMs = Date.now()) {
                const myId = getMyId();
                if (!myId || !Array.isArray(serverTicketsList)) return [];
                const owned = [];
                serverTicketsList.forEach(t => {
                    if (!t || typeof t !== 'object') return;
                    const status = String(t.status || '').toUpperCase();
                    const assignee = normalizeAltaAccountId(t.assignedAccountId || t.holderId || t.lockedToId || '');
                    const expAt = Number(t.expiresAt) || 0;
                    if (status === 'ASSIGNED' && assignee === myId && (expAt <= 0 || expAt > nowMs)) {
                        const tier = RANK_ORDER.includes(String(t.tier || '').toUpperCase()) ? String(t.tier).toUpperCase() : 'KAYU';
                        owned.push({ ...t, rank: tier, tier });
                    }
                });
                owned.sort((a, b) => RANK_ORDER.indexOf(a.tier) - RANK_ORDER.indexOf(b.tier));
                return owned;
            }

            function syncAuraOverlay(owned) {
                if (typeof document === 'undefined') return;
                const el = document.getElementById('alta-ticket-aura-overlay');
                if (!el) return;
                el.classList.remove('aura-emas', 'aura-perak', 'aura-kayu');
                if (owned && owned.length > 0) {
                    const top = owned[0];
                    const meta = RANK_META[top.tier] || RANK_META.KAYU;
                    el.classList.add(meta.auraCls);
                }
            }

            function formatTicketRemaining(expiresAt, nowMs = Date.now()) {
                const exp = Number(expiresAt) || 0;
                if (exp <= 0) return '24:00:00';
                const remSec = Math.max(0, Math.floor((exp - nowMs) / 1000));
                const h = Math.floor(remSec / 3600);
                const m = Math.floor((remSec % 3600) / 60);
                const s = remSec % 60;
                return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
            }

            function tickCountdown(nowMs = Date.now()) {
                if (typeof document === 'undefined') return;
                const nodes = document.querySelectorAll('[data-ticket-countdown]');
                if (!nodes || nodes.length === 0) return;
                let anyExpired = false;
                nodes.forEach(n => {
                    const exp = Number(n.getAttribute('data-ticket-countdown')) || 0;
                    if (exp > 0 && exp <= nowMs) anyExpired = true;
                    n.textContent = formatTicketRemaining(exp, nowMs);
                });
                if (anyExpired) {
                    renderStatusBox();
                }
            }

            async function refresh(opts = {}) {
                const now = Date.now();
                if (!opts.force && fetchPromise) return fetchPromise;
                if (!opts.force && serverTicketsList.length >= 0 && lastFetchAt > 0 && (now - lastFetchAt) < (opts.minIntervalMs || 5000)) {
                    renderStatusBox();
                    return serverTicketsList;
                }
                fetchPromise = (async () => {
                    try {
                        const resp = await fetch(`${WORKER_BASE}/get?key=${encodeURIComponent('artifacts:unique_tickets')}&t=${Date.now()}`, { cache: 'no-store' });
                        const data = await resp.json().catch(() => null);
                        const val = data && data.value && typeof data.value === 'object' ? data.value : null;
                        if (resp.ok && val && Array.isArray(val.tickets)) {
                            serverTicketsList = val.tickets;
                            lastFetchAt = Date.now();
                            renderStatusBox();
                        }
                    } catch (e) {}
                    finally {
                        fetchPromise = null;
                    }
                    return serverTicketsList;
                })();
                return fetchPromise;
            }

            function renderStatusBox() {
                if (typeof document === 'undefined') return;
                const box = document.getElementById('status-unique-tickets-box');
                const nowMs = Date.now();
                const myId = getMyId();
                const owned = getOwnedTickets(nowMs);
                syncAuraOverlay(owned);
                if (!box) return;
                if (!myId || owned.length === 0) {
                    box.classList.add('hidden');
                    setHtmlIfChanged(box, '');
                    return;
                }
                box.classList.remove('hidden');
                const cardsHtml = owned.map(tk => {
                    const meta = RANK_META[tk.tier] || RANK_META.KAYU;
                    const rwGold = Math.max(0, Math.floor(Number(tk.rewardData && tk.rewardData.gold) || 0));
                    const rwLabel = String((tk.rewardData && (tk.rewardData.label || tk.rewardData.note)) || (tk.rewardType === 'vip_music' ? 'Buka Izin VIP Musik MP3 Lokal' : '') || meta.effectText);
                    const codeSafe = escapeHtml(tk.code || tk.ticketId || '');
                    return `
                        <div class="rounded-lg border p-3 space-y-2 ${meta.borderCls}">
                            <div class="flex items-center justify-between gap-2">
                                <div class="font-extrabold text-xs tracking-wider ${meta.titleCls}">${meta.icon} ${escapeHtml(meta.label)}</div>
                                <span class="text-[9px] font-bold px-1.5 py-0.5 rounded border ${meta.badgeCls}">⏳ <span data-ticket-countdown="${Number(tk.expiresAt) || 0}">${formatTicketRemaining(tk.expiresAt, nowMs)}</span></span>
                            </div>
                            <p class="text-[11px] text-slate-200 leading-snug">${escapeHtml(rwLabel)}${rwGold > 0 ? ` • 🪙 +${formatNumber(rwGold)} Gold Server` : ''}</p>
                            <div class="text-[10px] text-amber-200/90 bg-black/45 border border-amber-500/30 rounded px-2 py-1 leading-snug">
                                🔒 Kode: <strong class="text-white">${codeSafe}</strong> • Terkunci 24 Jam untuk ID <strong class="text-white">${escapeHtml(myId)}</strong>
                            </div>
                            <button type="button" onclick="ALTA_UNIQUE_TICKETS.useTicket('${codeSafe}')" ${useInFlight ? 'disabled' : ''} class="sys-btn w-full py-2 rounded font-bold text-[11px] border ${meta.btnCls}">
                                ⚡ Klaim Tiket Sekarang
                            </button>
                        </div>
                    `;
                }).join('');
                setHtmlIfChanged(box, `
                    <div class="rounded-xl border border-amber-400/50 bg-slate-950/90 p-2.5 space-y-2 shadow-[0_0_24px_rgba(245,158,11,0.18)]">
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-[10px] font-bold tracking-widest text-amber-300">✨ TIKET EKSKLUSIF (BATAS 24 JAM)</span>
                            <span class="text-[9px] text-slate-400">${owned.length} Aktif di Akun</span>
                        </div>
                        ${cardsHtml}
                    </div>
                `);
            }

            async function postRedeemToWorker(code, accountId) {
                if (typeof ALTA_NETWORK !== 'undefined' && !ALTA_NETWORK.requireOnline('Klaim Tiket Eksklusif')) {
                    throw new Error('🔴 Mode Offline: Klaim Tiket membutuhkan koneksi internet.');
                }
                if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                    await ALTA_CLOUD_KEY.uploadSaveToKv({ manual: true, forceKv: true, immediate: true }).catch(() => {});
                }
                const pKey = (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.getLocalPlayerKey === 'function')
                    ? ALTA_CLOUD_KEY.getLocalPlayerKey()
                    : '';
                if (!pKey) {
                    throw new Error('Kunci Akun ALTA-KEY belum tersedia. Buka Tab Sistem -> Simpan untuk mengecek Kunci Akun.');
                }
                const resp = await fetch(`${WORKER_BASE}/api/tickets/redeem`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ accountId, playerKey: pKey, code })
                });
                const data = await resp.json().catch(() => null);
                if (typeof ALTA_ECOSYSTEM !== 'undefined' && ALTA_ECOSYSTEM.checkCheatResponse(data, resp.status)) {
                    throw new Error((data && data.error) || 'Pelanggaran keamanan akun.');
                }
                if (!resp.ok || !data || !data.ok) {
                    refresh({ force: true });
                    throw new Error((data && (data.message || data.error)) || `Gagal mengklaim tiket (HTTP ${resp.status}).`);
                }
                return data;
            }

            async function persistTicketChange(reasonText) {
                userTouchedState = true;
                const saveRes = flushSaveStrict({
                    userAction: true,
                    forceOverwrite: true,
                    pillar: 'gold',
                    reason: reasonText
                });
                if (saveRes && saveRes.sealPromise) {
                    await saveRes.sealPromise;
                }
                if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.uploadSaveToKv === 'function') {
                    try {
                        await ALTA_CLOUD_KEY.uploadSaveToKv({ manual: true, forceKv: true, immediate: true });
                    } catch (e) {}
                }
                if (typeof ALTA_GDRIVE_SYNC !== 'undefined' && typeof ALTA_GDRIVE_SYNC.notifyMilestone === 'function') {
                    ALTA_GDRIVE_SYNC.notifyMilestone('ticket_use');
                }
            }

            function closePerakModal() {
                activePerakTicket = null;
                const modal = document.getElementById('modal-ticket-perak');
                if (modal) modal.classList.add('hidden');
                const errEl = document.getElementById('tp-error');
                if (errEl) { errEl.classList.add('hidden'); errEl.textContent = ''; }
            }

            function openPerakModal(ticketObj = null) {
                const char = worldState && worldState.player;
                if (!char) return;
                activePerakTicket = ticketObj;
                const nameInp = document.getElementById('tp-name-input');
                const jobSel = document.getElementById('tp-job-select');
                const errEl = document.getElementById('tp-error');
                if (errEl) { errEl.classList.add('hidden'); errEl.textContent = ''; }
                if (nameInp) nameInp.value = String(char.name || 'Atl');
                if (jobSel && typeof JOBS === 'object') {
                    jobSel.innerHTML = Object.keys(JOBS).map(jKey => {
                        const isEx = Array.isArray(EXCLUSIVE_JOBS) && EXCLUSIVE_JOBS.includes(jKey);
                        const holder = typeof getExclusiveHolder === 'function' ? getExclusiveHolder(jKey) : null;
                        const takenByOther = Boolean(isEx && holder && char.job !== jKey);
                        const tag = isEx ? (takenByOther ? ` [TERSEGEL: ${holder}]` : ' [1 DI ALTA]') : '';
                        return `<option value="${escapeHtml(jKey)}" ${char.job === jKey ? 'selected' : ''} ${takenByOther ? 'disabled' : ''}>${escapeHtml(jKey + tag)}</option>`;
                    }).join('');
                }
                const modal = document.getElementById('modal-ticket-perak');
                if (modal) modal.classList.remove('hidden');
            }

            function applyServerTicketOutcome(char, data, ticket) {
                if (data && Number.isFinite(Number(data.gold))) {
                    char.gold = Math.max(0, Math.floor(Number(data.gold)));
                }
                if (data && data.permissions && typeof data.permissions.customMusicUnlocked === 'boolean') {
                    char.customMusicUnlocked = data.permissions.customMusicUnlocked;
                    if (typeof ALTA_CUSTOM_MUSIC !== 'undefined') ALTA_CUSTOM_MUSIC.syncVisibility();
                }
                serverTicketsList = serverTicketsList.filter(t => t && t.code !== ticket.code && t.ticketId !== ticket.ticketId);
            }

            async function confirmPerakTicket() {
                if (useInFlight) return false;
                const char = worldState && worldState.player;
                const myId = getMyId();
                if (!char || !myId) return false;
                const owned = activePerakTicket || getOwnedTickets().find(t => t.tier === 'PERAK');
                if (!owned) {
                    closePerakModal();
                    showToast('Tiket Perak sudah kedaluwarsa atau tidak tersedia.', true);
                    renderStatusBox();
                    return false;
                }

                const nameInp = document.getElementById('tp-name-input');
                const jobSel = document.getElementById('tp-job-select');
                const errEl = document.getElementById('tp-error');
                const btn = document.getElementById('tp-confirm-btn');
                const showErr = (msg) => {
                    if (errEl) {
                        errEl.textContent = msg;
                        errEl.classList.remove('hidden');
                    }
                    showToast(msg, true);
                };

                const newName = String(nameInp ? nameInp.value : '').trim().slice(0, 24);
                const newJob = String(jobSel ? jobSel.value : '').trim();
                if (!newName) return showErr('Nama karakter baru tidak boleh kosong.'), false;
                if (!JOBS[newJob]) return showErr('Pilihan Job tidak valid.'), false;
                const holder = typeof getExclusiveHolder === 'function' ? getExclusiveHolder(newJob) : null;
                if (Array.isArray(EXCLUSIVE_JOBS) && EXCLUSIVE_JOBS.includes(newJob) && holder && char.job !== newJob) {
                    return showErr(`Job ${newJob} sedang dipegang oleh ${holder}!`), false;
                }

                useInFlight = true;
                if (btn) btn.disabled = true;
                if (errEl) errEl.classList.add('hidden');
                try {
                    const data = await postRedeemToWorker(owned.code || owned.ticketId, myId);
                    const oldName = char.name;
                    const oldJob = char.job;
                    char.name = newName;
                    char.job = newJob;
                    if (Array.isArray(EXCLUSIVE_JOBS) && EXCLUSIVE_JOBS.includes(newJob) && Array.isArray(worldState.inhabitants)) {
                        worldState.inhabitants.forEach(npc => {
                            if (npc && npc.job === newJob) npc.job = 'Adventurer';
                        });
                    }
                    const st = computeStats(char);
                    char.hp = st.maxHp;
                    char.mp = st.maxMp;
                    char.exhausted = false;
                    applyServerTicketOutcome(char, data, owned);

                    closePerakModal();
                    const gTxt = (data.grantedGold > 0) ? ` & 🪙 +${formatNumber(data.grantedGold)} Gold` : '';
                    addLog(`[TIKET PERAK] ${oldName} (${oldJob}) → ${newName} (${newJob})${gTxt}! Tiket kembali ke Brankas Admin.`, 'system');
                    await persistTicketChange('Klaim Tiket Perak');
                    if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('unlock');
                    showToast(`🥈 Tiket Perak diklaim! Nama: ${newName} • Job: ${newJob}${gTxt}`);
                    renderStatusBox();
                    renderStatic();
                    renderCharsView();
                    if (typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.renderRankBadges();
                    return true;
                } catch (err) {
                    showErr((err && err.message) || 'Gagal memproses Tiket Perak.');
                    if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                    return false;
                } finally {
                    useInFlight = false;
                    if (btn) btn.disabled = false;
                    renderStatusBox();
                }
            }

            async function useTicket(codeOrTierRaw) {
                const raw = String(codeOrTierRaw || '').trim();
                if (!raw || useInFlight) return false;
                const char = worldState && worldState.player;
                const myId = getMyId();
                if (!char || !myId) {
                    showToast('Data karakter belum siap.', true);
                    return false;
                }
                const ownedList = getOwnedTickets();
                const owned = ownedList.find(t => t.code === raw || t.ticketId === raw || t.tier === raw.toUpperCase());
                if (!owned) {
                    showToast('Tiket tidak ditemukan, sudah kedaluwarsa, atau bukan milik akun ini.', true);
                    refresh({ force: true });
                    return false;
                }

                if (owned.tier === 'PERAK' && owned.rewardType !== 'vip_music') {
                    openPerakModal(owned);
                    return true;
                }

                useInFlight = true;
                renderStatusBox();
                try {
                    const data = await postRedeemToWorker(owned.code || owned.ticketId, myId);
                    applyServerTicketOutcome(char, data, owned);
                    if (owned.tier === 'EMAS' && owned.rewardType !== 'vip_music') {
                        const oldLv = Math.min(MAX_LEVEL, Math.max(1, parseInt(char.level, 10) || 1));
                        const newLv = Math.min(MAX_LEVEL, oldLv + 5);
                        let gainedSp = 0;
                        const isUniqueJob = Array.isArray(EXCLUSIVE_JOBS) && EXCLUSIVE_JOBS.includes(char.job);
                        for (let lv = oldLv + 1; lv <= newLv; lv++) {
                            gainedSp += getSpGainForLevel(lv) + (isUniqueJob ? getUniqueJobBonusSp() : 0);
                        }
                        char.level = newLv;
                        char.sp = Math.max(0, (parseInt(char.sp, 10) || 0) + gainedSp);
                        if (char.level >= MAX_LEVEL) char.exp = 0;

                        const curTop = Math.min(100, Math.max(1, parseInt(char.highestFloor, 10) || 1, parseInt(char.unlockedFloor, 10) || 1));
                        const nextTop = Math.min(100, curTop + 10);
                        const clearedSet = new Set(Array.isArray(char.clearedFloors) ? char.clearedFloors : []);
                        for (let f = 1; f < nextTop; f++) clearedSet.add(f);
                        char.clearedFloors = Array.from(clearedSet).filter(n => n >= 1 && n <= 100).sort((a, b) => a - b);
                        char.unlockedFloor = computeSequentialUnlockedFloor(char.clearedFloors);
                        char.highestFloor = Math.max(parseInt(char.highestFloor, 10) || 1, nextTop);
                        selectedFloor = Math.max(selectedFloor || 1, char.unlockedFloor);
                        const st = computeStats(char);
                        char.hp = st.maxHp;
                        char.mp = st.maxMp;
                        char.exhausted = false;
                        char.debuffs = [];
                        wasDungeonSealed = false;
                    }
                    if (owned.rewardData && Number(owned.rewardData.exp) > 0 && typeof grantExp === 'function') {
                        grantExp(char, Math.floor(Number(owned.rewardData.exp)));
                    }

                    const gTxt = (data.grantedGold > 0) ? `🪙 +${formatNumber(data.grantedGold)} Gold` : '';
                    const musTxt = (data.permissions && data.permissions.customMusicUnlocked) ? '🎵 VIP Musik MP3 Terbuka' : '';
                    const note = [gTxt, musTxt].filter(Boolean).join(' • ') || (RANK_META[owned.tier] || RANK_META.KAYU).label;
                    addLog(`[TIKET] ${char.name} mengklaim ${owned.code || owned.tier}: ${note}!`, 'system');
                    await persistTicketChange(`Klaim Tiket (${owned.tier})`);
                    if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('unlock');
                    showToast(`✓ Tiket ${owned.tier} diklaim! ${note}`);
                    renderStatusBox();
                    renderStatic();
                    if (typeof ALTA_ECOSYSTEM !== 'undefined') ALTA_ECOSYSTEM.renderRankBadges();
                    if (activeTab === 'dungeon') renderDungeonView();
                    if (activeTab === 'toko') renderTokoView();
                    return true;
                } catch (err) {
                    if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                    showToast((err && err.message) || `Gagal mengklaim Tiket ${owned.tier}.`, true);
                    return false;
                } finally {
                    useInFlight = false;
                    renderStatusBox();
                }
            }

            return {
                refresh,
                renderStatusBox,
                tickCountdown,
                useTicket,
                openPerakModal,
                closePerakModal,
                confirmPerakTicket,
                getOwnedTickets
            };
        })();

        function createDefaultBatuanState(nowMs = Date.now()) {
            return {
                activeStone: null,
                cooldowns: {},
                lastTickAt: nowMs
            };
        }

        function sanitizeBatuanState(rawBatuan, nowMs = Date.now()) {
            if (!rawBatuan || typeof rawBatuan !== 'object') return createDefaultBatuanState(nowMs);
            const validIds = STONE_BUFFS.map(s => s.id);
            const cooldowns = {};
            if (rawBatuan.cooldowns && typeof rawBatuan.cooldowns === 'object') {
                Object.keys(rawBatuan.cooldowns).forEach(k => {
                    if (validIds.includes(k)) {
                        const expAt = Number(rawBatuan.cooldowns[k]);
                        if (Number.isFinite(expAt) && expAt > nowMs) cooldowns[k] = expAt;
                    }
                });
            }
            let activeStone = null;
            if (rawBatuan.activeStone && typeof rawBatuan.activeStone === 'object' && validIds.includes(rawBatuan.activeStone.id)) {
                const defS = STONE_BUFFS.find(s => s.id === rawBatuan.activeStone.id);
                const startedAt = Number(rawBatuan.activeStone.startedAt) || nowMs;
                const maxMs = defS.durationSec * 1000;
                let remMs = Number(rawBatuan.activeStone.remainingMs);
                if (!Number.isFinite(remMs)) {
                    const expiresAt = Math.min(startedAt + maxMs, Number(rawBatuan.activeStone.expiresAt) || (startedAt + maxMs));
                    remMs = expiresAt - nowMs;
                    if (remMs <= 0 && defS.cooldownSec > 0) {
                        const cdEnd = expiresAt + (defS.cooldownSec * 1000);
                        if (cdEnd > nowMs) {
                            cooldowns[defS.id] = Math.max(cooldowns[defS.id] || 0, cdEnd);
                        }
                    }
                }
                const clampedRem = Math.max(0, Math.min(maxMs, remMs));
                if (clampedRem > 0) {
                    activeStone = {
                        id: rawBatuan.activeStone.id,
                        startedAt,
                        remainingMs: clampedRem
                    };
                }
            }
            return {
                activeStone,
                cooldowns,
                lastTickAt: Number(rawBatuan.lastTickAt) || nowMs
            };
        }

        function createDefaultBantuanState(nowMs = Date.now()) {
            return {
                dateKey: getTodayDateKey(nowMs),
                usedTodayIds: [],
                activeBuff: null,      // kompatibilitas save lama (elemen pertama activeBuffs)
                activeBuffs: [],       // array { id, startedAt, remainingMs } -> dapat ditumpuk bersamaan
                cooldownMs: 0,         // kompatibilitas save lama (tidak lagi memblokir buff lain)
                cooldowns: {},         // CD per-buff { [id]: remainingMs } (berjalan di Lobby & Ingame)
                lastTickAt: nowMs
            };
        }

        function createDefaultAudioState() {
            return { muted: false, volume: 0.7, ambientEnabled: true };
        }
        function createDefaultTelemetryState() {
            return {
                normalDmg: 0, critDmg: 0, skillDmg: 0, mpSpent: 0,
                wavesFought: 0, totalHits: 0, totalCrits: 0,
                dmgTaken: 0, dmgMitigated: 0, hpHealed: 0
            };
        }
        function getBlackMarketRotationKey(nowMs = Date.now()) {
            const d = new Date(nowMs);
            const q = Math.floor(d.getHours() / 6);
            return `${getTodayDateKey(nowMs)}-Q${q}`;
        }
        function createDefaultBlackMarketState(nowMs = Date.now()) {
            return { rotationKey: getBlackMarketRotationKey(nowMs), boughtCounts: {} };
        }

        /* Showroom Auto Lot dihapus total — digantikan oleh Kuis Berjenjang & Ekonomi Tertutup 1:1 */

        function createDefaultState() {
            const now = Date.now();
            const defaultJob = 'Warrior';
            const st = computeStats({
                job: defaultJob,
                level: 1,
                alloc: { atk: 0, def: 0, agi: 0, int: 0, vit: 0, luk: 0 },
                skills: [
                    { id: 101, name: 'Pernapasan Mana Oksigen', tier: 'Skill', type: 'Pasif', passiveStat: 'mpRegen', passiveVal: 1 },
                    { id: 102, name: 'Tebasan Elemen', tier: 'Skill', type: 'Aktif', effectKind: 'dmg_phys', mp: 20 }
                ],
                hp: 9999,
                mp: 9999,
                exhausted: false,
                debuffs: []
            });

            const initMonthKey = getCurrentMonthKey(now);
            return {
                schemaVersion: SAVE_SCHEMA,
                memoryVersion: MEMORY_SYSTEM_VERSION,
                accountId: generateAltaAccountId(),
                seasonNumber: 1,
                seasonKey: initMonthKey,
                prevLevel: null,
                prevFloor: null,
                prevLegacyEarned: 0,
                seasonRecapDismissedKey: initMonthKey,
                locked: false,
                lockedAt: null,
                lastAiPulseAt: now,
                autoWaveTactics: { autoPotion: false, autoElemSkill: false },
                audio: createDefaultAudioState(),
                telemetry: createDefaultTelemetryState(),
                blackMarket: createDefaultBlackMarketState(now),
                checkpoint: null,
                bantuan: createDefaultBantuanState(now),
                batuan: createDefaultBatuanState(now),
                scrollBuff: { activeBuffs: [], lastTickAt: now },
                dailyLogin: createDefaultDailyLoginState(),
                event: createDefaultEventState(now),
                redeemedHashes: [],
                helpRedeemedLocks: [],
                altaChainSeal: null,
                altaSocial: {
                    claimedTxIds: [],
                    claimedGiftIds: [],
                    claimedBuffActionIds: [],
                    notifiedAdminBuffIds: [],
                    updatedAt: now
                },
                adminBuffs: [],
                seasonEpoch: 1,
                quizCurrentLevel: 1,
                solvedQuizIds: [],
                cheatFlagged: false,
                stateRevision: 0,
                player: {
                    name: 'Atl',
                    age: '17 Tahun',
                    title: 'Pendatang Baru',
                    job: defaultJob,
                    element: 'Api',
                    level: 1,
                    exp: 0,
                    sp: 10,
                    alloc: { atk: 0, def: 0, agi: 0, int: 0, vit: 0, luk: 0 },
                    hp: st.maxHp,
                    mp: st.maxMp,
                    exhausted: false,
                    mpAccumMs: 0,
                    hpAccumMs: 0,
                    lastTickAt: now,
                    unlockedFloor: 1,
                    highestFloor: 1,
                    overdriveStreak: 0,
                    gold: 0,
                    rankTier: 'F',
                    rankStars: 0,
                    shopDiscount1x: 0,
                    potions: { hp: 0, mp: 0, o2: 0, elixir: 0 },
                    consumables: {},
                    items: [],
                    equip: { weapon: null, artifact: null },
                    sealed: 0, o2Turns: 0, fused: {}, aetherMutations: {}, titles: [], stats: { uniqueKills: 0, goldSpent: 0 }, bounty: null, coat: null,
                    materials: { elemShards: 0, appraisalLock: 0 },
                    appraisalLockNext: false,
                    appraisalLockTarget: 'combat',
                    skillComboSlots: [],
                    buildPresets: [null, null, null],
                    legacyMarks: 0,
                    legacyOwned: [],
                    activeCosmetic: null,
                    clearedFloors: [],
                    floorWaves: {},
                    uniqueGoldClaimedFloors: [],
                    sparringClaimed: [],
                    apexTrialEnabled: false,
                    customMusicUnlocked: false,
                    debuffs: [],
                    skills: [
                        { id: 101, name: 'Pernapasan Mana Oksigen', tier: 'Skill', type: 'Pasif', passiveStat: 'mpRegen', passiveVal: 1 },
                        { id: 102, name: 'Tebasan Elemen', tier: 'Skill', type: 'Aktif', effectKind: 'dmg_phys', mp: 20 }
                    ]
                },
                inhabitants: [
                    { name: 'Alden', job: 'Hero', level: 42, element: 'Cahaya', title: 'Pedang Fajar Alta', guildRank: 'S' },
                    { name: 'Selene', job: 'Saint', level: 39, element: 'Air', title: 'Perawan Suci Katedral', guildRank: 'S' },
                    { name: 'Malakor', job: 'Raja Iblis', level: 48, element: 'Gelap', title: 'Penguasa Kastil Abyss', guildRank: 'SS (Ancaman)' }
                ],
                activeBattle: null,
                logs: [
                    { time: formatClock(now), tag: 'ai', text: '[OTAK AI v13.0] Mesin keputusan lokal & telemetri aktif: Resonansi 8 Elemen, Rantai Sinergi Skill, Overdrive, Anomali Medan, serta Memori Sistem v13 siap dijalankan.' }
                ]
            };
        }

        function sanitizeState(raw) {
            const def = createDefaultState();
            if (!raw || typeof raw !== 'object') return def;

            const pRaw = (raw.player && typeof raw.player === 'object') ? raw.player : {};
            const validJob = (typeof pRaw.job === 'string' && pRaw.job.trim() && (JOBS[pRaw.job] || pRaw.job.trim().length <= 36)) ? pRaw.job.trim() : 'Warrior';
            const validEl = (ELEMENT_ORDER.includes(pRaw.element) && ELEMENTS[pRaw.element]) ? pRaw.element : 'Api';

            const cleanAlloc = { atk: 0, def: 0, agi: 0, int: 0, vit: 0, luk: 0 };
            if (pRaw.alloc && typeof pRaw.alloc === 'object') {
                STAT_KEYS.forEach(k => {
                    cleanAlloc[k] = Math.max(0, parseInt(pRaw.alloc[k], 10) || 0);
                });
            }

            const cleanSkills = Array.isArray(pRaw.skills)
                ? pRaw.skills.filter(s => s && typeof s === 'object' && s.name).map((s, idx) => {
                    const normalizedSkillName = String(s.name).replace(/\bATLA\b/g, 'ALTA');
                    const catalogMatch = (s.catalogId && SKILL_CATALOG.find(k => k.id === s.catalogId))
                        || ((s.tierCode || /^Tier [IV]+$/.test(String(s.tier || ''))) ? SKILL_CATALOG.find(k => k.code && (k.name === s.name || k.name === normalizedSkillName)) : null);
                    const allValidTiers = ['Skill', 'Unique Skill', 'Ultimate Skill', 'Tier I', 'Tier II', 'Tier III', 'Tier IV', 'Tier V', 'Klasik'];
                    const validTier = catalogMatch ? catalogMatch.tier : (allValidTiers.includes(s.tier) ? s.tier : 'Skill');
                    const validType = catalogMatch ? catalogMatch.type : (s.type === 'Pasif' ? 'Pasif' : 'Aktif');
                    const isNewTierSkill = Boolean(catalogMatch && (catalogMatch.code || catalogMatch.id)) || Boolean(s.tierCode) || /^Tier [IV]+$/.test(validTier) || validTier === 'Klasik';
                    const baseOut = {
                        id: s.id || (Date.now() + idx),
                        name: catalogMatch ? catalogMatch.name : normalizedSkillName,
                        tier: validTier,
                        type: validType,
                        effectKind: catalogMatch ? (catalogMatch.effectKind || 'dmg_phys') : (['dmg_phys', 'dmg_mag', 'heal', 'buff'].includes(s.effectKind) ? s.effectKind : 'dmg_phys'),
                        mp: validType === 'Pasif'
                            ? 0
                            : (catalogMatch
                                ? Math.max(0, parseInt(catalogMatch.mp, 10) || 0)
                                : (isNewTierSkill
                                    ? Math.max(0, parseInt(s.mp, 10) || 0)
                                    : enforceSkillMpByTier(validTier, s.mp))),
                        passiveStat: (catalogMatch && catalogMatch.passiveStat) || s.passiveStat || 'mpRegen',
                        passiveVal: Math.max(1, parseInt((catalogMatch && catalogMatch.passiveVal != null) ? catalogMatch.passiveVal : s.passiveVal, 10) || 1)
                    };
                    if (catalogMatch && (catalogMatch.code || catalogMatch.id)) {
                        baseOut.catalogId = catalogMatch.id;
                        if (catalogMatch.tierCode) baseOut.tierCode = catalogMatch.tierCode;
                        if (catalogMatch.skillKind) baseOut.skillKind = catalogMatch.skillKind;
                        baseOut.cdSec = catalogMatch.cdSec || 0;
                        if (catalogMatch.meta) baseOut.meta = catalogMatch.meta;
                        if (catalogMatch.stats && typeof catalogMatch.stats === 'object') baseOut.stats = JSON.parse(JSON.stringify(catalogMatch.stats));
                        if (catalogMatch.spec) baseOut.spec = JSON.parse(JSON.stringify(catalogMatch.spec));
                        baseOut.desc = catalogMatch.desc || '';
                    } else if (s.catalogId || s.tierCode || s.spec || s.stats) {
                        if (s.catalogId) baseOut.catalogId = String(s.catalogId);
                        if (s.tierCode) baseOut.tierCode = String(s.tierCode);
                        if (s.skillKind) baseOut.skillKind = String(s.skillKind);
                        if (Number.isFinite(Number(s.cdSec))) baseOut.cdSec = Math.max(0, Number(s.cdSec));
                        if (s.meta) baseOut.meta = String(s.meta);
                        if (s.stats && typeof s.stats === 'object') baseOut.stats = JSON.parse(JSON.stringify(s.stats));
                        if (s.spec && typeof s.spec === 'object') baseOut.spec = JSON.parse(JSON.stringify(s.spec));
                        if (s.desc) baseOut.desc = String(s.desc);
                    }
                    return baseOut;
                })
                : def.player.skills;

            const cleanDebuffs = Array.isArray(pRaw.debuffs)
                ? pRaw.debuffs
                    .filter(d => d && typeof d === 'object' && Number(d.turns) > 0)
                    .map(d => ({ ...d, turns: Math.max(1, parseInt(d.turns, 10) || 1) }))
                : [];

            const clearedFloors = Array.isArray(pRaw.clearedFloors)
                ? Array.from(new Set(pRaw.clearedFloors.map(n => parseInt(n, 10)).filter(n => n >= 1 && n <= 100))).sort((a, b) => a - b)
                : [];

            const derivedUnlocked = computeSequentialUnlockedFloor(clearedFloors);

            const floorWaves = {};
            if (pRaw.floorWaves && typeof pRaw.floorWaves === 'object') {
                Object.keys(pRaw.floorWaves).forEach(k => {
                    const fNum = parseInt(k, 10);
                    const wNum = parseInt(pRaw.floorWaves[k], 10);
                    if (fNum >= 1 && fNum <= 100 && wNum >= 1) {
                        floorWaves[fNum] = Math.min(wNum, WAVES_PER_FLOOR);
                    }
                });
            }

            const levelVal = Math.min(MAX_LEVEL, Math.max(1, parseInt(pRaw.level, 10) || 1));

            const gearSanitized = sanitizeGear(pRaw);
            const activeSkillIds = new Set(cleanSkills.filter(s => s.type === 'Aktif').map(s => String(s.id)));
            const cleanComboSlots = Array.isArray(pRaw.skillComboSlots)
                ? Array.from(new Set(pRaw.skillComboSlots.map(id => String(id)).filter(id => activeSkillIds.has(id)))).slice(0, 3)
                : [];
            const cleanPresets = [0, 1, 2].map(idx => {
                const pr = Array.isArray(pRaw.buildPresets) ? pRaw.buildPresets[idx] : null;
                if (!pr || typeof pr !== 'object') return null;
                const prItems = gearSanitized.items;
                const w = pr.weapon && prItems.includes(pr.weapon) ? pr.weapon : null;
                const a = pr.artifact && prItems.includes(pr.artifact) ? pr.artifact : null;
                const cs = Array.isArray(pr.comboSlots)
                    ? Array.from(new Set(pr.comboSlots.map(id => String(id)).filter(id => activeSkillIds.has(id)))).slice(0, 3)
                    : [];
                return {
                    name: typeof pr.name === 'string' && pr.name.trim() ? pr.name.trim().slice(0, 20) : `Build ${idx + 1}`,
                    weapon: w,
                    artifact: a,
                    comboSlots: cs
                };
            });
            const validLegacyIds = LEGACY_SHOP_ITEMS.filter(x => x.kind === 'cosmetic').map(x => x.id);
            const legacyOwned = Array.isArray(pRaw.legacyOwned)
                ? Array.from(new Set(pRaw.legacyOwned.filter(id => typeof id === 'string' && id.trim().length > 0)))
                : [];
            const activeCosmetic = (pRaw.activeCosmetic && legacyOwned.includes(pRaw.activeCosmetic)) ? pRaw.activeCosmetic : null;
            const highestFloor = Math.min(100, Math.max(derivedUnlocked, parseInt(pRaw.highestFloor, 10) || 1, ...(clearedFloors.length ? clearedFloors : [1])));

            const player = {
                name: typeof pRaw.name === 'string' ? pRaw.name : 'Atl',
                age: typeof pRaw.age === 'string' ? pRaw.age : '17 Tahun',
                title: typeof pRaw.title === 'string' ? pRaw.title : 'Pendatang Baru',
                avatar: typeof pRaw.avatar === 'string' && pRaw.avatar.trim() ? pRaw.avatar.trim().slice(0, 16) : '⚔️',
                activeSkinId: typeof pRaw.activeSkinId === 'string' ? pRaw.activeSkinId.trim() : '',
                unlockedSkins: Array.isArray(pRaw.unlockedSkins) ? Array.from(new Set(pRaw.unlockedSkins.filter(x => typeof x === 'string' && x.trim()))) : [],
                job: validJob,
                element: validEl,
                level: levelVal,
                exp: levelVal >= MAX_LEVEL ? 0 : Math.max(0, parseInt(pRaw.exp, 10) || 0),
                sp: Number.isFinite(parseInt(pRaw.sp, 10)) ? Math.max(0, parseInt(pRaw.sp, 10)) : (raw.locked ? 0 : 10),
                alloc: cleanAlloc,
                hp: Number.isFinite(Number(pRaw.hp)) ? Math.max(0, Math.round(Number(pRaw.hp))) : 120,
                mp: Number.isFinite(Number(pRaw.mp)) ? Math.max(0, Number(Number(pRaw.mp).toFixed(2))) : 80,
                exhausted: Boolean(pRaw.exhausted),
                mpAccumMs: Math.max(0, Number(pRaw.mpAccumMs) || 0),
                hpAccumMs: Number.isFinite(Number(pRaw.hpAccumMs)) ? Math.max(0, Number(pRaw.hpAccumMs)) : 0,
                lastTickAt: Number(pRaw.lastTickAt) || Date.now(),
                unlockedFloor: derivedUnlocked,
                highestFloor,
                overdriveStreak: Math.max(0, parseInt(pRaw.overdriveStreak, 10) || 0),
                gold: Math.min(GOLD_CAP, Math.max(0, parseInt(pRaw.gold, 10) || 0)),
                rankTier: String(pRaw.rankTier || 'F').trim().toUpperCase() || 'F',
                rankStars: Math.max(0, parseInt(pRaw.rankStars, 10) || 0),
                shopDiscount1x: ([20, 50, 100].includes(Number(pRaw.shopDiscount1x)) ? Number(pRaw.shopDiscount1x) : 0),
                ...gearSanitized,
                skillComboSlots: cleanComboSlots,
                buildPresets: cleanPresets,
                legacyMarks: Math.max(0, parseInt(pRaw.legacyMarks, 10) || 0),
                legacyOwned,
                activeCosmetic,
                potions: (() => {
                    const ptRaw = (pRaw.potions && typeof pRaw.potions === 'object') ? pRaw.potions : {};
                    const outPots = {};
                    ['hp', 'mp', 'o2', 'elixir'].forEach(k => {
                        outPots[k] = Math.min(POTION_CAP, Math.max(0, parseInt(ptRaw[k], 10) || 0));
                    });
                    Object.keys(ptRaw).forEach(k => {
                        if (!outPots.hasOwnProperty(k)) {
                            const val = Math.min(POTION_CAP, Math.max(0, parseInt(ptRaw[k], 10) || 0));
                            if (val > 0) outPots[k] = val;
                        }
                    });
                    return outPots;
                })(),
                clearedFloors,
                floorWaves,
                uniqueGoldClaimedFloors: Array.isArray(pRaw.uniqueGoldClaimedFloors)
                    ? Array.from(new Set(pRaw.uniqueGoldClaimedFloors.map(n => parseInt(n, 10)).filter(n => n >= 20 && n <= 100))).sort((a, b) => a - b)
                    : [],
                sparringClaimed: Array.isArray(pRaw.sparringClaimed)
                    ? Array.from(new Set(pRaw.sparringClaimed.filter(id => SPARRING_OPPONENTS.some(o => o.id === id))))
                    : [],
                apexTrialEnabled: Boolean(pRaw.apexTrialEnabled) && clearedFloors.includes(100),
                customMusicUnlocked: Boolean(pRaw.customMusicUnlocked),
                debuffs: cleanDebuffs,
                skills: cleanSkills
            };

            const rawInhabitants = Array.isArray(raw.inhabitants)
                ? raw.inhabitants
                    .filter(n => n && typeof n === 'object' && typeof n.name === 'string' && n.name.trim())
                    .map(n => ({
                        name: n.name,
                        job: JOBS[n.job] ? n.job : 'Adventurer',
                        level: Math.min(MAX_LEVEL, Math.max(1, parseInt(n.level, 10) || 1)),
                        element: (ELEMENT_ORDER.includes(n.element) && ELEMENTS[n.element]) ? n.element : 'Api',
                        title: typeof n.title === 'string' ? n.title : 'Penghuni Alta',
                        guildRank: typeof n.guildRank === 'string' ? n.guildRank : computeGuildRank(n.level)
                    }))
                : [];
            const inhabitants = rawInhabitants.length > 0 ? rawInhabitants : def.inhabitants;

            if (EXCLUSIVE_JOBS.includes(player.job)) {
                inhabitants.forEach(npc => {
                    if (npc.job === player.job) npc.job = 'Adventurer';
                });
            }

            const bRaw = (raw.bantuan && typeof raw.bantuan === 'object') ? raw.bantuan : createDefaultBantuanState();
            const validBuffIds = BANTUAN_BUFFS.map(b => b.id);
            const usedTodayIds = Array.from(new Set(
                (Array.isArray(bRaw.usedTodayIds) ? bRaw.usedTodayIds : []).filter(id => validBuffIds.includes(id))
            )).slice(0, DAILY_BUFF_LIMIT + 1);

            const activeBuffs = [];
            const seenActiveIds = new Set();
            const rawActiveList = Array.isArray(bRaw.activeBuffs)
                ? bRaw.activeBuffs
                : (bRaw.activeBuff ? [bRaw.activeBuff] : []);
            rawActiveList.forEach(item => {
                if (!item || typeof item !== 'object' || !validBuffIds.includes(item.id) || seenActiveIds.has(item.id)) return;
                const defB = BANTUAN_BUFFS.find(b => b.id === item.id);
                const maxMs = defB ? defB.durationSec * 1000 : 0;
                let remMs = Number(item.remainingMs);
                if (!Number.isFinite(remMs)) {
                    remMs = Math.max(0, (Number(item.expiresAt) || 0) - Date.now());
                }
                const clampedRem = Math.max(0, Math.min(maxMs, remMs));
                if (clampedRem > 0) {
                    seenActiveIds.add(item.id);
                    activeBuffs.push({
                        id: item.id,
                        startedAt: Number(item.startedAt) || Date.now(),
                        remainingMs: clampedRem
                    });
                }
            });

            const cooldowns = {};
            if (bRaw.cooldowns && typeof bRaw.cooldowns === 'object') {
                Object.keys(bRaw.cooldowns).forEach(k => {
                    if (validBuffIds.includes(k)) {
                        const v = Number(bRaw.cooldowns[k]);
                        if (Number.isFinite(v) && v > 0) cooldowns[k] = v;
                    }
                });
            } else if (Number.isFinite(Number(bRaw.cooldownMs)) && Number(bRaw.cooldownMs) > 0 && activeBuffs.length > 0) {
                // Migrasi save lama: pindahkan CD lama hanya ke buff yang sedang aktif agar buff lain bebas ditumpuk
                cooldowns[activeBuffs[0].id] = Number(bRaw.cooldownMs);
            }

            const bantuan = {
                dateKey: typeof bRaw.dateKey === 'string' ? bRaw.dateKey : getTodayDateKey(),
                usedTodayIds,
                activeBuff: activeBuffs[0] || null,
                activeBuffs,
                cooldownMs: 0,
                cooldowns,
                lastTickAt: Number(bRaw.lastTickAt) || Date.now()
            };

            const batuan = sanitizeBatuanState(raw.batuan, Date.now());
            const dailyLogin = sanitizeDailyLoginState(raw.dailyLogin);
            const event = sanitizeEventState(raw.event, Date.now());

            const logs = Array.isArray(raw.logs)
                ? raw.logs.slice(0, 300).filter(l => l && typeof l === 'object').map(l => ({
                    time: l.time || formatClock(Date.now()),
                    tag: l.tag || (String(l.text || '').includes('[OTAK AI]') || String(l.text || '').includes('[BANTUAN]') ? 'ai' : (String(l.text || '').includes('Lantai') || String(l.text || '').includes('Gelombang') || String(l.text || '').includes('menyerang') || String(l.text || '').includes('KO DARURAT') ? 'combat' : 'system')),
                    text: String(l.text || '')
                }))
                : def.logs;

            let validBattle = null;
            if (raw.activeBattle && typeof raw.activeBattle === 'object' && !raw.activeBattle.finished && raw.activeBattle.monster && typeof raw.activeBattle.monster === 'object') {
                const ab = raw.activeBattle;
                const mRaw = ab.monster;
                const bFloor = Math.min(100, Math.max(1, parseInt(ab.floor, 10) || parseInt(mRaw.floor, 10) || 1));
                const bWave = Math.min(WAVES_PER_FLOOR, Math.max(1, parseInt(ab.wave, 10) || parseInt(mRaw.wave, 10) || 1));
                const mEl = (ELEMENT_ORDER.includes(mRaw.element) && ELEMENTS[mRaw.element]) ? mRaw.element : 'Api';
                const cleanMonster = {
                    ...mRaw,
                    floor: bFloor,
                    wave: bWave,
                    element: mEl,
                    affix: UNIQUE_AFFIXES.some(a => a.id === mRaw.affix) ? mRaw.affix : null,
                    level: Math.max(1, parseInt(mRaw.level, 10) || bFloor),
                    maxHp: Math.max(1, Math.round(Number(mRaw.maxHp) || 24)),
                    hp: Math.max(0, Math.round(Number(mRaw.hp) || 1)),
                    maxMp: Math.max(1, Math.round(Number(mRaw.maxMp) || 25)),
                    mp: Math.max(0, Math.round(Number(mRaw.mp) || 0)),
                    atk: Math.max(1, Math.round(Number(mRaw.atk) || 6)),
                    def: Math.max(0, Math.round(Number(mRaw.def) || 3)),
                    agi: Math.max(1, Math.round(Number(mRaw.agi) || 6)),
                    expReward: Math.max(1, parseInt(mRaw.expReward, 10) || bFloor)
                };
                const aiRaw = (ab.aiState && typeof ab.aiState === 'object') ? ab.aiState : {};
                const pPatRaw = (aiRaw.playerPattern && typeof aiRaw.playerPattern === 'object') ? aiRaw.playerPattern : {};
                const cleanAiState = {
                    consecutiveDefends: Math.max(0, parseInt(aiRaw.consecutiveDefends, 10) || 0),
                    hitByWeaknessCount: Math.max(0, parseInt(aiRaw.hitByWeaknessCount, 10) || 0),
                    playerPattern: {
                        attacks: Math.max(0, parseInt(pPatRaw.attacks, 10) || 0),
                        skills: Math.max(0, parseInt(pPatRaw.skills, 10) || 0),
                        defends: Math.max(0, parseInt(pPatRaw.defends, 10) || 0),
                        lastAction: typeof pPatRaw.lastAction === 'string' ? pPatRaw.lastAction : 'none'
                    },
                    enraged: Boolean(aiRaw.enraged),
                    chargingHeavy: Boolean(aiRaw.chargingHeavy),
                    nextIntentType: typeof aiRaw.nextIntentType === 'string' ? aiRaw.nextIntentType : 'normal',
                    nextIntentText: typeof aiRaw.nextIntentText === 'string' ? aiRaw.nextIntentText : 'Mengamati celah pertahananmu...'
                };
                const edRaw = (ab.enemyDebuffs && typeof ab.enemyDebuffs === 'object') ? ab.enemyDebuffs : {};
                const retakTurns = Math.max(0, parseInt(edRaw.retakTurns, 10) || 0);
                const burnTurns = Math.max(0, parseInt(edRaw.burnTurns, 10) || 0);
                const burnPower = Math.max(0, Number(edRaw.burnPower) || 0);
                const poisonTurns = Math.max(0, parseInt(edRaw.poisonTurns, 10) || 0);
                const poisonPower = Math.max(0, Number(edRaw.poisonPower) || 0);
                const slowTurns = Math.max(0, parseInt(edRaw.slowTurns, 10) || 0);
                const stunTurns = Math.max(0, parseInt(edRaw.stunTurns, 10) || 0);
                const defBreakTurns = Math.max(0, parseInt(edRaw.defBreakTurns, 10) || 0);
                const defBreakPct = Math.max(0, Math.min(0.8, Number(edRaw.defBreakPct) || 0));
                const enemyDebuffs = (retakTurns || burnTurns || poisonTurns || slowTurns || stunTurns || defBreakTurns)
                    ? { retakTurns, burnTurns, burnPower, poisonTurns, poisonPower, slowTurns, stunTurns, defBreakTurns, defBreakPct }
                    : null;
                const cleanSkillCds = {};
                if (ab.skillCds && typeof ab.skillCds === 'object') {
                    Object.keys(ab.skillCds).forEach(k => {
                        const v = ab.skillCds[k];
                        if (v && typeof v === 'object' && Number(v.remMs) > 0) {
                            cleanSkillCds[k] = { remMs: Math.max(0, Number(v.remMs)), lastAt: Number(v.lastAt) || Date.now() };
                        }
                    });
                }
                const cleanCombatBuffs = Array.isArray(ab.combatBuffs)
                    ? ab.combatBuffs.filter(x => x && typeof x === 'object' && Number(x.turns) > 0 && x.spec).map(x => ({
                        key: String(x.key || x.name || 'buff'),
                        name: String(x.name || 'Buff Skill'),
                        turns: Math.max(1, parseInt(x.turns, 10) || 1),
                        spec: JSON.parse(JSON.stringify(x.spec))
                    }))
                    : [];
                validBattle = {
                    floor: bFloor,
                    wave: bWave,
                    monster: cleanMonster,
                    defending: Boolean(ab.defending),
                    finished: false,
                    rescueUsed: Boolean(ab.rescueUsed),
                    ironWillUsed: Boolean(ab.ironWillUsed),
                    artifactReviveUsed: Boolean(ab.artifactReviveUsed),
                    hitStreak: Math.max(0, parseInt(ab.hitStreak, 10) || 0),
                    shieldHp: Math.max(0, Math.round(Number(ab.shieldHp) || 0)),
                    shieldTurns: Math.max(0, parseInt(ab.shieldTurns, 10) || 0),
                    invulnTurns: Math.max(0, parseInt(ab.invulnTurns, 10) || 0),
                    skillCds: cleanSkillCds,
                    combatBuffs: cleanCombatBuffs,
                    autoPotionUsedThisTurn: Boolean(ab.autoPotionUsedThisTurn),
                    jobCd: Math.max(0, parseInt(ab.jobCd, 10) || 0),
                    enemyDebuffs,
                    aiState: cleanAiState,
                    battleLogs: Array.isArray(ab.battleLogs)
                        ? ab.battleLogs.filter(x => x && typeof x === 'object').map(x => ({ text: String(x.text || ''), tone: String(x.tone || 'text-slate-200') })).slice(-50)
                        : []
                };
            }

            const twRaw = (raw.autoWaveTactics && typeof raw.autoWaveTactics === 'object') ? raw.autoWaveTactics : {};
            const autoWaveTactics = {
                autoPotion: Boolean(twRaw.autoPotion),
                autoElemSkill: Boolean(twRaw.autoElemSkill)
            };

            const curMonthKey = getCurrentMonthKey();
            const hasValidSeasonKey = isValidMonthKey(raw.seasonKey);
            const seasonNumber = hasValidSeasonKey
                ? Math.max(1, parseInt(raw.seasonNumber, 10) || 1)
                : 1;
            const seasonKey = hasValidSeasonKey ? raw.seasonKey : curMonthKey;
            const parsedPrevLv = parseInt(raw.prevLevel, 10);
            const parsedPrevFl = parseInt(raw.prevFloor, 10);
            const prevLevel = (hasValidSeasonKey && Number.isFinite(parsedPrevLv) && parsedPrevLv >= 1)
                ? Math.min(MAX_LEVEL, parsedPrevLv)
                : null;
            const prevFloor = (hasValidSeasonKey && Number.isFinite(parsedPrevFl) && parsedPrevFl >= 1)
                ? Math.min(100, parsedPrevFl)
                : null;
            const seasonRecapDismissedKey = hasValidSeasonKey
                ? (typeof raw.seasonRecapDismissedKey === 'string' ? raw.seasonRecapDismissedKey : '')
                : curMonthKey;

            const aRaw = (raw.audio && typeof raw.audio === 'object') ? raw.audio : {};
            const audio = {
                muted: Boolean(aRaw.muted),
                volume: Number.isFinite(Number(aRaw.volume)) ? Math.max(0, Math.min(1, Number(aRaw.volume))) : 0.7,
                ambientEnabled: aRaw.ambientEnabled === undefined ? true : Boolean(aRaw.ambientEnabled)
            };
            const tRaw = (raw.telemetry && typeof raw.telemetry === 'object') ? raw.telemetry : {};
            const tNum = (k) => Math.max(0, Math.round(Number(tRaw[k]) || 0));
            const telemetry = {
                normalDmg: tNum('normalDmg'),
                critDmg: tNum('critDmg'),
                skillDmg: tNum('skillDmg'),
                mpSpent: tNum('mpSpent'),
                wavesFought: tNum('wavesFought'),
                totalHits: tNum('totalHits'),
                totalCrits: tNum('totalCrits'),
                dmgTaken: tNum('dmgTaken'),
                dmgMitigated: tNum('dmgMitigated'),
                hpHealed: tNum('hpHealed')
            };
            const curRotKey = getBlackMarketRotationKey();
            const bmRaw = (raw.blackMarket && typeof raw.blackMarket === 'object') ? raw.blackMarket : {};
            const bmRotKey = typeof bmRaw.rotationKey === 'string' && bmRaw.rotationKey ? bmRaw.rotationKey : curRotKey;
            const bmCounts = {};
            if (bmRotKey === curRotKey && bmRaw.boughtCounts && typeof bmRaw.boughtCounts === 'object') {
                Object.keys(bmRaw.boughtCounts).forEach(k => {
                    if (typeof k === 'string' && k.trim().length > 0) {
                        bmCounts[k] = Math.max(0, parseInt(bmRaw.boughtCounts[k], 10) || 0);
                    }
                });
            }
            const blackMarket = { rotationKey: bmRotKey === curRotKey ? bmRotKey : curRotKey, boughtCounts: bmCounts };
            const cpRaw = (raw.checkpoint && typeof raw.checkpoint === 'object' && raw.checkpoint.floor) ? raw.checkpoint : null;
            const checkpoint = cpRaw ? {
                floor: Math.min(100, Math.max(1, parseInt(cpRaw.floor, 10) || 1)),
                wave: Math.min(WAVES_PER_FLOOR, Math.max(1, parseInt(cpRaw.wave, 10) || 1)),
                apexTrialEnabled: Boolean(cpRaw.apexTrialEnabled),
                reason: String(cpRaw.reason || 'Pra-Boss'),
                savedAt: Number(cpRaw.savedAt) || Date.now()
            } : null;

            const sbRaw = (raw.scrollBuff && typeof raw.scrollBuff === 'object') ? raw.scrollBuff : {};
            const validScrollIds = EXCLUSIVE_SCROLL_CATALOG.map(s => s.id);
            const cleanScrollActive = [];
            const seenScrollIds = new Set();
            (Array.isArray(sbRaw.activeBuffs) ? sbRaw.activeBuffs : []).forEach(entry => {
                if (!entry || typeof entry !== 'object' || !entry.id || seenScrollIds.has(entry.id)) return;
                const scDef = EXCLUSIVE_SCROLL_CATALOG.find(s => s.id === entry.id);
                const maxMs = scDef ? scDef.durationMs : 600000;
                const remMs = Math.max(0, Math.min(maxMs, Number(entry.remainingMs) || 0));
                if (remMs > 0) {
                    seenScrollIds.add(entry.id);
                    cleanScrollActive.push({
                        id: entry.id,
                        startedAt: Number(entry.startedAt) || Date.now(),
                        remainingMs: remMs
                    });
                }
            });
            const scrollBuff = {
                activeBuffs: cleanScrollActive,
                lastTickAt: Number(sbRaw.lastTickAt) || Date.now()
            };

            const acsRaw = (raw.altaChainSeal && typeof raw.altaChainSeal === 'object' && !Array.isArray(raw.altaChainSeal)) ? raw.altaChainSeal : null;
            const altaChainSeal = (acsRaw && typeof acsRaw.merkleRoot === 'string' && typeof acsRaw.blockHash === 'string' && typeof acsRaw.hmacSignature === 'string')
                ? {
                    version: Number(acsRaw.version) || 1,
                    txCount: Math.max(1, parseInt(acsRaw.txCount, 10) || 1),
                    prevBlockHash: String(acsRaw.prevBlockHash || 'GENESIS_ALTA_V13'),
                    userHash: String(acsRaw.userHash || ''),
                    goldHash: String(acsRaw.goldHash || ''),
                    uangHash: String(acsRaw.uangHash || ''),
                    itemHash: String(acsRaw.itemHash || ''),
                    merkleRoot: String(acsRaw.merkleRoot),
                    blockHash: String(acsRaw.blockHash),
                    hmacSignature: String(acsRaw.hmacSignature),
                    timestamp: Number(acsRaw.timestamp) || 0,
                    lastPillar: String(acsRaw.lastPillar || 'state'),
                    lastReason: String(acsRaw.lastReason || '')
                }
                : null;

            const asRaw = (raw.altaSocial && typeof raw.altaSocial === 'object' && !Array.isArray(raw.altaSocial)) ? raw.altaSocial : {};
            const cleanIdArr = (arr) => Array.isArray(arr)
                ? Array.from(new Set(arr.filter(x => typeof x === 'string' && x.trim().length > 0).map(x => x.trim()))).slice(-250)
                : [];
            const altaSocial = {
                claimedTxIds: cleanIdArr(asRaw.claimedTxIds),
                claimedGiftIds: cleanIdArr(asRaw.claimedGiftIds),
                claimedBuffActionIds: cleanIdArr(asRaw.claimedBuffActionIds),
                notifiedAdminBuffIds: cleanIdArr(asRaw.notifiedAdminBuffIds),
                updatedAt: Number(asRaw.updatedAt) || Date.now()
            };

            const nowSanMs = Date.now();
            const adminBuffs = Array.isArray(raw.adminBuffs)
                ? raw.adminBuffs
                    .filter(b => b && typeof b === 'object' && b.buffId && b.buffType && b.active !== false && Number(b.expiresAt) > nowSanMs)
                    .map(b => ({
                        buffId: String(b.buffId),
                        buffType: String(b.buffType).toUpperCase(),
                        buffLabel: String(b.buffLabel || b.title || b.buffType),
                        icon: String(b.icon || '⚡'),
                        title: String(b.title || b.buffLabel || b.buffType),
                        value: Math.max(0, Number(b.value) || 0),
                        durationSec: Math.max(0, Number(b.durationSec) || 0),
                        targetId: String(b.targetId || 'ALL').toUpperCase(),
                        createdAt: Number(b.createdAt) || nowSanMs,
                        expiresAt: Number(b.expiresAt)
                    }))
                : [];

            return {
                schemaVersion: SAVE_SCHEMA,
                memoryVersion: MEMORY_SYSTEM_VERSION,
                accountId: isValidAltaAccountId(raw.accountId) ? normalizeAltaAccountId(raw.accountId) : null,
                seasonNumber,
                seasonKey,
                prevLevel,
                prevFloor,
                prevLegacyEarned: Math.max(0, parseInt(raw.prevLegacyEarned, 10) || 0),
                seasonRecapDismissedKey,
                locked: Boolean(raw.locked),
                lockedAt: Number.isFinite(Number(raw.lockedAt)) ? Number(raw.lockedAt) : null,
                lastAiPulseAt: Number.isFinite(Number(raw.lastAiPulseAt)) ? Number(raw.lastAiPulseAt) : Date.now(),
                autoWaveTactics,
                audio,
                telemetry,
                blackMarket,
                checkpoint,
                bantuan,
                batuan,
                scrollBuff,
                dailyLogin,
                event,
                redeemedHashes: sanitizeRedeemHashList(raw.redeemedHashes),
                helpRedeemedLocks: sanitizeRedeemHashList(raw.helpRedeemedLocks),
                altaChainSeal,
                altaSocial,
                adminBuffs,
                seasonEpoch: Math.max(1, parseInt(raw.seasonEpoch, 10) || 1),
                quizCurrentLevel: Math.max(1, parseInt(raw.quizCurrentLevel, 10) || 1),
                solvedQuizIds: Array.isArray(raw.solvedQuizIds) ? Array.from(new Set(raw.solvedQuizIds.map(String))).slice(-500) : [],
                cheatFlagged: Boolean(raw.cheatFlagged),
                stateRevision: Math.max(0, parseInt(raw.stateRevision, 10) || 0),
                punishmentRevision: Math.max(0, parseInt(raw.punishmentRevision, 10) || 0),
                suspendedUntil: Math.max(0, Number(raw.suspendedUntil) || 0),
                adminDebuffs: Array.isArray(raw.adminDebuffs) ? raw.adminDebuffs : [],
                lastPunishmentNotice: (raw.lastPunishmentNotice && typeof raw.lastPunishmentNotice === 'object') ? raw.lastPunishmentNotice : null,
                player,
                inhabitants,
                activeBattle: validBattle,
                logs
            };
        }

        function ensurePreV19Backup(rawSave) {
            if (typeof window === 'undefined' || !window.localStorage) {
                throw new Error('localStorage tidak tersedia untuk backup pra-v19');
            }
            const existingBackup = window.localStorage.getItem(PRE_V19_BACKUP_KEY);
            if (existingBackup) {
                const parsedExisting = JSON.parse(existingBackup);
                if (parsedExisting && typeof parsedExisting === 'object' && parsedExisting.player) {
                    return true; // Idempoten: backup pra-v19 yang valid sudah tersedia
                }
            }
            window.localStorage.setItem(PRE_V19_BACKUP_KEY, rawSave);
            const verified = window.localStorage.getItem(PRE_V19_BACKUP_KEY);
            if (verified !== rawSave) {
                throw new Error('Verifikasi penulisan backup pra-v19 gagal');
            }
            return true;
        }

        function ensurePreV20Backup(rawSave) {
            if (typeof window === 'undefined' || !window.localStorage) {
                throw new Error('localStorage tidak tersedia untuk backup pra-v20');
            }
            const existingBackup = window.localStorage.getItem(PRE_V20_BACKUP_KEY);
            if (existingBackup) {
                try {
                    const parsedExisting = JSON.parse(existingBackup);
                    if (parsedExisting && typeof parsedExisting === 'object' && parsedExisting.player) {
                        return true; // Idempoten: backup pra-v20 yang valid sudah tersedia
                    }
                } catch (e) {}
            }
            window.localStorage.setItem(PRE_V20_BACKUP_KEY, rawSave);
            const verified = window.localStorage.getItem(PRE_V20_BACKUP_KEY);
            if (verified !== rawSave) {
                throw new Error('Verifikasi penulisan backup pra-v20 gagal');
            }
            return true;
        }

        function getCandidateRankTuple(stateObj, rawKey) {
            const hasProgress = (stateObj && !isUntouchedDefaultStarter(stateObj)) ? 1 : 0;
            const seal = stateObj && stateObj.altaChainSeal;
            const hasSeal = Boolean(
                seal && typeof seal === 'object'
                && typeof seal.merkleRoot === 'string' && seal.merkleRoot
                && typeof seal.blockHash === 'string' && seal.blockHash
                && typeof seal.hmacSignature === 'string' && seal.hmacSignature
            ) ? 1 : 0;
            const txCount = hasSeal ? (parseInt(seal.txCount, 10) || 1) : 0;
            const sealTs = hasSeal ? (Number(seal.timestamp) || 0) : 0;
            const isPrimary = rawKey === STORAGE_KEY ? 1 : 0;
            const progressScore = scoreSaveProgress(stateObj) + (isPrimary ? 5 : 0);
            return [hasProgress, hasSeal, txCount, sealTs, isPrimary, progressScore];
        }

        function isRankTupleBetter(nextTuple, curTuple) {
            if (!curTuple) return true;
            for (let i = 0; i < nextTuple.length; i++) {
                if (nextTuple[i] !== curTuple[i]) return nextTuple[i] > curTuple[i];
            }
            return false;
        }

        function loadState() {
            cleanupLocalStorageBugV13();
            let loaded = null;
            let bestCandidate = null;
            let bestRank = null;
            migrationAborted = false;
            higherSchemaBlocked = false;
            userTouchedState = false;
            lastWrittenRaw = '';
            let blockedSchemaVer = null;
            const cands = readPersistentCandidates();

            for (const c of cands) {
                let parsed;
                try {
                    parsed = JSON.parse(c.raw);
                    if (!parsed || typeof parsed !== 'object' || !parsed.player) throw new Error('save tidak valid');
                } catch (e) {
                    continue;
                }
                const parsedVer = Number(parsed.schemaVersion) || 0;
                if (parsedVer > SAVE_SCHEMA) {
                    higherSchemaBlocked = true;
                    blockedSchemaVer = parsedVer;
                    loaded = sanitizeState(parsed);
                    loaded.schemaVersion = parsedVer;
                    bestCandidate = { ...c, parsed };
                    break;
                }
                let candidateState;
                try {
                    candidateState = sanitizeState(parsed);
                    computeStats(candidateState.player);
                } catch (err) {
                    continue;
                }
                const rank = getCandidateRankTuple(candidateState, c.key);
                if (!bestCandidate || isRankTupleBetter(rank, bestRank)) {
                    bestRank = rank;
                    bestCandidate = { ...c, parsed, sanitized: candidateState };
                }
            }

            if (!loaded && bestCandidate) {
                const parsedVer = Number(bestCandidate.parsed.schemaVersion) || 0;
                if (!(parsedVer >= 19)) {
                    try {
                        ensurePreV19Backup(bestCandidate.raw);
                    } catch (backupErr) {
                        console.error('Migrasi v19 dibatalkan secara aman: gagal menyimpan backup pra-v19:', backupErr);
                        migrationAborted = true;
                        loaded = bestCandidate.sanitized;
                    }
                }
                if (!loaded && !(parsedVer >= SAVE_SCHEMA)) {
                    try {
                        ensurePreV20Backup(bestCandidate.raw);
                    } catch (backupV20Err) {
                        console.error('Migrasi v20 dibatalkan secara aman: gagal menyimpan backup pra-v20:', backupV20Err);
                        migrationAborted = true;
                        loaded = bestCandidate.sanitized;
                    }
                }
                if (!loaded) {
                    loaded = bestCandidate.sanitized;
                    if (bestCandidate.key !== STORAGE_KEY) lastBackupAt = Date.now();
                }
            }

            if (!loaded) {
                // Data ada tapi semua gagal dibaca: amankan salinan mentah sebelum memulai baru
                if (cands.length > 0) {
                    try { safeLocalStorageSet(STORAGE_RECOVERY_KEY, cands[0].raw); } catch (e) {}
                }
                loaded = createDefaultState();
            }

            preBootHadCandidate = Boolean(bestCandidate);
            preBootLoadedRaw = bestCandidate ? bestCandidate.raw : null;

            worldState = loaded;
            if (higherSchemaBlocked) {
                addLog(`[PERINGATAN] Save berasal dari versi skema lebih baru (v${blockedSchemaVer}); penulisan otomatis diblokir agar data tidak tertimpa.`, 'system');
            } else if (migrationAborted) {
                addLog('[PERINGATAN] Migrasi/backup pra-v20 dibatalkan secara aman agar save utama tetap utuh tanpa kerusakan.', 'system');
            }
            let seasonChanged = false;
            let eventChanged = false;
            try {
                const now = Date.now();
                seasonChanged = checkAndApplySeasonRollover(now);
                eventChanged = processEventLifecycle(now);
                processBatuanLifecycle(now);
                processBantuanLifecycle(now);
                processScrollBuffLifecycle(now);
                processRealtimeRegen(worldState.player, now);
                const initSt = computeStats(worldState.player);
                wasDungeonSealed = initSt.isDungeonSealed;
                selectedFloor = worldState.player.unlockedFloor || 1;
            } catch (e) {
                console.error('Gagal inisialisasi pasca-muat (data tetap aman):', e);
            }
        }

        async function hydrateFromIndexedDB() {
            if (migrationAborted || higherSchemaBlocked) return false;
            const rows = await idbReadAllSaves();
            if (!rows || rows.length === 0) return false;

            let bestState = null;
            let bestRank = getCandidateRankTuple(worldState, STORAGE_KEY);

            for (const row of rows) {
                try {
                    const parsed = JSON.parse(row.raw);
                    if (!parsed || typeof parsed !== 'object' || !parsed.player) continue;
                    const parsedVer = Number(parsed.schemaVersion) || 0;
                    if (parsedVer > SAVE_SCHEMA) continue;
                    const stObj = sanitizeState(parsed);
                    if (typeof ALTA_VAULT !== 'undefined') {
                        const vRes = await ALTA_VAULT.verifyStateIntegrity(stObj);
                        if (vRes.status === 'tampered') {
                            addLog(`[KEAMANAN ALTA-CHAIN] Salinan IndexedDB ditolak karena manipulasi pada: ${vRes.mismatchedPillars.join(', ')}.`, 'system');
                            continue;
                        }
                    }
                    computeStats(stObj.player);
                    const rank = getCandidateRankTuple(stObj, row.key);
                    if (isRankTupleBetter(rank, bestRank) && (!userTouchedState || isUntouchedDefaultStarter(worldState))) {
                        bestRank = rank;
                        bestState = stObj;
                    }
                } catch (e) {}
            }

            if (bestState && (!userTouchedState || isUntouchedDefaultStarter(worldState))) {
                bestState.redeemedHashes = sanitizeRedeemHashList(
                    (Array.isArray(worldState && worldState.redeemedHashes) ? worldState.redeemedHashes : [])
                        .concat(Array.isArray(bestState.redeemedHashes) ? bestState.redeemedHashes : [])
                );
                worldState = bestState;
                const now = Date.now();
                checkAndApplySeasonRollover(now);
                processEventLifecycle(now);
                processBatuanLifecycle(now);
                processBantuanLifecycle(now);
                processScrollBuffLifecycle(now);
                processRealtimeRegen(worldState.player, now);
                selectedFloor = worldState.player.unlockedFloor || 1;
                if (typeof ALTA_VAULT !== 'undefined' && (!worldState.altaChainSeal || ALTA_VAULT.hasUnsavedPillarChanges(worldState))) {
                    await ALTA_VAULT.sealCommit('idb_hydrate', 'Pulihkan & Segel Progres IndexedDB', { forceOverwrite: true, forceBackup: true });
                } else {
                    writePersistentRaw(JSON.stringify(worldState), { forceOverwrite: true, fromVaultCommit: true });
                }
                renderStatic();
                if (activeTab === 'dungeon') renderDungeonView();
                if (activeTab === 'toko') renderTokoView();
                if (activeTab === 'chars') renderCharsView();
                maybeShowSeasonRecapModal();
                showToast(`✓ Progres ${worldState.player.name} (Lv. ${worldState.player.level}) dipulihkan dari memori IndexedDB.`);
                return true;
            }
            return false;
        }

        async function ensureAccountIdInitialized() {
            if (!worldState || migrationAborted || higherSchemaBlocked) return null;
            let idbRec = null;
            try {
                idbRec = await idbGetRecord(IDB_ACCOUNT_KEY_ID);
            } catch (e) {}
            const idbAccId = (idbRec && isValidAltaAccountId(idbRec.accountId))
                ? normalizeAltaAccountId(idbRec.accountId)
                : null;

            let changed = false;
            if (isValidAltaAccountId(worldState.accountId)) {
                worldState.accountId = normalizeAltaAccountId(worldState.accountId);
                if (idbAccId && isUntouchedDefaultStarter(worldState) && worldState.accountId !== idbAccId) {
                    worldState.accountId = idbAccId;
                    changed = true;
                } else if (!idbAccId) {
                    await idbPutRecord({ id: IDB_ACCOUNT_KEY_ID, accountId: worldState.accountId });
                }
            } else {
                worldState.accountId = idbAccId || generateAltaAccountId();
                changed = true;
                await idbPutRecord({ id: IDB_ACCOUNT_KEY_ID, accountId: worldState.accountId });
            }

            if (changed) {
                if (typeof ALTA_VAULT !== 'undefined' && ALTA_VAULT.isBootVerified()) {
                    await ALTA_VAULT.sealCommit('account_id', 'Inisialisasi ID Akun ALTA v13', { forceOverwrite: true, forceBackup: true });
                } else {
                    flushSave({ forceOverwrite: true, allowPreReady: true });
                }
            }
            if (typeof syncHelpRedeemUIs === 'function') syncHelpRedeemUIs();
            return worldState.accountId;
        }

        let saveTimer = null;
        function flushSave(opts = {}) {
            if (!worldState || migrationAborted || higherSchemaBlocked) return false;
            if (opts && opts.userAction) userTouchedState = true;
            if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
            if (opts && opts.beforeUnload) {
                if (unloadFlushDone) return false;
                if (!isStateFullyReadyForSave(worldState)) {
                    // Perlindungan keras saat refresh/tutup tab: tolak tulis state setengah jadi / belum tersegel
                    return false;
                }
                unloadFlushDone = true;
                if (typeof ALTA_VAULT !== 'undefined' && !opts.fromVaultCommit && ALTA_VAULT.hasUnsavedPillarChanges(worldState)) {
                    // Jangan tulis state ber-segel lama saat unload ketika async sealCommit belum sempat jalan
                    return false;
                }
            } else if (!opts.allowPreReady && !isStateFullyReadyForSave(worldState)) {
                return false;
            }
            if (!userTouchedState && isUntouchedDefaultStarter(worldState) && !opts.forceOverwrite) {
                // Cegah overwrite saat unload jika starter belum pernah disentuh
                return false;
            }
            if (typeof ALTA_VAULT !== 'undefined' && !ALTA_VAULT.isBootVerified() && !opts.bypassBootGuard) {
                return false;
            }
            try { checkTitles(); } catch (e) {}
            try {
                worldState.schemaVersion = SAVE_SCHEMA;
                compactWorldStateForStorage(worldState);
                if (typeof ALTA_USER_GUARD !== 'undefined' && typeof ALTA_USER_GUARD.checkNow === 'function') {
                    ALTA_USER_GUARD.checkNow('save');
                }
                if (typeof ALTA_VAULT !== 'undefined' && !opts.fromVaultCommit && ALTA_VAULT.hasUnsavedPillarChanges(worldState)) {
                    ALTA_VAULT.sealCommit(opts.pillar || 'gameplay', opts.reason || 'Pembaruan Progres ALTA', opts);
                    return true;
                }
                return writePersistentRaw(JSON.stringify(worldState), opts);
            } catch (e) {
                // Abaikan jika penyimpanan normal gagal
                return false;
            }
        }

        function flushSaveStrict(opts = {}) {
            if (!worldState) return { ok: false, reason: 'State dunia ALTA tidak ditemukan.' };
            if (migrationAborted || higherSchemaBlocked) {
                return { ok: false, reason: 'Penyimpanan diblokir demi keamanan skema save.' };
            }
            if (!opts.allowPreReady && !isStateReady) {
                return { ok: false, reason: 'Sistem penyimpanan ALTA-Chain masih dalam proses verifikasi startup.' };
            }
            if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
            if (opts && opts.userAction) userTouchedState = true;
            try { checkTitles(); } catch (e) {}
            try {
                worldState.schemaVersion = SAVE_SCHEMA;
                compactWorldStateForStorage(worldState);
                const serialized = JSON.stringify(worldState);
                if (typeof ALTA_VAULT !== 'undefined') {
                    if (!ALTA_VAULT.hasUnsavedPillarChanges(worldState) && isStateFullyReadyForSave(worldState)) {
                        const ok = writePersistentRaw(serialized, {
                            ...opts,
                            strict: true,
                            forceOverwrite: true,
                            forceBackup: true
                        });
                        if (!ok) {
                            return { ok: false, reason: 'Gagal menulis transaksi ke penyimpanan lokal (localStorage).' };
                        }
                        return { ok: true, serialized, sealPromise: Promise.resolve({ ok: true }) };
                    }
                    // Commit atomik: buat segel Merkle + HMAC baru terlebih dahulu sebelum menulis ke localStorage
                    const sealPromise = ALTA_VAULT.sealCommit(
                        opts.pillar || 'transaction',
                        opts.reason || 'Transaksi Atomik ALTA-Chain',
                        { ...opts, strict: true, forceOverwrite: true, forceBackup: true, isBootSeal: Boolean(opts.allowPreReady) }
                    );
                    return { ok: true, serialized, sealPromise };
                }
                const ok = writePersistentRaw(serialized, {
                    ...opts,
                    strict: true,
                    forceOverwrite: true,
                    forceBackup: true
                });
                if (!ok) {
                    return { ok: false, reason: 'Gagal menulis transaksi ke penyimpanan lokal (localStorage).' };
                }
                return { ok: true, serialized, sealPromise: Promise.resolve({ ok: true }) };
            } catch (err) {
                return { ok: false, reason: (err && err.message) ? err.message : 'Gagal menyimpan transaksi penjualan.' };
            }
        }

        // OPTIMASI: banyak aksi beruntun (Auto-Serang) digabung jadi 1x tulis per 300ms
        function saveState(opts = {}) {
            if (!isStateFullyReadyForSave(worldState)) return;
            if (!opts.silentInit) userTouchedState = true;
            if (saveTimer) return;
            saveTimer = setTimeout(() => flushSave(opts), isAutoWaveActive ? 1500 : 300);
        }

        /* ==========================================================================
           3. NAVIGASI 4 TAB UTAMA + SUB-TAB (KARAKTER / MENARA / PASAR / SISTEM)
           ========================================================================== */
        const USE_LEGACY_DOCK = false;
        const ACTIVE_SCREEN_SS_KEY = 'ALTA_GAME_ACTIVE_SCREEN_SS';

        function applyLegacyDockPreference() {
            if (typeof document === 'undefined') return;
            const dock = document.getElementById('menara-bottom-dock');
            if (!USE_LEGACY_DOCK) {
                if (dock) dock.classList.add('hidden');
                document.body.classList.add('no-legacy-dock');
            } else {
                if (dock && appMode !== 'quiz') dock.classList.remove('hidden');
                document.body.classList.remove('no-legacy-dock');
            }
        }

        function getCurrentScreenToken() {
            if (appMode === 'quiz') return 'quiz';
            if (activeTab === 'status') return `menara:status:${charSubTab || 'status'}`;
            if (activeTab === 'dungeon') return `menara:dungeon:${dungeonSubTab || 'tower'}`;
            if (activeTab === 'toko') return `menara:toko:${marketSubTab || 'shop'}`;
            if (activeTab === 'friends') return `menara:friends:${friendsSubTab || 'goldreq'}`;
            if (activeTab === 'chars') return `menara:chars:${systemSubTab || 'guild'}`;
            return 'menara:status:status';
        }

        function syncActiveScreenNav() {
            const token = getCurrentScreenToken();
            const sel = document.getElementById('alta-screen-dropdown');
            if (sel) {
                if (token.startsWith('menara:friends:')) sel.value = 'menara:friends:goldreq';
                else if (Array.from(sel.options).some(o => o.value === token)) sel.value = token;
            }
            try { sessionStorage.setItem(ACTIVE_SCREEN_SS_KEY, token); } catch (_) {}
            try {
                if (typeof location !== 'undefined' && history && history.replaceState) {
                    const nextHash = `#screen=${encodeURIComponent(token)}`;
                    if (location.hash !== nextHash) history.replaceState(null, '', nextHash);
                }
            } catch (_) {}
            try { if (window.ALTA_3D && typeof window.ALTA_3D.syncMount === 'function') window.ALTA_3D.syncMount(); } catch (_) {}
        }

        function selectScreenFromDropdown(token) {
            const raw = String(token || '').trim();
            if (!raw) return;
            if (raw === 'quiz') {
                switchAppMode('quiz');
                return;
            }
            if (raw === 'wawancara') {
                window.location.href = './wawancara.html';
                return;
            }
            const parts = raw.split(':');
            const view = parts[1] || 'status';
            const sub = parts[2] || '';
            if (appMode !== 'menara') switchAppMode('menara');
            switchView(view);
            if (view === 'status' && sub) setCharSubTab(sub);
            else if (view === 'dungeon' && sub) setDungeonSubTab(sub);
            else if (view === 'toko' && sub) setMarketSubTab(sub);
            else if (view === 'friends' && sub) setFriendsSubTab(sub);
            else if (view === 'chars' && sub) setSystemSubTab(sub);
            syncActiveScreenNav();
        }

        function readSavedScreenToken() {
            let saved = '';
            try {
                const m = String(location.hash || '').match(/screen=([^&]+)/);
                if (m && m[1]) saved = decodeURIComponent(m[1]);
            } catch (_) {}
            if (!saved) {
                try { saved = sessionStorage.getItem(ACTIVE_SCREEN_SS_KEY) || ''; } catch (_) {}
            }
            return saved;
        }

        function restoreSavedScreenOnBoot(savedTokenOverride) {
            applyLegacyDockPreference();
            const saved = typeof savedTokenOverride === 'string' && savedTokenOverride
                ? savedTokenOverride
                : readSavedScreenToken();
            if (saved && saved !== 'menara:status:status') {
                selectScreenFromDropdown(saved);
            } else {
                syncActiveScreenNav();
            }
        }

        function setCharSubTab(key) {
            const valid = ['status', 'gear', 'skill', 'sparring'];
            if (!valid.includes(key)) key = 'status';
            charSubTab = key;
            valid.forEach(k => {
                const btn = document.getElementById(`char-sub-btn-${k}`);
                const pane = document.getElementById(`char-pane-${k}`);
                if (btn) btn.classList.toggle('active-subtab', k === key);
                if (pane) pane.classList.toggle('hidden', k !== key);
            });
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('tab');
            if (key === 'gear' || key === 'skill' || key === 'sparring' || key === 'status') {
                renderCharsExtra();
                if (key === 'status' && typeof ALTA_UNIQUE_TICKETS !== 'undefined') {
                    ALTA_UNIQUE_TICKETS.refresh({ minIntervalMs: 5000 });
                }
                if (typeof ALTA_KV_CATALOG !== 'undefined') {
                    ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, minIntervalMs: 4000 });
                }
            }
            syncActiveScreenNav();
        }

        function setDungeonSubTab(key) {
            const valid = ['tower', 'pvp', 'arena', 'bantuan'];
            if (!valid.includes(key)) key = 'tower';
            dungeonSubTab = key;
            valid.forEach(k => {
                const btn = document.getElementById(`dg-sub-btn-${k}`);
                const pane = document.getElementById(`dg-pane-${k}`);
                if (btn) btn.classList.toggle('active-subtab', k === key);
                if (pane) pane.classList.toggle('hidden', k !== key);
            });
            if (typeof ALTA_SFX !== 'undefined') {
                if (key !== 'tower') ALTA_SFX.cleanupAudio('leave_tower_subtab');
                ALTA_SFX.playUi('tab');
            }
            if (typeof ALTA_VFX_HOST !== 'undefined') ALTA_VFX_HOST.stopAll();
            if (key !== 'pvp' && window.ALTA_PVP && typeof window.ALTA_PVP.stopPolling === 'function') {
                window.ALTA_PVP.stopPolling();
            }
            if (key === 'bantuan') {
                renderBantuanView();
            } else if (key === 'pvp') {
                if (window.ALTA_PVP && typeof window.ALTA_PVP.initArena === 'function') {
                    window.ALTA_PVP.initArena();
                }
            } else if (key === 'arena') {
                if (window.ALTA_SURVIVAL_ARENA && typeof window.ALTA_SURVIVAL_ARENA.initArena === 'function') {
                    window.ALTA_SURVIVAL_ARENA.initArena();
                }
            } else {
                renderDungeonView();
            }
            syncActiveScreenNav();
        }

        function setMarketSubTab(key) {
            const valid = ['shop', 'sell', 'alchemy', 'fusion', 'blackmarket'];
            if (!valid.includes(key)) key = 'shop';
            marketSubTab = key;
            valid.forEach(k => {
                const btn = document.getElementById(`tk-sub-btn-${k}`);
                const pane = document.getElementById(`tk-pane-${k}`);
                if (btn) btn.classList.toggle('active-subtab', k === key);
                if (pane) pane.classList.toggle('hidden', k !== key);
            });
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('tab');
            if (key === 'shop' && typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.clearStaleShopCache === 'function') {
                ALTA_ECOSYSTEM.clearStaleShopCache();
                ALTA_ECOSYSTEM.fetchEconomyStatus();
            }
            renderTokoView();
            if (typeof ALTA_KV_CATALOG !== 'undefined') {
                ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, minIntervalMs: 4000 });
            }
            syncActiveScreenNav();
        }

        function setSystemSubTab(key) {
            const valid = ['guild', 'log', 'save'];
            if (!valid.includes(key)) key = 'guild';
            systemSubTab = key;
            valid.forEach(k => {
                const btn = document.getElementById(`sys-sub-btn-${k}`);
                const pane = document.getElementById(`sys-pane-${k}`);
                if (btn) btn.classList.toggle('active-subtab', k === key);
                if (pane) pane.classList.toggle('hidden', k !== key);
            });
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('tab');
            if (key === 'guild') {
                renderCharsView();
                if (typeof ALTA_KV_CATALOG !== 'undefined') {
                    ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, minIntervalMs: 4000 });
                }
            } else if (key === 'log') {
                renderLogView();
            } else if (key === 'save') {
                setText('sys-save-version-badge', BUILD_VERSION);
                setText('sys-storage-status', idbReady ? 'Memori v13 + IndexedDB • ALTA-Chain' : 'Memori v13 + ALTA-Chain');
                setText('sys-memory-footprint', getMemoryFootprintText());
                if (typeof syncAudioUI === 'function') syncAudioUI();
                if (typeof renderCheckpointStatus === 'function') renderCheckpointStatus();
                if (typeof syncHelpRedeemUIs === 'function') syncHelpRedeemUIs();
                if (typeof ALTA_CLOUD_KEY !== 'undefined' && typeof ALTA_CLOUD_KEY.renderUi === 'function') ALTA_CLOUD_KEY.renderUi();
                if (window.ALTA_3D && typeof window.ALTA_3D.syncModeUi === 'function') window.ALTA_3D.syncModeUi();
                const btnImp = document.getElementById('btn-import-backup');
                if (btnImp) {
                    clearTimeout(importArmTimer);
                    delete btnImp.dataset.armed;
                    btnImp.textContent = 'Pulihkan dari Kode';
                }
            }
            syncActiveScreenNav();
        }

        let friendsSubTab = 'goldreq';
        function setFriendsSubTab(key) {
            if (key === 'shop') {
                selectScreenFromDropdown('menara:toko:shop');
                return;
            }
            const valid = ['goldreq', 'adminchat', 'room', 'market', 'events'];
            if (!valid.includes(key)) key = 'goldreq';
            friendsSubTab = key;
            valid.forEach(k => {
                const btn = document.getElementById(`fr-sub-btn-${k}`);
                if (btn) btn.classList.toggle('active-subtab', k === key);
            });
            if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('tab');
            if (typeof window !== 'undefined' && window.AltaSocial) {
                if (typeof window.AltaSocial.mountInline === 'function') {
                    window.AltaSocial.mountInline('friends-social-body', key);
                }
            }
            syncActiveScreenNav();
        }

        async function refreshFriendsView() {
            if (typeof ALTA_SOCIAL_CONFIG !== 'undefined') {
                await ALTA_SOCIAL_CONFIG.syncConfig({ force: true });
                await ALTA_SOCIAL_CONFIG.checkBanStatus();
            }
            if (typeof window !== 'undefined' && window.AltaSocial && typeof window.AltaSocial.mountInline === 'function') {
                window.AltaSocial.mountInline('friends-social-body', friendsSubTab);
            }
        }

        function switchView(tabName) {
            if (tabName === 'bantuan') {
                switchView('dungeon');
                setDungeonSubTab('bantuan');
                return;
            }
            if (tabName === 'log') {
                switchView('chars');
                setSystemSubTab('log');
                return;
            }
            if (tabName === 'friends' && typeof ALTA_SOCIAL_CONFIG !== 'undefined' && !ALTA_SOCIAL_CONFIG.isSocialVisible()) {
                if (typeof showToast === 'function') {
                    showToast('Fitur Teman & Sosial sedang dinonaktifkan Admin atau versi aplikasi tidak memenuhi syarat.', true);
                }
                tabName = 'status';
            }
            const validTabs = ['status', 'dungeon', 'toko', 'friends', 'chars'];
            if (!validTabs.includes(tabName)) return;

            if (tabName !== 'dungeon' && isAutoWaveActive) {
                stopAutoWave();
            }

            const char = worldState.player;
            const st = computeStats(char);

            if (tabName === 'dungeon' && (!worldState.activeBattle || worldState.activeBattle.finished) && st.isDungeonSealed) {
                const pct = Math.round(st.hpRatio * 100);
                showToast(`MENARA DISEGEL! Butuh +${st.hpNeededToUnseal} HP lagi (${pct}% → 35%)`, true);
                addLog(`[SEGEL MENARA] Akses gerbang ditolak! HP terlalu rendah (${char.hp}/${st.maxHp} • ${pct}%). Pulihkan +${st.hpNeededToUnseal} HP (~${formatDurationShort(st.secondsToUnseal)}).`, 'ai');
                saveState();
            }

            activeTab = tabName;
            if (typeof ALTA_SFX !== 'undefined') {
                ALTA_SFX.cleanupAudio(tabName === 'dungeon' ? 'enter_dungeon_tab' : 'leave_tab');
                ALTA_SFX.playUi('tab');
            }
            validTabs.forEach(t => {
                const sectionEl = document.getElementById(`view-${t}`);
                const navBtn = document.getElementById(`nav-tab-${t}`);
                if (sectionEl) sectionEl.classList.toggle('hidden', t !== tabName);
                if (navBtn) navBtn.classList.toggle('active-tab', t === tabName);
            });

            window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });

            if (tabName !== 'friends' && typeof window !== 'undefined' && window.AltaSocial && typeof window.AltaSocial.pauseSocialActivity === 'function') {
                window.AltaSocial.pauseSocialActivity();
            }
            if (tabName !== 'dungeon') {
                if (window.ALTA_PVP && typeof window.ALTA_PVP.stopPolling === 'function') window.ALTA_PVP.stopPolling();
                if (typeof ALTA_VFX_HOST !== 'undefined') ALTA_VFX_HOST.stopAll();
            }

            if (tabName === 'status') {
                renderStatic();
                if (typeof ALTA_UNIQUE_TICKETS !== 'undefined') {
                    ALTA_UNIQUE_TICKETS.refresh({ minIntervalMs: 5000 });
                }
                if (typeof ALTA_KV_CATALOG !== 'undefined') {
                    ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, minIntervalMs: 4000 });
                }
            } else if (tabName === 'dungeon') {
                if (dungeonSubTab === 'bantuan') renderBantuanView();
                else if (dungeonSubTab === 'pvp' && window.ALTA_PVP) window.ALTA_PVP.initArena();
                else if (dungeonSubTab === 'arena' && window.ALTA_SURVIVAL_ARENA) window.ALTA_SURVIVAL_ARENA.initArena();
                else renderDungeonView();
            } else if (tabName === 'friends') {
                if (typeof syncHelpRedeemUIs === 'function') syncHelpRedeemUIs();
                if (typeof ALTA_UNIQUE_TICKETS !== 'undefined') {
                    ALTA_UNIQUE_TICKETS.refresh({ minIntervalMs: 5000 });
                }
                if (typeof ALTA_SOCIAL_CONFIG !== 'undefined') {
                    ALTA_SOCIAL_CONFIG.syncConfig({ minIntervalMs: 5000 });
                }
                if (typeof window !== 'undefined' && window.AltaSocial && typeof window.AltaSocial.mountInline === 'function') {
                    window.AltaSocial.mountInline('friends-social-body', friendsSubTab);
                }
            } else if (tabName === 'chars') {
                if (systemSubTab === 'log') renderLogView();
                else if (systemSubTab === 'save') setSystemSubTab('save');
                else renderCharsView();
                if (typeof ALTA_KV_CATALOG !== 'undefined') {
                    ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, minIntervalMs: 4000 });
                }
            } else if (tabName === 'toko') {
                if (typeof ALTA_ECOSYSTEM !== 'undefined') {
                    ALTA_ECOSYSTEM.clearStaleShopCache();
                    ALTA_ECOSYSTEM.fetchEcosystem(true).then(() => { if (activeTab === 'toko') renderTokoView(); }).catch(() => {});
                    ALTA_ECOSYSTEM.fetchEconomyStatus().then(() => { if (activeTab === 'toko') renderTokoView(); }).catch(() => {});
                }
                if (window.AltaSocial && typeof window.AltaSocial.loadLimitedShop === 'function') {
                    window.AltaSocial.loadLimitedShop().then(() => { if (activeTab === 'toko') renderTokoView(); }).catch(() => {});
                }
                renderTokoView();
                if (typeof ALTA_KV_CATALOG !== 'undefined') {
                    ALTA_KV_CATALOG.syncCatalogFromKv({ skipAutoImport: true, force: true }).then(() => {
                        if (activeTab === 'toko') renderTokoView();
                    }).catch(() => {});
                }
            }
            syncActiveScreenNav();
        }

        /* ==========================================================================
           4. SISTEM BUFF BATUAN (EKSKLUSIF) & BANTUAN SISTEM (STACKABLE 5/HARI)
           ========================================================================== */
        let batuanSaveAccumMs = 0;
        function getActiveStoneBuff(nowMs = Date.now()) {
            const bs = worldState && worldState.batuan;
            if (!bs || !bs.activeStone) return null;
            const remMs = Number.isFinite(Number(bs.activeStone.remainingMs))
                ? Math.max(0, Number(bs.activeStone.remainingMs))
                : Math.max(0, (Number(bs.activeStone.expiresAt) || 0) - nowMs);
            if (remMs <= 0) return null;
            const def = STONE_BUFFS.find(s => s.id === bs.activeStone.id);
            if (!def) return null;
            return {
                ...def,
                startedAt: bs.activeStone.startedAt,
                remainingMs: remMs
            };
        }

        function hasActiveStoneBuff(stoneId, nowMs = Date.now()) {
            const active = getActiveStoneBuff(nowMs);
            return Boolean(active && active.id === stoneId);
        }

        function processBatuanLifecycle(nowMs = Date.now()) {
            if (!worldState) return false;
            if (!worldState.batuan) {
                worldState.batuan = createDefaultBatuanState(nowMs);
                return true;
            }
            const bs = worldState.batuan;
            if (!bs.cooldowns || typeof bs.cooldowns !== 'object') bs.cooldowns = {};
            let changed = false;

            let lastTick = Number(bs.lastTickAt);
            if (!Number.isFinite(lastTick) || lastTick <= 0 || lastTick > nowMs) lastTick = nowMs;
            const dt = Math.max(0, nowMs - lastTick);
            bs.lastTickAt = nowMs;

            if (bs.activeStone) {
                const fallbackDef = STONE_BUFFS.find(s => s.id === bs.activeStone.id);
                if (!Number.isFinite(Number(bs.activeStone.remainingMs))) {
                    const expRem = (Number(bs.activeStone.expiresAt) || 0) - nowMs;
                    bs.activeStone.remainingMs = expRem > 0 ? expRem : (fallbackDef ? fallbackDef.durationMs : 1800000);
                    delete bs.activeStone.expiresAt;
                }
                // Durasi Buff Batuan berkurang saat bertempur di Menara, Auto-Serang, atau Survival Arena aktif
                if (dt > 0 && isBantuanTimeRunning()) {
                    const tickDt = Math.min(dt, 2000);
                    bs.activeStone.remainingMs = Math.max(0, Number(bs.activeStone.remainingMs) - tickDt);
                    batuanSaveAccumMs += tickDt;
                    if (batuanSaveAccumMs >= 3000) {
                        batuanSaveAccumMs = 0;
                        changed = true;
                    }
                }
                if (bs.activeStone.remainingMs <= 0) {
                    const expiredId = bs.activeStone.id;
                    const expiredDef = STONE_BUFFS.find(s => s.id === expiredId);
                    const sName = expiredDef ? expiredDef.name : 'Buff Batuan';
                    bs.activeStone = null;
                    if (expiredDef && expiredDef.cooldownSec > 0) {
                        const cdEnd = nowMs + expiredDef.cooldownSec * 1000;
                        bs.cooldowns[expiredId] = Math.max(bs.cooldowns[expiredId] || 0, cdEnd);
                        addLog(`[BATUAN] Durasi [${sName}] habis. Memasuki Cooldown (${expiredDef.cdLabel} • berjalan di Lobby & Ingame).`, 'system');
                        showToast(`Durasi [${sName}] habis! Cooldown ${expiredDef.cdLabel} dimulai.`);
                    } else {
                        addLog(`[BATUAN] Durasi [${sName}] berakhir. Energi kembali ke kondisi normal.`, 'system');
                        showToast(`Durasi [${sName}] berakhir.`);
                    }
                    changed = true;
                }
            }

            // Cooldown Buff Batuan berjalan real-time di Lobby maupun Ingame
            Object.keys(bs.cooldowns).forEach(k => {
                if (Number(bs.cooldowns[k]) <= nowMs) {
                    delete bs.cooldowns[k];
                    changed = true;
                }
            });

            return changed;
        }

        function activateStoneBuff(stoneId) {
            const now = Date.now();
            processBatuanLifecycle(now);
            if (!worldState.batuan) worldState.batuan = createDefaultBatuanState(now);
            const bs = worldState.batuan;
            const char = worldState.player;
            const stoneDef = STONE_BUFFS.find(s => s.id === stoneId);
            if (!stoneDef) return false;

            const currentActive = getActiveStoneBuff(now);
            if (currentActive) {
                if (currentActive.id === stoneId) {
                    showToast(`${stoneDef.icon} [${stoneDef.name}] sedang aktif!`, true);
                    return false;
                }
                // ATURAN EKSKLUSIF: kedua energi saling serang, langsung menghilang, dan memasuki Cooldown
                const prevName = currentActive.name;
                bs.activeStone = null;
                if (stoneDef.cooldownSec > 0) {
                    bs.cooldowns[stoneId] = now + stoneDef.cooldownSec * 1000;
                }
                if (currentActive.cooldownSec > 0) {
                    bs.cooldowns[currentActive.id] = now + currentActive.cooldownSec * 1000;
                }
                addLog(`[BATUAN] ⚡ ENERGI SALING SERANG! [${stoneDef.name}] dan [${prevName}] saling bertabrakan dan langsung menghilang! Wajib memilih salah satu.`, 'system');
                showToast('⚡ KEDUA ENERGI SALING SERANG! Kedua Buff Batuan langsung menghilang!', true);
                saveState();
                renderStatic();
                if (activeTab === 'dungeon' && dungeonSubTab === 'bantuan') renderBantuanView();
                return false;
            }

            const cdExp = Number(bs.cooldowns && bs.cooldowns[stoneId]) || 0;
            if (cdExp > now) {
                const remSec = Math.ceil((cdExp - now) / 1000);
                showToast(`[${stoneDef.name}] masih Cooldown (${formatHms(remSec)})!`, true);
                return false;
            }

            const beforeSt = computeStats(char);
            bs.activeStone = {
                id: stoneId,
                startedAt: now,
                remainingMs: stoneDef.durationSec * 1000
            };
            bs.lastTickAt = now;

            const afterSt = computeStats(char);
            if (afterSt.maxHp > beforeSt.maxHp) {
                applyHpChange(char, afterSt.maxHp - beforeSt.maxHp, { stats: afterSt });
            }
            if (afterSt.maxMp > beforeSt.maxMp) {
                char.mp = Math.min(afterSt.maxMp, Number((char.mp + (afterSt.maxMp - beforeSt.maxMp)).toFixed(2)));
            }

            const pct = Math.round((stoneDef.statMultAll || 0) * 100);
            addLog(`[BATUAN] ${char.name} mengaktifkan ${stoneDef.icon} [${stoneDef.name}] (Stat ↑ +${pct}%, Durasi ${stoneDef.durationLabel} Ingame, CD ${stoneDef.cdLabel} Lobby & Ingame, Kelemahan: ${stoneDef.weaknessLabel}).`, 'ai');
            showToast(`${stoneDef.icon} [${stoneDef.name}] AKTIF! Stat ↑ +${pct}%`);
            saveState();
            renderStatic();
            if (activeTab === 'dungeon' && dungeonSubTab === 'bantuan') renderBantuanView();
            return true;
        }

        function renderBatuanView(nowMs = Date.now()) {
            const listEl = document.getElementById('bn-stone-list');
            const badgeEl = document.getElementById('bn-stone-status-badge');
            const activeCard = document.getElementById('bn-stone-active-card');
            if (!listEl || !worldState) return;

            const bs = worldState.batuan || createDefaultBatuanState(nowMs);
            const active = getActiveStoneBuff(nowMs);
            const pausePrefix = isBantuanTimeRunning() ? '' : '⏸ ';

            if (badgeEl) {
                if (active) {
                    badgeEl.textContent = `AKTIF: ${active.name.toUpperCase()}`;
                    badgeEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400 text-amber-200';
                } else {
                    badgeEl.textContent = 'PILIH SALAH SATU';
                    badgeEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-slate-950 border border-amber-400/50 text-amber-200';
                }
            }

            if (activeCard) {
                if (active) {
                    activeCard.classList.remove('hidden');
                    const remSec = Math.ceil(active.remainingMs / 1000);
                    const activePct = Math.round((active.statMultAll || 0) * 100);
                    setText('bn-stone-active-name', `${active.icon} ${active.name.toUpperCase()} AKTIF`);
                    setText('bn-stone-active-timer', pausePrefix + formatHms(remSec));
                    setText('bn-stone-active-desc', `Stat ↑ +${activePct}% • Kelemahan: ${active.weaknessLabel} • Durasi khusus Ingame, CD (${active.cdLabel}) berjalan di Lobby & Ingame`);
                } else {
                    activeCard.classList.add('hidden');
                }
            }

            setHtmlIfChanged(listEl, STONE_BUFFS.map(s => {
                const isThisActive = Boolean(active && active.id === s.id);
                const isOtherActive = Boolean(active && active.id !== s.id);
                const cdExp = Number(bs.cooldowns && bs.cooldowns[s.id]) || 0;
                const cdRemSec = cdExp > nowMs ? Math.ceil((cdExp - nowMs) / 1000) : 0;
                const pct = Math.round((s.statMultAll || 0) * 100);

                let btnText = 'AKTIFKAN';
                let btnDisabled = false;
                let btnClass = 'sys-btn w-full py-1.5 rounded text-[11px] font-bold text-amber-200 border-amber-400/70';
                if (isThisActive) {
                    btnText = `AKTIF (${pausePrefix}${formatHms(Math.ceil(active.remainingMs / 1000))})`;
                    btnDisabled = true;
                    btnClass = 'w-full py-1.5 rounded text-[11px] font-bold bg-amber-500/25 border border-amber-400 text-amber-200 cursor-not-allowed';
                } else if (isOtherActive) {
                    btnText = '⚡ AKTIFKAN (BENTROK)';
                    btnDisabled = false;
                    btnClass = 'w-full py-1.5 rounded text-[11px] font-bold bg-rose-950/80 border border-rose-500/70 text-rose-200 hover:bg-rose-600/40';
                } else if (cdRemSec > 0) {
                    btnText = `CD ${formatHms(cdRemSec)}`;
                    btnDisabled = true;
                    btnClass = 'w-full py-1.5 rounded text-[11px] font-bold bg-rose-950/60 border border-rose-500/40 text-rose-300 cursor-not-allowed';
                }

                return `
                    <div class="rounded-lg border ${s.cardClass} p-3 space-y-2">
                        <div class="flex items-center justify-between gap-2">
                            <span class="font-extrabold text-sm text-amber-200">${s.icon} ${escapeHtml(s.name)}</span>
                            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200">+${pct}%</span>
                        </div>
                        <div class="text-[10px] text-slate-300 space-y-0.5">
                            <div>Durasi: <span class="text-emerald-300 font-bold">${s.durationLabel} (Ingame)</span> • CD: <span class="text-rose-300 font-bold">${s.cdLabel}</span></div>
                            <div>Kelemahan: <span class="text-amber-300 font-bold">${s.weaknessLabel}</span></div>
                        </div>
                        <button type="button" onclick="activateStoneBuff('${s.id}')" ${btnDisabled ? 'disabled' : ''} class="${btnClass}">${btnText}</button>
                    </div>
                `;
            }).join(''));
        }

        function getActiveBantuanBuffs(nowMs = Date.now()) {
            const bn = worldState?.bantuan;
            if (!bn) return [];
            const rawList = Array.isArray(bn.activeBuffs)
                ? bn.activeBuffs
                : (bn.activeBuff ? [bn.activeBuff] : []);
            const result = [];
            for (const entry of rawList) {
                if (!entry || entry.remainingMs <= 0) continue;
                const def = BANTUAN_BUFFS.find(b => b.id === entry.id);
                if (!def) continue;
                result.push({
                    ...def,
                    startedAt: entry.startedAt,
                    remainingMs: Math.max(0, entry.remainingMs)
                });
            }
            return result;
        }

        function getActiveBantuanBuff(nowMs = Date.now()) {
            const list = getActiveBantuanBuffs(nowMs);
            return list[0] || null;
        }

        function hasActiveBantuanBuff(buffId, nowMs = Date.now()) {
            return getActiveBantuanBuffs(nowMs).some(b => b.id === buffId);
        }

        function getActiveAdminBuffs(nowMs = Date.now()) {
            const list = (typeof worldState !== 'undefined' && worldState && Array.isArray(worldState.adminBuffs))
                ? worldState.adminBuffs
                : [];
            return list
                .filter(b => b && b.active !== false && Number(b.expiresAt) > nowMs)
                .map(b => {
                    const remainingMs = Math.max(0, Number(b.expiresAt) - nowMs);
                    return {
                        ...b,
                        remainingMs,
                        remainingSec: Math.max(1, Math.ceil(remainingMs / 1000))
                    };
                });
        }

        function formatAdminBuffRemaining(totalSec) {
            const s = Math.max(0, Math.ceil(Number(totalSec) || 0));
            if (s >= 86400) {
                const days = Math.floor(s / 86400);
                const rem = s % 86400;
                return `${days}h ${formatHms(rem)}`;
            }
            return formatHms(s);
        }

        // Durasi seluruh buff HANYA berjalan saat Ingame (bertarung di arena Menara / Auto-Serang);
        // di Lobby durasi dihentikan (pause). Cooldown (CD) tetap berjalan di Lobby maupun Ingame.
        let bantuanSaveAccumMs = 0;
        let bantuanCdSaveAccumMs = 0;
        function isBantuanTimeRunning() {
            if (appMode !== 'menara') return false;
            if (typeof document !== 'undefined' && document.hidden) return false;
            if (activeTab === 'dungeon' && dungeonSubTab === 'arena' && window.ALTA_SURVIVAL_ARENA && window.ALTA_SURVIVAL_ARENA.isActive()) {
                return true;
            }
            const b = worldState && worldState.activeBattle;
            if (!b || b.finished) return false;
            return (activeTab === 'dungeon' && dungeonSubTab === 'tower') || isAutoWaveActive;
        }

        function processBantuanLifecycle(nowMs = Date.now()) {
            if (!worldState) return false;
            if (!worldState.bantuan) {
                worldState.bantuan = createDefaultBantuanState(nowMs);
                return true;
            }
            const bn = worldState.bantuan;
            if (!Array.isArray(bn.activeBuffs)) {
                bn.activeBuffs = bn.activeBuff ? [bn.activeBuff] : [];
            }
            if (!bn.cooldowns || typeof bn.cooldowns !== 'object') {
                bn.cooldowns = {};
            }
            let changed = false;

            // Reset kuota & penguncian harian tepat saat tanggal berganti (00:00)
            const todayKey = getTodayDateKey(nowMs);
            if (bn.dateKey !== todayKey) {
                bn.dateKey = todayKey;
                bn.usedTodayIds = [];
                const dailyLim = getDailyBuffLimit(nowMs);
                addLog(`[OTAK AI] Pergantian hari baru (${todayKey}). Kuota harian BANTUAN dipulihkan menjadi ${dailyLim}/${dailyLim}.`, 'ai');
                changed = true;
            }

            const lastTick = Number(bn.lastTickAt) || nowMs;
            const dt = Math.max(0, nowMs - lastTick);
            bn.lastTickAt = nowMs;

            // 1. Cooldown (CD) berjalan di KEDUA tempat: Lobby dan Ingame (real-time)
            const cdKeys = Object.keys(bn.cooldowns).filter(k => Number(bn.cooldowns[k]) > 0);
            if (dt > 0 && cdKeys.length > 0) {
                for (const k of cdKeys) {
                    const nextCd = Math.max(0, (Number(bn.cooldowns[k]) || 0) - dt);
                    if (nextCd > 0) {
                        bn.cooldowns[k] = nextCd;
                    } else {
                        delete bn.cooldowns[k];
                        changed = true;
                    }
                }
                bantuanCdSaveAccumMs += Math.min(dt, 2000);
                if (bantuanCdSaveAccumMs >= 3000) {
                    bantuanCdSaveAccumMs = 0;
                    changed = true;
                }
            }

            // 2. Durasi buff HANYA berjalan saat Ingame; di Lobby durasi dihentikan (pause)
            if (dt > 0 && isBantuanTimeRunning() && bn.activeBuffs.length > 0) {
                const durDt = Math.min(dt, 2000);
                for (const entry of bn.activeBuffs) {
                    entry.remainingMs -= durDt;
                }
                bantuanSaveAccumMs += durDt;
                if (bantuanSaveAccumMs >= 3000) {
                    bantuanSaveAccumMs = 0;
                    changed = true;
                }
            }

            // Cek masing-masing buff aktif yang telah habis durasinya secara independen
            if (bn.activeBuffs.length > 0) {
                const stillActive = [];
                for (const entry of bn.activeBuffs) {
                    if (entry.remainingMs <= 0) {
                        const expiredDef = BANTUAN_BUFFS.find(b => b.id === entry.id);
                        const buffName = expiredDef ? expiredDef.name : 'Buff Bantuan';
                        addLog(`[BANTUAN] Durasi [${buffName}] telah berakhir. Efek buff kembali ke kondisi normal.`, 'ai');
                        showToast(`Durasi [${buffName}] berakhir.`);
                        changed = true;
                    } else {
                        stillActive.push(entry);
                    }
                }
                bn.activeBuffs = stillActive;
            }

            bn.activeBuff = bn.activeBuffs[0] || null;
            bn.cooldownMs = 0;

            return changed;
        }

        /* ---------- SISTEM SCROLL EKSKLUSIF REDEEM (DURASI TEMPUR ONLY) ---------- */
        let scrollSaveAccumMs = 0;
        let scrollUseInProgress = false;

        function getActiveScrollBuffs() {
            const sb = typeof worldState !== 'undefined' && worldState && worldState.scrollBuff;
            if (!sb || !Array.isArray(sb.activeBuffs)) return [];
            const out = [];
            for (const entry of sb.activeBuffs) {
                if (!entry || entry.remainingMs <= 0) continue;
                const def = EXCLUSIVE_SCROLL_CATALOG.find(s => s.id === entry.id)
                    || CUSTOM_CONSUMABLE_CATALOG.find(cc => cc.id === entry.id && (cc.effectType === 'atk_flat' || cc.effectType === 'buff'))
                    || POTIONS.find(p => p.id === entry.id && (p.effectType === 'atk_flat' || p.effectType === 'buff'));
                if (!def) continue;
                out.push({
                    ...def,
                    atkFlat: Number(def.atkFlat != null ? def.atkFlat : def.effectValue) || 0,
                    startedAt: entry.startedAt,
                    remainingMs: Math.max(0, Number(entry.remainingMs) || 0)
                });
            }
            return out;
        }

        function processScrollBuffLifecycle(nowMs = Date.now()) {
            if (!worldState) return false;
            if (!worldState.scrollBuff || typeof worldState.scrollBuff !== 'object') {
                worldState.scrollBuff = { activeBuffs: [], lastTickAt: nowMs };
                return true;
            }
            const sb = worldState.scrollBuff;
            if (!Array.isArray(sb.activeBuffs)) sb.activeBuffs = [];

            const lastTick = Number(sb.lastTickAt) || nowMs;
            const dt = Math.max(0, nowMs - lastTick);
            sb.lastTickAt = nowMs;

            let changed = false;
            let expiredAny = false;
            if (dt > 0 && isBantuanTimeRunning() && sb.activeBuffs.length > 0) {
                const durDt = Math.min(dt, 2000);
                sb.activeBuffs.forEach(entry => {
                    if (entry) entry.remainingMs = Math.max(0, Number(entry.remainingMs || 0) - durDt);
                });
                scrollSaveAccumMs += durDt;
                if (scrollSaveAccumMs >= 3000) {
                    scrollSaveAccumMs = 0;
                    changed = true;
                }
            }

            if (sb.activeBuffs.length > 0) {
                const stillActive = [];
                for (const entry of sb.activeBuffs) {
                    if (!entry || entry.remainingMs <= 0) {
                        const def = entry && (EXCLUSIVE_SCROLL_CATALOG.find(s => s.id === entry.id) || CUSTOM_CONSUMABLE_CATALOG.find(cc => cc.id === entry.id) || POTIONS.find(p => p.id === entry.id));
                        const sName = def ? def.name : 'Sihir Scroll';
                        const atkVal = def ? (Number(def.atkFlat != null ? def.atkFlat : def.effectValue) || 0) : 0;
                        addLog(`[SCROLL] Durasi [${sName}] telah berakhir dan lenyap selamanya.${atkVal > 0 ? ` Bonus +${atkVal} ATK dicabut.` : ''}`, 'system');
                        showToast(`⚡ Durasi [${sName}] berakhir${atkVal > 0 ? ` (+${atkVal} ATK dicabut)` : ''}.`);
                        changed = true;
                        expiredAny = true;
                    } else {
                        stillActive.push(entry);
                    }
                }
                sb.activeBuffs = stillActive;
            }

            if (expiredAny && typeof syncBattleVitalsUI === 'function' && worldState.activeBattle && !worldState.activeBattle.finished) {
                syncBattleVitalsUI();
            }

            return changed;
        }

        function useExclusiveScroll(scrollId) {
            if (scrollUseInProgress) return false;
            scrollUseInProgress = true;
            try {
                if (!worldState || !worldState.player) return false;
                const guard = (typeof ALTA_CombatGuard !== 'undefined')
                    ? ALTA_CombatGuard.authorize({ mode: 'consumable', action: 'scroll', itemId: scrollId, minIntervalMs: 120 })
                    : { ok: true, token: '' };
                if (!guard.ok) return false;
                const now = Date.now();
                processScrollBuffLifecycle(now);

                const def = EXCLUSIVE_SCROLL_CATALOG.find(s => s.id === scrollId);
                if (!def) return false;

                const c = worldState.player;
                if (!c.consumables || typeof c.consumables !== 'object') c.consumables = {};
                const qty = Math.max(0, parseInt(c.consumables[scrollId], 10) || 0);
                if (qty <= 0) {
                    showToast(`Stok ${def.name} kosong!`, true);
                    if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                    return false;
                }

                if (!worldState.scrollBuff || typeof worldState.scrollBuff !== 'object') {
                    worldState.scrollBuff = { activeBuffs: [], lastTickAt: now };
                }
                if (!Array.isArray(worldState.scrollBuff.activeBuffs)) worldState.scrollBuff.activeBuffs = [];

                if (worldState.scrollBuff.activeBuffs.some(a => a && a.id === scrollId && a.remainingMs > 0)) {
                    showToast(`${def.icon} ${def.name} masih aktif! Tunggu durasi selesai sebelum memakai lagi.`, true);
                    if (typeof ALTA_SFX !== 'undefined') ALTA_SFX.playUi('error');
                    return false;
                }

                const nextQty = qty - 1;
                if (nextQty <= 0) {
                    delete c.consumables[scrollId];
                } else {
                    c.consumables[scrollId] = nextQty;
                }

                const durMs = Math.max(1000, Number(def.durationMs) || (Number(def.durationSec) || 120) * 1000);
                const durSec = Math.round(durMs / 1000);
                worldState.scrollBuff.activeBuffs.push({
                    id: scrollId,
                    startedAt: now,
                    remainingMs: durMs
                });
                worldState.scrollBuff.lastTickAt = now;

                userTouchedState = true;
                addLog(`[SCROLL] ${c.name} mengaktifkan [${def.name}]! Bonus +${def.atkFlat} ATK aktif selama ${durSec} detik waktu tempur lalu lenyap selamanya.`, 'system');
                if (typeof ALTA_SFX !== 'undefined') {
                    ALTA_SFX.playElement(def.element || 'Petir');
                    ALTA_SFX.playCombat('overdrive');
                }
                showToast(`${def.icon} ${def.name} aktif! +${def.atkFlat} ATK selama ${durSec}d tempur.`);
                flushSave({ userAction: true, forceOverwrite: true });

                if (typeof renderStatic === 'function') renderStatic();
                if (typeof renderCharsExtra === 'function') renderCharsExtra();
                if (typeof updateRealtimeVitals === 'function') updateRealtimeVitals();
                if (typeof syncBattleVitalsUI === 'function' && worldState.activeBattle && !worldState.activeBattle.finished) {
                    syncBattleVitalsUI();
                }
                return true;
            } finally {
                scrollUseInProgress = false;
            }
        }

        function activateBantuanBuff(buffId) {
            const now = Date.now();
            processEventLifecycle(now);
            processBantuanLifecycle(now);

            const bn = worldState.bantuan;
            if (!Array.isArray(bn.activeBuffs)) {
                bn.activeBuffs = bn.activeBuff ? [bn.activeBuff] : [];
            }
            if (!bn.cooldowns || typeof bn.cooldowns !== 'object') {
                bn.cooldowns = {};
            }

            const char = worldState.player;
            const buffDef = BANTUAN_BUFFS.find(b => b.id === buffId);
            if (!buffDef) return;
            const dailyLimit = getDailyBuffLimit(now);

            if (bn.activeBuffs.some(a => a.id === buffId && a.remainingMs > 0)) {
                showToast(`[${buffDef.name}] sedang aktif! Kamu dapat menumpuk buff lain.`, true);
                return;
            }
            if (bn.usedTodayIds.includes(buffId)) {
                showToast(`[${buffDef.name}] sudah digunakan hari ini! Tidak dapat diulang.`, true);
                return;
            }
            if (bn.usedTodayIds.length >= dailyLimit) {
                showToast(`Kuota Bantuan hari ini sudah habis (${dailyLimit}/${dailyLimit})!`, true);
                return;
            }
            const selfCdMs = Number(bn.cooldowns[buffId]) || 0;
            if (selfCdMs > 0) {
                const remSec = Math.ceil(selfCdMs / 1000);
                showToast(`[${buffDef.name}] masih Cooldown (${formatHms(remSec)})!`, true);
                return;
            }

            const beforeSt = computeStats(char);

            bn.usedTodayIds.push(buffId);
            bn.activeBuffs.push({
                id: buffId,
                startedAt: now,
                remainingMs: buffDef.durationSec * 1000
            });
            bn.cooldowns[buffId] = buffDef.cooldownSec * 1000;
            bn.activeBuff = bn.activeBuffs[0] || null;
            bn.cooldownMs = 0;
            bn.lastTickAt = now;

            // Jika Aliran Oksigen Murni aktif, cabut status Kelelahan seketika
            if (buffId === 'pure_oxygen' && char.exhausted) {
                char.exhausted = false;
            }
            // Jika Perisai Ilahi aktif, bersihkan debuff elemen yang menempel
            if (buffId === 'divine_shield' && char.debuffs && char.debuffs.length > 0) {
                char.debuffs = [];
            }

            const afterSt = computeStats(char);
            if (afterSt.maxHp > beforeSt.maxHp) {
                applyHpChange(char, afterSt.maxHp - beforeSt.maxHp, { stats: afterSt });
            }
            if (afterSt.maxMp > beforeSt.maxMp) {
                char.mp = Math.min(afterSt.maxMp, Number((char.mp + (afterSt.maxMp - beforeSt.maxMp)).toFixed(2)));
            }

            const remQuota = Math.max(0, dailyLimit - bn.usedTodayIds.length);
            const activeTotal = bn.activeBuffs.length;
            addLog(`[BANTUAN] ${char.name} mengaktifkan [${buffDef.name}] (Durasi ${buffDef.durationLabel}, CD ${buffDef.cdLabel}). Total buff aktif: ${activeTotal}. Sisa kuota: ${remQuota}/${dailyLimit}.`, 'ai');
            showToast(`✨ [${buffDef.name}] AKTIF! (${activeTotal} buff ditumpuk)`);

            saveState();
            renderStatic();
            if (activeTab === 'dungeon' && dungeonSubTab === 'bantuan') {
                renderBantuanView();
            }
        }

        function formatHms(totalSec) {
            const s = Math.max(0, Math.ceil(totalSec));
            const hrs = Math.floor(s / 3600);
            const mins = Math.floor((s % 3600) / 60);
            const secs = s % 60;
            return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }

        function getSecondsUntilMidnight(nowMs = Date.now()) {
            const now = new Date(nowMs);
            const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
            return Math.max(1, Math.ceil((midnight.getTime() - nowMs) / 1000));
        }

        let bantuanTierFilter = 'all';
        let bantuanCatFilter = 'all';

        function setBantuanTierFilter(tier) {
            bantuanTierFilter = tier;
            renderBantuanView();
        }
        function setBantuanCatFilter(cat) {
            bantuanCatFilter = cat;
            renderBantuanView();
        }

        function renderBantuanView() {
            const now = Date.now();
            renderBatuanView(now);
            const bn = worldState.bantuan;
            const dailyLimit = getDailyBuffLimit(now);
            const usedCount = bn.usedTodayIds.length;
            const remQuota = Math.max(0, dailyLimit - usedCount);
            const activeBuffs = getActiveBantuanBuffs(now);
            const pausePrefix = isBantuanTimeRunning() ? '' : '⏸ ';

            const bonusNoteEl = document.getElementById('bn-event-bonus-note');
            if (bonusNoteEl) {
                const hasBonus = hasBonusBantuanActive(now);
                bonusNoteEl.classList.toggle('hidden', !hasBonus);
                if (hasBonus && worldState.event) {
                    const rem = Math.max(0, worldState.event.expiresAt - now);
                    bonusNoteEl.textContent = `🎁 Bonus Event Aktif: +1 Kuota Bantuan Tambahan (sisa ${formatRemainingDuration(rem)})`;
                }
            }

            setText('bn-quota-badge', `KUOTA: ${remQuota}/${dailyLimit}`);
            setText('bn-reset-countdown', `Reset Harian: ${formatHms(getSecondsUntilMidnight(now))}`);

            const quotaRemEl = document.getElementById('bn-quota-remaining');
            quotaRemEl.textContent = `${remQuota} / ${dailyLimit} Bantuan`;
            quotaRemEl.className = remQuota > 0 ? 'text-emerald-300 font-bold text-sm mt-0.5' : 'text-rose-400 font-bold text-sm mt-0.5';

            const cdStatusEl = document.getElementById('bn-cd-status');
            if (activeBuffs.length > 0) {
                cdStatusEl.textContent = `${activeBuffs.length} BUFF AKTIF (BISA DITUMPUK)`;
                cdStatusEl.className = 'text-amber-300 font-bold text-xs sm:text-sm mt-0.5';
            } else if (remQuota <= 0) {
                cdStatusEl.textContent = 'KUOTA HABIS';
                cdStatusEl.className = 'text-slate-400 font-bold text-sm mt-0.5';
            } else {
                cdStatusEl.textContent = 'SIAP DIGUNAKAN';
                cdStatusEl.className = 'text-cyan-300 font-bold text-sm mt-0.5';
            }

            // Kartu Buff Sedang Aktif (Mendukung Tumpukan Multi-Buff)
            const activeCard = document.getElementById('bn-active-card');
            const stackListEl = document.getElementById('bn-active-stack-list');
            if (activeBuffs.length > 0) {
                activeCard.classList.remove('hidden');
                const primary = activeBuffs[0];
                const remSec = Math.ceil(primary.remainingMs / 1000);
                const pct = Math.max(0, Math.min(100, (primary.remainingMs / (primary.durationSec * 1000)) * 100));
                setText('bn-active-name', `✨ ${primary.name.toUpperCase()} (${primary.tier})`);
                setText('bn-active-timer', pausePrefix + formatHms(remSec));
                setText('bn-active-desc', primary.shortDesc);
                document.getElementById('bn-active-bar').style.width = `${pct}%`;

                if (stackListEl) {
                    const extras = activeBuffs.slice(1);
                    if (extras.length > 0) {
                        stackListEl.classList.remove('hidden');
                        setHtmlIfChanged(stackListEl, extras.map(ex => {
                            const exSec = Math.ceil(ex.remainingMs / 1000);
                            const exPct = Math.max(0, Math.min(100, (ex.remainingMs / (ex.durationSec * 1000)) * 100));
                            return `
                                <div class="space-y-1.5 pt-1.5 border-t border-amber-400/20 first:border-t-0 first:pt-0">
                                    <div class="flex items-center justify-between gap-2">
                                        <span class="text-xs font-extrabold text-amber-200">✨ ${escapeHtml(ex.name.toUpperCase())} (${escapeHtml(ex.tier)})</span>
                                        <span class="text-[11px] font-extrabold px-2 py-0.5 rounded bg-black/60 text-cyan-200 border border-amber-400/50">${pausePrefix}${formatHms(exSec)}</span>
                                    </div>
                                    <p class="text-[11px] text-amber-100/90 leading-snug">${escapeHtml(ex.shortDesc)}</p>
                                    <div class="w-full h-1 bg-black/60 rounded-full overflow-hidden">
                                        <div class="h-full bg-gradient-to-r from-amber-400 to-cyan-300 transition-all duration-300" style="width: ${exPct}%;"></div>
                                    </div>
                                </div>
                            `;
                        }).join(''));
                    } else {
                        stackListEl.classList.add('hidden');
                        setHtmlIfChanged(stackListEl, '');
                    }
                }
            } else {
                activeCard.classList.add('hidden');
                if (stackListEl) {
                    stackListEl.classList.add('hidden');
                    setHtmlIfChanged(stackListEl, '');
                }
            }

            // Kartu Cooldown Global tidak lagi memblokir buff lain
            const cdCard = document.getElementById('bn-cooldown-card');
            if (cdCard) cdCard.classList.add('hidden');

            // Render tombol filter Tier I-V & Kategori
            const tierFilterEl = document.getElementById('bn-tier-filters');
            if (tierFilterEl) {
                const tiers = [
                    { k: 'all', l: 'Semua Tier' },
                    { k: '1', l: 'Tier I' },
                    { k: '2', l: 'Tier II' },
                    { k: '3', l: 'Tier III' },
                    { k: '4', l: 'Tier IV' },
                    { k: '5', l: 'Tier V' }
                ];
                setHtmlIfChanged(tierFilterEl, tiers.map(t =>
                    `<button type="button" onclick="setBantuanTierFilter('${t.k}')" class="update-filter-btn ${bantuanTierFilter === t.k ? 'active' : ''}">${t.l}</button>`
                ).join(''));
            }
            const catFilterEl = document.getElementById('bn-cat-filters');
            if (catFilterEl) {
                const cats = [
                    { k: 'all', l: 'Semua Kategori' },
                    ...BANTUAN_CATEGORIES.map(c => ({ k: c.id, l: `${c.icon} ${c.name.replace('Kategori ', '')}` }))
                ];
                setHtmlIfChanged(catFilterEl, cats.map(c =>
                    `<button type="button" onclick="setBantuanCatFilter('${c.k}')" class="update-filter-btn ${bantuanCatFilter === c.k ? 'active' : ''}">${c.l}</button>`
                ).join(''));
            }

            const filteredBuffs = BANTUAN_BUFFS.filter(b => {
                const matchTier = bantuanTierFilter === 'all' || String(b.tierNum) === bantuanTierFilter;
                const matchCat = bantuanCatFilter === 'all' || b.category === bantuanCatFilter;
                return matchTier && matchCat;
            });
            setText('bn-visible-count', `Menampilkan ${filteredBuffs.length} / ${BANTUAN_BUFFS.length} Buff`);

            // Daftar Buff Terfilter (56 Buff: 6 Klasik + 50 Buff Tier I-V)
            const listBox = document.getElementById('bn-buff-list');
            const catMap = Object.fromEntries(BANTUAN_CATEGORIES.map(c => [c.id, c]));
            setHtmlIfChanged(listBox, filteredBuffs.map(b => {
                const isUsedToday = bn.usedTodayIds.includes(b.id);
                const activeEntry = activeBuffs.find(a => a.id === b.id);
                const isThisActive = Boolean(activeEntry);
                const selfCdMs = (bn.cooldowns && Number(bn.cooldowns[b.id])) ? Number(bn.cooldowns[b.id]) : 0;
                const selfCdSec = selfCdMs > 0 ? Math.ceil(selfCdMs / 1000) : 0;
                const canActivate = !isThisActive && !isUsedToday && remQuota > 0 && selfCdSec <= 0;

                let btnText = activeBuffs.length > 0 ? 'TUMPUK AKTIF' : 'AKTIFKAN';
                let btnClass = 'sys-btn px-3 py-1.5 rounded text-xs font-bold shrink-0';
                let cardBorder = b.isDivine ? 'border-amber-400/70 bg-amber-950/20' : 'border-slate-800 bg-slate-950/85';

                if (isThisActive) {
                    btnText = `AKTIF (${pausePrefix}${formatHms(Math.ceil(activeEntry.remainingMs / 1000))})`;
                    btnClass = 'px-2.5 py-1.5 rounded text-[11px] font-bold bg-amber-500/25 border border-amber-400 text-amber-200 shrink-0';
                    cardBorder = 'border-amber-400 bg-amber-950/35';
                } else if (isUsedToday) {
                    btnText = '🔒 TERPAKAI HARI INI';
                    btnClass = 'px-2.5 py-1.5 rounded text-[10px] font-bold bg-slate-900 border border-slate-700 text-slate-500 cursor-not-allowed shrink-0';
                    cardBorder = 'border-slate-800/70 bg-slate-950/45 opacity-60';
                } else if (remQuota <= 0) {
                    btnText = `KUOTA 0/${dailyLimit}`;
                    btnClass = 'px-2.5 py-1.5 rounded text-[11px] font-bold bg-slate-900 border border-slate-800 text-slate-500 cursor-not-allowed shrink-0';
                } else if (selfCdSec > 0) {
                    btnText = `CD ${formatHms(selfCdSec)}`;
                    btnClass = 'px-2.5 py-1.5 rounded text-[10px] font-bold bg-rose-950/60 border border-rose-500/40 text-rose-300 cursor-not-allowed shrink-0';
                }

                const tierClass = `tier-badge tier-${Math.min(5, Math.max(1, b.tierNum || 1))}`;
                const catInfo = catMap[b.category];
                const catBadge = catInfo ? `<span class="text-[9px] text-slate-400">${catInfo.icon} ${escapeHtml(catInfo.name.replace('Kategori ', ''))}</span>` : '';

                return `
                    <div class="rounded-lg border ${cardBorder} p-3 space-y-2">
                        <div class="flex items-start justify-between gap-2">
                            <div class="min-w-0">
                                <div class="flex flex-wrap items-center gap-1.5">
                                    <span class="font-bold text-sm ${b.isDivine ? 'text-amber-300' : 'text-white'}">${escapeHtml(b.name)}</span>
                                    <span class="${tierClass}">${escapeHtml(b.tier)}</span>
                                    ${catBadge}
                                </div>
                                <div class="text-[10px] text-slate-400 mt-0.5">
                                    Durasi: <span class="text-emerald-300 font-bold">${b.durationLabel} (Ingame)</span> • CD: <span class="text-rose-300 font-bold">${b.cdLabel}</span>
                                </div>
                            </div>
                            <button type="button" onclick="activateBantuanBuff('${b.id}')" ${canActivate ? '' : 'disabled'} class="${btnClass}">
                                ${btnText}
                            </button>
                        </div>
                        <p class="text-[11px] text-slate-300 leading-snug">${escapeHtml(b.shortDesc)}</p>
                    </div>
                `;
            }).join(''));
        }

        /* ==========================================================================
           5. KALKULASI LEVEL (MAX 120, LV 1->2 = 50 EXP), STAT & REGEN REAL-TIME
           ========================================================================== */
        function reqExp(level) {
            const lv = Math.min(MAX_LEVEL, Math.max(1, level));
            if (lv >= MAX_LEVEL) return 0;
            // Tepat 50 EXP di Lv. 1 -> Lv. 2, meningkat progresif sampai Lv. 120
            return 50 * lv + 10 * Math.pow(lv - 1, 2);
        }

        function getUniqueJobBonusSp() {
            const cfg = (typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.getSpConfig === 'function')
                ? ALTA_ECOSYSTEM.getSpConfig()
                : { uniqueJobBonusSp: 1 };
            return Math.max(0, Math.floor(Number(cfg.uniqueJobBonusSp) || 0));
        }

        function getSpGainForLevel(newLevel) {
            const lv = Math.max(1, parseInt(newLevel, 10) || 1);
            const cfg = (typeof ALTA_ECOSYSTEM !== 'undefined' && typeof ALTA_ECOSYSTEM.getSpConfig === 'function')
                ? ALTA_ECOSYSTEM.getSpConfig()
                : { spTier1Gain: 1, spTier2Gain: 2, spTier3Gain: 3, spTier4Gain: 5, milestoneEveryLevels: 0, milestoneBonusSp: 0 };
            let base = cfg.spTier1Gain;
            if (lv >= 101) base = cfg.spTier4Gain;
            else if (lv >= 51) base = cfg.spTier3Gain;
            else if (lv >= 21) base = cfg.spTier2Gain;
            const milestone = (cfg.milestoneEveryLevels > 0 && cfg.milestoneBonusSp > 0 && (lv % cfg.milestoneEveryLevels === 0))
                ? cfg.milestoneBonusSp
                : 0;
            return Math.max(0, base + milestone);
        }

        function getElementMultiplier(attackerEl, defenderEl, isPlayerAttacking = false) {
            if (!ELEMENTS[attackerEl] || !ELEMENTS[defenderEl]) {
                return { mult: 1.0, label: 'NETRAL 1.0x', short: '1.0x' };
            }
            if (attackerEl === defenderEl) {
                return { mult: 0.75, label: 'TAHAN 0.75x', short: '0.75x' };
            }
            if (ELEMENTS[attackerEl].strong.includes(defenderEl)) {
                const activeBuffs = isPlayerAttacking ? getActiveBantuanBuffs() : [];
                const elemBuff = activeBuffs.find(b => b.elementBoostMult);
                if (elemBuff) {
                    return { mult: elemBuff.elementBoostMult, label: `UNGGUL ${elemBuff.elementBoostMult.toFixed(1)}x`, short: `${elemBuff.elementBoostMult.toFixed(1)}x` };
                }
                const adminElemBuff = isPlayerAttacking
                    ? getActiveAdminBuffs().find(ab => String(ab.buffType || '').toLowerCase() === 'bantuan:element_resonance')
                    : null;
                if (adminElemBuff) {
                    const scale = Math.max(0.1, (Number(adminElemBuff.value) || 100) / 100);
                    const boosted = Math.max(1.5, 1.5 + (0.5 * scale));
                    return { mult: boosted, label: `UNGGUL ${boosted.toFixed(1)}x`, short: `${boosted.toFixed(1)}x` };
                }
                return { mult: 1.5, label: 'UNGGUL 1.5x', short: '1.5x' };
            }
            if (ELEMENTS[attackerEl].weak.includes(defenderEl)) {
                return { mult: 0.75, label: 'LEMAH 0.75x', short: '0.75x' };
            }
            return { mult: 1.0, label: 'NETRAL 1.0x', short: '1.0x' };
        }

