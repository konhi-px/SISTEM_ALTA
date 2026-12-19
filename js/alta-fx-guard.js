/* ============================================================================
 * ALTA FX GUARD — VALIDATOR ALLOWLIST "KUNCI MASTER ALTA" (Zero-Dependency)
 * Fail-closed tokenizer/state-machine untuk browser & Worker + Shadow DOM mount.
 * ============================================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else {
        root.AltaFxGuard = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_HTML_BYTES = 4096;
    const MAX_CSS_BYTES = 4096;
    const MAX_NODES = 30;
    const MAX_DEPTH = 6;
    const MAX_KEYFRAMES = 10;

    const ALLOWED_HTML_TAGS = Object.freeze({
        div: 'div',
        span: 'span',
        i: 'i',
        svg: 'svg',
        g: 'g',
        path: 'path',
        circle: 'circle',
        ellipse: 'ellipse',
        rect: 'rect',
        polygon: 'polygon',
        polyline: 'polyline',
        line: 'line',
        defs: 'defs',
        lineargradient: 'linearGradient',
        radialgradient: 'radialGradient',
        stop: 'stop'
    });

    const SVG_TAGS = new Set([
        'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'polygon',
        'polyline', 'line', 'defs', 'linearGradient', 'radialGradient', 'stop'
    ]);

    const VOID_OR_SELF_CLOSE_SVG = new Set([
        'path', 'circle', 'ellipse', 'rect', 'polygon', 'polyline', 'line', 'stop'
    ]);

    const ALLOWED_ATTRS = Object.freeze({
        class: 'class',
        viewbox: 'viewBox',
        xmlns: 'xmlns',
        fill: 'fill',
        stroke: 'stroke',
        'stroke-width': 'stroke-width',
        'stroke-linecap': 'stroke-linecap',
        'stroke-linejoin': 'stroke-linejoin',
        'stroke-dasharray': 'stroke-dasharray',
        d: 'd',
        cx: 'cx',
        cy: 'cy',
        r: 'r',
        rx: 'rx',
        ry: 'ry',
        x: 'x',
        y: 'y',
        x1: 'x1',
        y1: 'y1',
        x2: 'x2',
        y2: 'y2',
        width: 'width',
        height: 'height',
        points: 'points',
        offset: 'offset',
        'stop-color': 'stop-color',
        'stop-opacity': 'stop-opacity',
        opacity: 'opacity',
        transform: 'transform',
        gradientunits: 'gradientUnits',
        gradienttransform: 'gradientTransform',
        'aria-hidden': 'aria-hidden',
        'data-fx': 'data-fx',
        style: 'style'
    });

    const ALLOWED_CSS_PROPS = new Set([
        'position', 'inset', 'top', 'right', 'bottom', 'left',
        'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
        'display', 'background', 'background-color', 'background-image',
        'border', 'border-top', 'border-right', 'border-bottom', 'border-left',
        'border-width', 'border-style', 'border-color', 'border-radius',
        'box-shadow', 'text-shadow', 'filter', 'backdrop-filter',
        'transform', 'transform-origin', 'opacity', 'clip-path', 'mix-blend-mode',
        'animation', 'animation-name', 'animation-duration', 'animation-timing-function',
        'animation-delay', 'animation-iteration-count', 'animation-direction',
        'animation-fill-mode', 'animation-play-state',
        'transition', 'transition-property', 'transition-duration',
        'transition-timing-function', 'transition-delay',
        'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
        'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
        'pointer-events', 'z-index', 'content', 'color', 'will-change', 'box-sizing',
        'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset',
        'stroke-linecap', 'stroke-linejoin'
    ]);

    const FORBIDDEN_VALUE_PATTERNS = [
        { rule: 'FORBIDDEN_URL_FUNC', re: /\burl\s*\(/i, msg: 'Fungsi url() dilarang.' },
        { rule: 'FORBIDDEN_JAVASCRIPT', re: /javascript\s*:/i, msg: 'Skema javascript: dilarang.' },
        { rule: 'FORBIDDEN_VBSCRIPT', re: /vbscript\s*:/i, msg: 'Skema vbscript: dilarang.' },
        { rule: 'FORBIDDEN_DATA_URI', re: /data\s*:/i, msg: 'Skema data: dilarang.' },
        { rule: 'FORBIDDEN_EXPRESSION', re: /expression\s*\(/i, msg: 'expression() dilarang.' },
        { rule: 'FORBIDDEN_BEHAVIOR', re: /behavior\s*:/i, msg: 'behavior: dilarang.' },
        { rule: 'FORBIDDEN_MOZ_BINDING', re: /-moz-binding/i, msg: '-moz-binding dilarang.' }
    ];

    const GRADIENT_FUNC_RE = /^(?:(?:repeating-)?(?:linear|radial|conic)-gradient\s*\(|none$|transparent$)/i;
    const CONTROL_CHAR_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

    function utf8BytesLen(str) {
        if (typeof TextEncoder !== 'undefined') {
            return new TextEncoder().encode(str).length;
        }
        let bytes = 0;
        for (let i = 0; i < str.length; i++) {
            const c = str.charCodeAt(i);
            if (c < 0x80) bytes += 1;
            else if (c < 0x800) bytes += 2;
            else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; i++; }
            else bytes += 3;
        }
        return bytes;
    }

    function safeSkinScopeId(skinId) {
        const clean = String(skinId || 'SKIN').toUpperCase().replace(/[^A-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
        return (clean || 'SKIN').slice(0, 48);
    }

    function escapeAttr(val) {
        return String(val)
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    function escapeText(val) {
        return String(val)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    function pushErr(errors, part, rule, message, snippet) {
        if (errors.length < 30) {
            errors.push({
                part: String(part || 'unknown'),
                rule: String(rule || 'POLICY'),
                message: String(message || 'Melanggar kebijakan Kunci Master ALTA.'),
                snippet: String(snippet || '').slice(0, 80)
            });
        }
    }

    function hasObfuscatedEntity(str) {
        if (!str.includes('&')) return false;
        const entities = str.match(/&[^;\s]*;?/g) || [];
        for (let i = 0; i < entities.length; i++) {
            const ent = entities[i];
            if (ent.startsWith('&#')) return true;
            if (!['&amp;', '&lt;', '&gt;', '&quot;'].includes(ent.toLowerCase())) {
                if (/^&[a-z0-9#]+;?$/i.test(ent)) return true;
            }
        }
        return false;
    }

    function splitTopLevelDeclarations(declStr) {
        const out = [];
        let cur = '';
        let paren = 0;
        let quote = '';
        for (let i = 0; i < declStr.length; i++) {
            const ch = declStr[i];
            if (quote) {
                cur += ch;
                if (ch === quote) quote = '';
                continue;
            }
            if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
            if (ch === '(') { paren++; cur += ch; continue; }
            if (ch === ')') {
                paren--;
                if (paren < 0) return { ok: false, error: 'Tanda kurung ")" tidak seimbang.' };
                cur += ch;
                continue;
            }
            if (ch === ';' && paren === 0) {
                const trimmed = cur.trim();
                if (trimmed) out.push(trimmed);
                cur = '';
                continue;
            }
            cur += ch;
        }
        if (quote) return { ok: false, error: 'Tanda kutip CSS tidak tertutup.' };
        if (paren !== 0) return { ok: false, error: 'Tanda kurung CSS tidak tertutup.' };
        const tail = cur.trim();
        if (tail) out.push(tail);
        return { ok: true, items: out };
    }

    function validateCssDeclarations(declStr, keyframeMap, errors, partLabel) {
        const splitRes = splitTopLevelDeclarations(declStr);
        if (!splitRes.ok) {
            pushErr(errors, partLabel, 'CSS_SYNTAX', splitRes.error, declStr);
            return '';
        }
        const safeDecls = [];
        for (let i = 0; i < splitRes.items.length; i++) {
            const rawDecl = splitRes.items[i];
            const colonIdx = rawDecl.indexOf(':');
            if (colonIdx <= 0) {
                pushErr(errors, partLabel, 'CSS_SYNTAX', 'Deklarasi CSS tidak valid (harus property: value).', rawDecl);
                continue;
            }
            const prop = rawDecl.slice(0, colonIdx).trim().toLowerCase();
            let val = rawDecl.slice(colonIdx + 1).trim();
            if (!/^[a-z-]+$/.test(prop)) {
                pushErr(errors, partLabel, 'CSS_PROP_INVALID', `Nama properti CSS tidak valid: "${prop}".`, rawDecl);
                continue;
            }
            if (!ALLOWED_CSS_PROPS.has(prop)) {
                pushErr(errors, partLabel, 'CSS_PROP_DENIED', `Properti CSS "${prop}" tidak masuk allowlist.`, rawDecl);
                continue;
            }
            if (!val) {
                pushErr(errors, partLabel, 'CSS_VALUE_EMPTY', `Nilai properti "${prop}" kosong.`, rawDecl);
                continue;
            }
            let denied = false;
            for (let p = 0; p < FORBIDDEN_VALUE_PATTERNS.length; p++) {
                const pat = FORBIDDEN_VALUE_PATTERNS[p];
                if (pat.re.test(val)) {
                    pushErr(errors, partLabel, pat.rule, pat.msg, rawDecl);
                    denied = true;
                    break;
                }
            }
            if (denied) continue;

            if (prop === 'position') {
                const lv = val.toLowerCase();
                if (lv !== 'relative' && lv !== 'absolute') {
                    pushErr(errors, partLabel, 'CSS_POSITION_DENIED', `position: "${val}" dilarang (hanya relative/absolute).`, rawDecl);
                    continue;
                }
                val = lv;
            } else if (prop === 'z-index') {
                if (!/^-?\d+$/.test(val)) {
                    pushErr(errors, partLabel, 'CSS_ZINDEX_DENIED', 'z-index wajib bilangan bulat.', rawDecl);
                    continue;
                }
                const z = parseInt(val, 10);
                if (z < -1 || z > 5) {
                    pushErr(errors, partLabel, 'CSS_ZINDEX_RANGE', `z-index ${z} di luar batas aman (-1 hingga 5).`, rawDecl);
                    continue;
                }
            } else if (prop === 'background-image') {
                if (!GRADIENT_FUNC_RE.test(val)) {
                    pushErr(errors, partLabel, 'CSS_BG_IMAGE_DENIED', 'background-image hanya mengizinkan fungsi gradient atau none.', rawDecl);
                    continue;
                }
            } else if (prop === 'content') {
                if (!/^(?:none|normal|""|''|"[^"()\\]{0,24}"|'[^'()\\]{0,24}')$/i.test(val)) {
                    pushErr(errors, partLabel, 'CSS_CONTENT_DENIED', 'content: dengan fungsi atau teks panjang dilarang.', rawDecl);
                    continue;
                }
            } else if (prop === 'pointer-events') {
                if (val.toLowerCase() !== 'none') {
                    pushErr(errors, partLabel, 'CSS_POINTER_DENIED', 'pointer-events wajib bernilai none agar tidak memblokir klik game.', rawDecl);
                    continue;
                }
                val = 'none';
            } else if (prop === 'animation-name') {
                const parts = val.split(',').map(s => s.trim()).filter(Boolean);
                const mapped = parts.map(nm => {
                    if (nm.toLowerCase() === 'none') return 'none';
                    if (keyframeMap && keyframeMap[nm]) return keyframeMap[nm];
                    pushErr(errors, partLabel, 'CSS_KEYFRAME_UNKNOWN', `@keyframes "${nm}" tidak didefinisikan dalam skin ini.`, rawDecl);
                    return null;
                });
                if (mapped.some(x => x === null)) continue;
                val = mapped.join(', ');
            } else if (prop === 'animation') {
                if (keyframeMap) {
                    val = val.replace(/\b([a-zA-Z_-][a-zA-Z0-9_-]*)\b/g, (m) => (keyframeMap[m] ? keyframeMap[m] : m));
                }
            }

            if (val.includes('{') || val.includes('}') || val.includes('<') || val.includes('>')) {
                pushErr(errors, partLabel, 'CSS_VALUE_INJECTION', 'Karakter berbahaya terdeteksi pada nilai CSS.', rawDecl);
                continue;
            }
            safeDecls.push(`${prop}: ${val}`);
        }
        return safeDecls.join('; ');
    }

    function validateAndScopeCss(rawCss, scopeId, errors) {
        const css = String(rawCss || '');
        const bytes = utf8BytesLen(css);
        if (bytes > MAX_CSS_BYTES) {
            pushErr(errors, 'css', 'CSS_SIZE_LIMIT', `Ukuran customCss (${bytes} B) melebihi batas ${MAX_CSS_BYTES} B.`, css.slice(0, 60));
            return { scopedCss: '', keyframes: 0, bytes };
        }
        if (!css.trim()) return { scopedCss: '', keyframes: 0, bytes };

        if (CONTROL_CHAR_RE.test(css)) {
            pushErr(errors, 'css', 'CSS_CONTROL_CHAR', 'Null byte atau karakter kontrol dilarang di CSS.', '');
            return { scopedCss: '', keyframes: 0, bytes };
        }
        if (css.includes('\\')) {
            pushErr(errors, 'css', 'CSS_ESCAPE_DENIED', 'Karakter escape backslash (\\) dilarang di CSS untuk mencegah obfuscation.', css);
            return { scopedCss: '', keyframes: 0, bytes };
        }
        if (/\/\*[\s\S]*?\*\//.test(css) || css.includes('/*') || css.includes('*/')) {
            pushErr(errors, 'css', 'CSS_COMMENT_DENIED', 'Komentar CSS (/* */) dilarang agar parsing tetap ketat.', css);
            return { scopedCss: '', keyframes: 0, bytes };
        }
        if (/@\s*(?:import|charset|font-face|namespace|supports|media|page|document|layer|container)/i.test(css)) {
            pushErr(errors, 'css', 'CSS_ATRULE_DENIED', 'At-rule (@import, @charset, @font-face, dll.) dilarang.', css);
            return { scopedCss: '', keyframes: 0, bytes };
        }
        if (/\b(?:expression\s*\(|behavior\s*:|-moz-binding|javascript\s*:|vbscript\s*:|data\s*:|url\s*\()/i.test(css)) {
            pushErr(errors, 'css', 'CSS_FORBIDDEN_TOKEN', 'Token berbahaya (url/expression/javascript/data/behavior) ditemukan di CSS.', css);
            return { scopedCss: '', keyframes: 0, bytes };
        }

        const blocks = [];
        let i = 0;
        const n = css.length;
        while (i < n) {
            while (i < n && /\s/.test(css[i])) i++;
            if (i >= n) break;
            const openIdx = css.indexOf('{', i);
            if (openIdx === -1) {
                pushErr(errors, 'css', 'CSS_BRACE_UNCLOSED', 'Struktur blok CSS tidak valid (kurung kurawal tidak lengkap).', css.slice(i, i + 60));
                break;
            }
            const header = css.slice(i, openIdx).trim();
            if (!header) {
                pushErr(errors, 'css', 'CSS_SELECTOR_EMPTY', 'Selector CSS kosong.', '');
                break;
            }
            if (header.includes('}')) {
                pushErr(errors, 'css', 'CSS_BRACE_MISMATCH', 'Kurung kurawal penutup "}" tidak seimbang.', header);
                break;
            }
            let depth = 1;
            let j = openIdx + 1;
            while (j < n && depth > 0) {
                if (css[j] === '{') depth++;
                else if (css[j] === '}') depth--;
                j++;
            }
            if (depth !== 0) {
                pushErr(errors, 'css', 'CSS_BRACE_UNCLOSED', 'Blok CSS tidak tertutup dengan "}".', header);
                break;
            }
            const body = css.slice(openIdx + 1, j - 1).trim();
            blocks.push({ header, body });
            i = j;
        }

        const keyframeMap = Object.create(null);
        const keyframeBlocks = [];
        const ruleBlocks = [];
        let keyframesCount = 0;

        for (let b = 0; b < blocks.length; b++) {
            const blk = blocks[b];
            if (blk.header.startsWith('@')) {
                const m = blk.header.match(/^@keyframes\s+([a-zA-Z_-][a-zA-Z0-9_-]*)$/i);
                if (!m) {
                    pushErr(errors, 'css', 'CSS_ATRULE_DENIED', `At-rule "${blk.header}" dilarang (hanya @keyframes valid).`, blk.header);
                    continue;
                }
                keyframesCount++;
                if (keyframesCount > MAX_KEYFRAMES) {
                    pushErr(errors, 'css', 'CSS_KEYFRAMES_LIMIT', `Jumlah @keyframes melebihi batas maks ${MAX_KEYFRAMES}.`, blk.header);
                    continue;
                }
                const origName = m[1];
                const kfPrefix = `kf-${scopeId}-`;
                keyframeMap[origName] = origName.startsWith(kfPrefix) ? origName : `${kfPrefix}${origName}`;
                keyframeBlocks.push({ origName, scopedName: keyframeMap[origName], body: blk.body });
            } else {
                ruleBlocks.push(blk);
            }
        }

        const scopedOut = [];
        const scopePrefix = `.fx-${scopeId}`;

        for (let k = 0; k < keyframeBlocks.length; k++) {
            const kf = keyframeBlocks[k];
            const inner = [];
            let p = 0;
            while (p < kf.body.length) {
                while (p < kf.body.length && /\s/.test(kf.body[p])) p++;
                if (p >= kf.body.length) break;
                const ob = kf.body.indexOf('{', p);
                const cb = ob === -1 ? -1 : kf.body.indexOf('}', ob + 1);
                if (ob === -1 || cb === -1) {
                    pushErr(errors, 'css', 'CSS_KEYFRAME_SYNTAX', 'Step @keyframes tidak valid.', kf.body.slice(p, p + 60));
                    break;
                }
                const stepSel = kf.body.slice(p, ob).trim();
                if (!/^(?:(?:from|to|\d{1,3}(?:\.\d+)?%)(?:\s*,\s*(?:from|to|\d{1,3}(?:\.\d+)?%))*)$/i.test(stepSel)) {
                    pushErr(errors, 'css', 'CSS_KEYFRAME_STEP', `Selector step @keyframes tidak valid: "${stepSel}".`, stepSel);
                    p = cb + 1;
                    continue;
                }
                const stepBody = kf.body.slice(ob + 1, cb).trim();
                const safeStep = validateCssDeclarations(stepBody, null, errors, 'css');
                if (safeStep) inner.push(`  ${stepSel} { ${safeStep}; }`);
                p = cb + 1;
            }
            if (inner.length > 0) {
                scopedOut.push(`@keyframes ${kf.scopedName} {\n${inner.join('\n')}\n}`);
            }
        }

        for (let r = 0; r < ruleBlocks.length; r++) {
            const rb = ruleBlocks[r];
            if (rb.body.includes('{') || rb.body.includes('}')) {
                pushErr(errors, 'css', 'CSS_NESTING_DENIED', 'Nesting CSS tidak didukung.', rb.header);
                continue;
            }
            const rawSelectors = rb.header.split(',').map(s => s.trim()).filter(Boolean);
            const scopedSels = [];
            for (let s = 0; s < rawSelectors.length; s++) {
                const sel = rawSelectors[s];
                if (/(?:^|[\s>+~])(?:html|body|:root|:host|script|iframe|style)(?:$|[\s>+~.:#\[])/i.test(sel)) {
                    pushErr(errors, 'css', 'CSS_SELECTOR_DENIED', `Selector global "${sel}" dilarang.`, sel);
                    continue;
                }
                if (/[<>;"'\\]|url\s*\(/i.test(sel)) {
                    pushErr(errors, 'css', 'CSS_SELECTOR_INVALID', `Selector "${sel}" mengandung karakter dilarang.`, sel);
                    continue;
                }
                if (!/^[a-zA-Z0-9\s._\->+~:*(),=^$|"\[\]]+$/.test(sel) || sel.includes('(')) {
                    pushErr(errors, 'css', 'CSS_SELECTOR_INVALID', `Format selector "${sel}" tidak diizinkan.`, sel);
                    continue;
                }
                if (sel === scopePrefix || sel.startsWith(`${scopePrefix} `) || sel.startsWith(`${scopePrefix}:`) || sel.startsWith(`${scopePrefix}.`)) {
                    scopedSels.push(sel);
                } else {
                    scopedSels.push(`${scopePrefix} ${sel}`);
                }
            }
            if (!scopedSels.length) continue;
            const safeBody = validateCssDeclarations(rb.body, keyframeMap, errors, 'css');
            if (safeBody) {
                scopedOut.push(`${scopedSels.join(', ')} { ${safeBody}; }`);
            }
        }

        return { scopedCss: scopedOut.join('\n'), keyframes: keyframesCount, bytes };
    }

    function validateAndSanitizeHtml(rawHtml, errors) {
        const html = String(rawHtml || '');
        const bytes = utf8BytesLen(html);
        if (bytes > MAX_HTML_BYTES) {
            pushErr(errors, 'html', 'HTML_SIZE_LIMIT', `Ukuran customHtml (${bytes} B) melebihi batas ${MAX_HTML_BYTES} B.`, html.slice(0, 60));
            return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
        }
        if (!html.trim()) return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };

        if (CONTROL_CHAR_RE.test(html)) {
            pushErr(errors, 'html', 'HTML_CONTROL_CHAR', 'Null byte atau karakter kontrol dilarang di HTML.', '');
            return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
        }
        if (html.includes('<!--') || html.includes('-->')) {
            pushErr(errors, 'html', 'HTML_COMMENT_DENIED', 'HTML comment (<!-- -->) dilarang.', '<!-- -->');
            return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
        }
        if (/<!\[CDATA\[|<!doctype|<\?/i.test(html)) {
            pushErr(errors, 'html', 'HTML_DIRECTIVE_DENIED', 'Deklarasi <!DOCTYPE>, CDATA, atau <? ?> dilarang.', html.slice(0, 40));
            return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
        }
        if (hasObfuscatedEntity(html)) {
            pushErr(errors, 'html', 'HTML_ENTITY_OBFUSCATION', 'Encoding entity HTML (&#... / entity khusus) dilarang.', html.slice(0, 60));
            return { sanitizedHtml: '', nodes: 0, maxDepth: 0, bytes };
        }

        const out = [];
        const stack = [];
        let nodes = 0;
        let maxDepth = 0;
        let i = 0;
        const n = html.length;

        while (i < n) {
            const lt = html.indexOf('<', i);
            if (lt === -1) {
                const txt = html.slice(i);
                if (txt.trim()) {
                    if (/javascript\s*:|vbscript\s*:|data\s*:/i.test(txt)) {
                        pushErr(errors, 'html', 'HTML_TEXT_DANGEROUS', 'Teks mengandung skema berbahaya.', txt);
                    }
                    out.push(escapeText(txt));
                }
                break;
            }
            if (lt > i) {
                const txt = html.slice(i, lt);
                if (txt.trim()) {
                    if (/javascript\s*:|vbscript\s*:|data\s*:/i.test(txt)) {
                        pushErr(errors, 'html', 'HTML_TEXT_DANGEROUS', 'Teks mengandung skema berbahaya.', txt);
                    }
                    out.push(escapeText(txt));
                }
            }

            if (lt + 1 >= n) {
                pushErr(errors, 'html', 'HTML_TAG_INCOMPLETE', 'Tag "<" tidak selesai.', html.slice(lt));
                break;
            }

            if (html[lt + 1] === '/') {
                const gt = html.indexOf('>', lt + 2);
                if (gt === -1) {
                    pushErr(errors, 'html', 'HTML_TAG_UNCLOSED', 'Tag penutup tidak memiliki ">".', html.slice(lt, lt + 40));
                    break;
                }
                const rawClose = html.slice(lt + 2, gt).trim();
                const closeKey = rawClose.toLowerCase();
                if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(rawClose)) {
                    pushErr(errors, 'html', 'HTML_CLOSE_INVALID', `Tag penutup tidak valid: </${rawClose}>.`, html.slice(lt, gt + 1));
                    i = gt + 1;
                    continue;
                }
                const canonClose = ALLOWED_HTML_TAGS[closeKey];
                if (!canonClose) {
                    pushErr(errors, 'html', 'HTML_TAG_DENIED', `Tag <${rawClose}> tidak masuk allowlist.`, html.slice(lt, gt + 1));
                    i = gt + 1;
                    continue;
                }
                if (!stack.length || stack[stack.length - 1] !== canonClose) {
                    pushErr(errors, 'html', 'HTML_TAG_MISMATCH', `Tag penutup </${canonClose}> tidak cocok dengan tag terbuka.`, html.slice(lt, gt + 1));
                    i = gt + 1;
                    continue;
                }
                stack.pop();
                out.push(`</${canonClose}>`);
                i = gt + 1;
                continue;
            }

            let j = lt + 1;
            while (j < n && /[a-zA-Z0-9-]/.test(html[j])) j++;
            const rawTag = html.slice(lt + 1, j);
            if (!rawTag) {
                pushErr(errors, 'html', 'HTML_TAG_INVALID', 'Karakter "<" tidak diikuti nama tag yang valid.', html.slice(lt, lt + 25));
                break;
            }
            const tagKey = rawTag.toLowerCase();
            const canonTag = ALLOWED_HTML_TAGS[tagKey];
            if (!canonTag) {
                pushErr(errors, 'html', 'HTML_TAG_DENIED', `Tag <${rawTag}> dilarang oleh Kunci Master ALTA.`, html.slice(lt, Math.min(n, lt + 40)));
                const skipGt = html.indexOf('>', j);
                if (skipGt === -1) break;
                i = skipGt + 1;
                continue;
            }

            nodes++;
            if (nodes > MAX_NODES) {
                pushErr(errors, 'html', 'HTML_NODES_LIMIT', `Jumlah elemen DOM (${nodes}) melebihi batas maks ${MAX_NODES}.`, `<${rawTag}>`);
                break;
            }

            const seenAttrs = new Set();
            const safeAttrs = [];
            let selfClosing = false;
            let tagClosed = false;

            while (j < n) {
                while (j < n && /\s/.test(html[j])) j++;
                if (j >= n) break;
                if (html[j] === '>') {
                    tagClosed = true;
                    j++;
                    break;
                }
                if (html[j] === '/' && html[j + 1] === '>') {
                    selfClosing = true;
                    tagClosed = true;
                    j += 2;
                    break;
                }
                const nameStart = j;
                while (j < n && /[a-zA-Z0-9_:-]/.test(html[j])) j++;
                const rawAttr = html.slice(nameStart, j);
                if (!rawAttr) {
                    pushErr(errors, 'html', 'HTML_ATTR_INVALID', `Sintaks atribut tidak valid di tag <${canonTag}>.`, html.slice(nameStart, nameStart + 30));
                    tagClosed = false;
                    break;
                }
                const attrKey = rawAttr.toLowerCase();
                if (attrKey.startsWith('on')) {
                    pushErr(errors, 'html', 'HTML_EVENT_HANDLER_DENIED', `Atribut event handler "${rawAttr}" dilarang.`, rawAttr);
                } else if (['href', 'xlink:href', 'src', 'srcdoc', 'formaction', 'id'].includes(attrKey)) {
                    pushErr(errors, 'html', 'HTML_ATTR_DENIED', `Atribut "${rawAttr}" dilarang oleh Kunci Master ALTA.`, rawAttr);
                } else if (!ALLOWED_ATTRS[attrKey]) {
                    pushErr(errors, 'html', 'HTML_ATTR_DENIED', `Atribut "${rawAttr}" tidak masuk allowlist.`, rawAttr);
                }
                if (seenAttrs.has(attrKey)) {
                    pushErr(errors, 'html', 'HTML_ATTR_DUP', `Atribut ganda "${rawAttr}" dilarang.`, rawAttr);
                }
                seenAttrs.add(attrKey);

                while (j < n && /\s/.test(html[j])) j++;
                if (html[j] !== '=') {
                    pushErr(errors, 'html', 'HTML_ATTR_VALUE_MISSING', `Atribut "${rawAttr}" wajib memiliki nilai bertanda kutip.`, rawAttr);
                    continue;
                }
                j++;
                while (j < n && /\s/.test(html[j])) j++;
                let attrVal = '';
                const q = html[j];
                if (q === '"' || q === "'") {
                    j++;
                    const valEnd = html.indexOf(q, j);
                    if (valEnd === -1) {
                        pushErr(errors, 'html', 'HTML_ATTR_UNCLOSED', `Nilai atribut "${rawAttr}" tidak memiliki penutup kutip.`, rawAttr);
                        break;
                    }
                    attrVal = html.slice(j, valEnd);
                    j = valEnd + 1;
                } else {
                    pushErr(errors, 'html', 'HTML_ATTR_UNQUOTED', `Atribut "${rawAttr}" wajib memakai tanda kutip ("..." atau '...').`, rawAttr);
                    while (j < n && !/[\s/>]/.test(html[j])) j++;
                    continue;
                }

                if (ALLOWED_ATTRS[attrKey]) {
                    const canonAttr = ALLOWED_ATTRS[attrKey];
                    if (CONTROL_CHAR_RE.test(attrVal)) {
                        pushErr(errors, 'html', 'HTML_ATTR_CONTROL_CHAR', `Karakter kontrol dilarang di atribut "${canonAttr}".`, attrVal);
                        continue;
                    }
                    if (canonAttr === 'style') {
                        const safeStyle = validateCssDeclarations(attrVal, null, errors, 'html');
                        if (safeStyle) safeAttrs.push(`style="${escapeAttr(safeStyle)}"`);
                    } else if (canonAttr === 'xmlns') {
                        if (attrVal.trim() !== 'http://www.w3.org/2000/svg') {
                            pushErr(errors, 'html', 'HTML_XMLNS_DENIED', 'xmlns hanya mengizinkan http://www.w3.org/2000/svg.', attrVal);
                            continue;
                        }
                        safeAttrs.push('xmlns="http://www.w3.org/2000/svg"');
                    } else if (canonAttr === 'class') {
                        if (!/^[a-zA-Z0-9_\-\s]{1,80}$/.test(attrVal)) {
                            pushErr(errors, 'html', 'HTML_CLASS_INVALID', 'Nilai class hanya boleh huruf, angka, spasi, _ dan -.', attrVal);
                            continue;
                        }
                        safeAttrs.push(`class="${escapeAttr(attrVal.trim())}"`);
                    } else {
                        let bad = false;
                        for (let p = 0; p < FORBIDDEN_VALUE_PATTERNS.length; p++) {
                            if (FORBIDDEN_VALUE_PATTERNS[p].re.test(attrVal)) {
                                pushErr(errors, 'html', FORBIDDEN_VALUE_PATTERNS[p].rule, `Atribut "${canonAttr}": ${FORBIDDEN_VALUE_PATTERNS[p].msg}`, attrVal);
                                bad = true;
                                break;
                            }
                        }
                        if (bad) continue;
                        if (/[<>]/.test(attrVal)) {
                            pushErr(errors, 'html', 'HTML_ATTR_INJECTION', `Atribut "${canonAttr}" tidak boleh mengandung < atau >.`, attrVal);
                            continue;
                        }
                        safeAttrs.push(`${canonAttr}="${escapeAttr(attrVal)}"`);
                    }
                }
            }

            if (!tagClosed) {
                pushErr(errors, 'html', 'HTML_TAG_UNCLOSED', `Tag <${canonTag}> tidak ditutup dengan ">".`, `<${canonTag}`);
                break;
            }

            if (selfClosing) {
                if (!VOID_OR_SELF_CLOSE_SVG.has(canonTag) && canonTag !== 'div' && canonTag !== 'span' && canonTag !== 'i') {
                    // allow self-closing SVG shapes and empty containers if desired
                }
                const nextDepth = stack.length + 1;
                if (nextDepth > maxDepth) maxDepth = nextDepth;
                if (nextDepth > MAX_DEPTH) {
                    pushErr(errors, 'html', 'HTML_DEPTH_LIMIT', `Kedalaman nesting (${nextDepth}) melebihi batas maks ${MAX_DEPTH}.`, `<${canonTag}/>`);
                }
                out.push(`<${canonTag}${safeAttrs.length ? ' ' + safeAttrs.join(' ') : ''}></${canonTag}>`);
            } else {
                stack.push(canonTag);
                if (stack.length > maxDepth) maxDepth = stack.length;
                if (stack.length > MAX_DEPTH) {
                    pushErr(errors, 'html', 'HTML_DEPTH_LIMIT', `Kedalaman nesting (${stack.length}) melebihi batas maks ${MAX_DEPTH}.`, `<${canonTag}>`);
                }
                out.push(`<${canonTag}${safeAttrs.length ? ' ' + safeAttrs.join(' ') : ''}>`);
            }
            i = j;
        }

        if (stack.length > 0) {
            pushErr(errors, 'html', 'HTML_TAG_UNCLOSED', `Tag belum tertutup: ${stack.map(t => `<${t}>`).join(', ')}.`, stack[stack.length - 1]);
        }

        return { sanitizedHtml: out.join(''), nodes, maxDepth, bytes };
    }

    function validateSkinFx(input, options = {}) {
        const src = (input && typeof input === 'object') ? input : {};
        const skinId = safeSkinScopeId(src.skinId || options.skinId || 'SKIN');
        const customHtml = String(src.customHtml || '');
        const customCss = String(src.customCss || '');
        const errors = [];

        const htmlRes = validateAndSanitizeHtml(customHtml, errors);
        const cssRes = validateAndScopeCss(customCss, skinId, errors);

        const ok = errors.length === 0;
        return {
            ok,
            skinId,
            sanitizedHtml: ok ? htmlRes.sanitizedHtml : '',
            scopedCss: ok ? cssRes.scopedCss : '',
            errors,
            stats: {
                bytes: htmlRes.bytes + cssRes.bytes,
                htmlBytes: htmlRes.bytes,
                cssBytes: cssRes.bytes,
                nodes: htmlRes.nodes,
                maxDepth: htmlRes.maxDepth,
                keyframes: cssRes.keyframes
            }
        };
    }

    async function computeFxHashHex(skinId, sanitizedHtml, scopedCss) {
        const scopeId = safeSkinScopeId(skinId);
        const payload = `${scopeId}|${String(sanitizedHtml || '')}|${String(scopedCss || '')}`;
        if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
            const bytes = new TextEncoder().encode(payload);
            const buf = await crypto.subtle.digest('SHA-256', bytes);
            return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
        }
        return '';
    }

    function cloneValidatedNode(srcNode, doc, inSvg) {
        if (!srcNode) return null;
        if (srcNode.nodeType === 3) {
            return doc.createTextNode(srcNode.textContent || '');
        }
        if (srcNode.nodeType !== 1) return null;
        const rawTag = String(srcNode.tagName || '').toLowerCase();
        const canonTag = ALLOWED_HTML_TAGS[rawTag];
        if (!canonTag) return null;
        const isSvgNode = inSvg || SVG_TAGS.has(canonTag);
        const el = isSvgNode
            ? doc.createElementNS('http://www.w3.org/2000/svg', canonTag)
            : doc.createElement(canonTag);
        const attrs = srcNode.attributes || [];
        for (let i = 0; i < attrs.length; i++) {
            const a = attrs[i];
            const ak = String(a.name || '').toLowerCase();
            if (!ALLOWED_ATTRS[ak]) continue;
            const canonAttr = ALLOWED_ATTRS[ak];
            const val = String(a.value || '');
            if (canonAttr === 'xmlns' && val !== 'http://www.w3.org/2000/svg') continue;
            if (FORBIDDEN_VALUE_PATTERNS.some(p => p.re.test(val))) continue;
            el.setAttribute(canonAttr, val);
        }
        const children = srcNode.childNodes || [];
        for (let c = 0; c < children.length; c++) {
            const childClone = cloneValidatedNode(children[c], doc, isSvgNode);
            if (childClone) el.appendChild(childClone);
        }
        return el;
    }

    function clearFxLayer(hostEl) {
        if (!hostEl) return;
        const existing = hostEl.querySelectorAll('[data-alta-fx-layer="1"]');
        existing.forEach(n => n.remove());
        hostEl.style.removeProperty('--alta-fx-accent');
        if (hostEl.dataset) delete hostEl.dataset.altaFxStatus;
    }

    function applyFallbackAura(hostEl, accentColor) {
        if (!hostEl) return;
        const safeColor = /^#[0-9a-fA-F]{6}$/.test(String(accentColor || '')) ? String(accentColor) : '#f5c542';
        hostEl.style.boxShadow = `0 0 12px ${safeColor}66, inset 0 0 6px ${safeColor}33`;
        hostEl.style.borderColor = safeColor;
    }

    async function mountSafeFxShadow(hostEl, skin) {
        if (!hostEl || typeof document === 'undefined' || typeof DOMParser === 'undefined') {
            return { mounted: false, fallback: true, reason: 'NO_DOM' };
        }
        clearFxLayer(hostEl);
        if (!skin || typeof skin !== 'object') {
            hostEl.style.boxShadow = '';
            return { mounted: false, fallback: false, reason: 'NO_SKIN' };
        }
        const mode = String(skin.fxMode || 'preset').toLowerCase();
        if (mode !== 'custom') {
            applyFallbackAura(hostEl, skin.accentColor);
            return { mounted: false, fallback: true, reason: 'PRESET_MODE' };
        }

        const scopeId = safeSkinScopeId(skin.id || skin.skinId || 'SKIN');
        const customHtml = String(skin.sanitizedHtml !== undefined ? skin.sanitizedHtml : (skin.customHtml || ''));
        const customCss = String(skin.scopedCss !== undefined ? skin.scopedCss : (skin.customCss || ''));
        const expectedHash = String(skin.fxHash || '').trim().toLowerCase();

        // 1. Wajib cocokkan SHA-256 fxHash segel server (anti-tamper lokal)
        if (!expectedHash || !/^[0-9a-f]{64}$/.test(expectedHash)) {
            applyFallbackAura(hostEl, skin.accentColor);
            if (hostEl.dataset) hostEl.dataset.altaFxStatus = 'fallback_missing_hash';
            return { mounted: false, fallback: true, reason: 'MISSING_HASH' };
        }
        const actualHash = await computeFxHashHex(scopeId, customHtml, customCss);
        if (!actualHash || actualHash !== expectedHash) {
            applyFallbackAura(hostEl, skin.accentColor);
            if (hostEl.dataset) hostEl.dataset.altaFxStatus = 'fallback_hash_mismatch';
            return { mounted: false, fallback: true, reason: 'HASH_MISMATCH' };
        }

        // 2. Wajib jalankan ulang validateSkinFx() di client
        const check = validateSkinFx({ skinId: scopeId, customHtml, customCss });
        if (!check.ok) {
            applyFallbackAura(hostEl, skin.accentColor);
            if (hostEl.dataset) hostEl.dataset.altaFxStatus = 'fallback_policy_fail';
            return { mounted: false, fallback: true, reason: 'POLICY_FAIL', errors: check.errors };
        }

        // 3. Render ke Shadow DOM closed via DOMParser + allowlist node cloning (bukan raw innerHTML)
        const cs = typeof getComputedStyle === 'function' ? getComputedStyle(hostEl) : null;
        if (cs && cs.position === 'static') hostEl.style.position = 'relative';

        const layer = document.createElement('span');
        layer.setAttribute('data-alta-fx-layer', '1');
        layer.setAttribute('aria-hidden', 'true');
        layer.style.cssText = 'position:absolute;inset:-4px;pointer-events:none;overflow:hidden;contain:strict;border-radius:inherit;z-index:1;';

        const shadow = layer.attachShadow({ mode: 'closed' });
        const styleEl = document.createElement('style');
        styleEl.textContent = `:host{position:absolute;inset:0;pointer-events:none;overflow:hidden;contain:strict;display:block;}\n.fx-${scopeId}{position:relative;width:100%;height:100%;pointer-events:none;overflow:hidden;display:flex;align-items:center;justify-content:center;}\n${check.scopedCss}`;
        shadow.appendChild(styleEl);

        const wrap = document.createElement('div');
        wrap.className = `fx-${scopeId}`;

        const parsed = new DOMParser().parseFromString(`<!DOCTYPE html><body>${check.sanitizedHtml}</body>`, 'text/html');
        const bodyNodes = (parsed && parsed.body) ? parsed.body.childNodes : [];
        for (let i = 0; i < bodyNodes.length; i++) {
            const cloned = cloneValidatedNode(bodyNodes[i], document, false);
            if (cloned) wrap.appendChild(cloned);
        }
        shadow.appendChild(wrap);
        hostEl.appendChild(layer);
        applyFallbackAura(hostEl, skin.accentColor);
        if (hostEl.dataset) hostEl.dataset.altaFxStatus = 'mounted_shadow';
        return { mounted: true, fallback: false, reason: 'OK' };
    }

    const SAMPLE_SNIPPETS = Object.freeze({
        runeRing: {
            label: 'Contoh Cincin Rune Emas',
            html: `<svg class="rune-ring" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <circle class="ring-outer" cx="50" cy="50" r="44" fill="none" stroke="#f5c542" stroke-width="2.5" stroke-dasharray="10 6" />
  <circle class="ring-inner" cx="50" cy="50" r="35" fill="none" stroke="#fde68a" stroke-width="1.5" stroke-dasharray="4 5" opacity="0.85" />
  <polygon class="rune-star" points="50,4 54,14 46,14" fill="#facc15" />
</svg>`,
            css: `.rune-ring {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  filter: drop-shadow(0 0 5px #f5c542);
  animation: runeSpin 8s linear infinite;
}
.ring-inner {
  transform-origin: center;
  animation: runePulse 2.4s ease-in-out infinite;
}
@keyframes runeSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@keyframes runePulse {
  0%, 100% { opacity: 0.45; }
  50% { opacity: 1; }
}`
        },
        azureHalo: {
            label: 'Contoh Aura Petir Biru',
            html: `<div class="halo-core" aria-hidden="true">
  <span class="spark-a"></span>
  <span class="spark-b"></span>
</div>`,
            css: `.halo-core {
  position: absolute;
  inset: 2px;
  border-radius: 50%;
  border: 2px solid #38bdf8;
  box-shadow: 0 0 10px #38bdf8, inset 0 0 8px #0ea5e9;
  pointer-events: none;
  animation: haloBeat 1.8s ease-in-out infinite;
}
.spark-a {
  position: absolute;
  top: -2px;
  left: 50%;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #e0f2fe;
  box-shadow: 0 0 8px #38bdf8;
  pointer-events: none;
}
.spark-b {
  position: absolute;
  bottom: -2px;
  left: 50%;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #7dd3fc;
  pointer-events: none;
}
@keyframes haloBeat {
  0%, 100% { opacity: 0.7; transform: scale(0.96); }
  50% { opacity: 1; transform: scale(1.03); }
}`
        }
    });

    return {
        MAX_HTML_BYTES,
        MAX_CSS_BYTES,
        MAX_NODES,
        MAX_DEPTH,
        MAX_KEYFRAMES,
        safeSkinScopeId,
        validateSkinFx,
        computeFxHashHex,
        mountSafeFxShadow,
        clearFxLayer,
        applyFallbackAura,
        SAMPLE_SNIPPETS
    };
});
