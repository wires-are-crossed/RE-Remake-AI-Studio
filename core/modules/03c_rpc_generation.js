// >>>>>>>>>>>>>>>>>>>> MODULE: 03c_rpc_generation.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 03c: RPC GENERATION, CHUNK PARSING & STREAMING ENGINE === */
(() => {
  'use strict';
  try { if (window.top !== window.self) return; } catch (_) { return; }

  const Z = window.__aisZero;
  if (!Z) return;
  const rpc = Z.rpc;
  const B = Z.__rpcBoot;

  try {
    const hasDriveHelpers = Boolean(
      rpc &&
      typeof rpc.uploadBlobToDrive === 'function' &&
      typeof rpc.isDriveForeignToAccount === 'function' &&
      typeof rpc.shouldUploadAttachmentToDrive === 'function'
    );
    if (!hasDriveHelpers || !B || !Z.registerModule('03c_rpc_generation', { name: 'RPC Generation & Streaming Engine' })) return;
    const { uid } = Z.dom;
    const {
      state,
      getModelMeta,
      getModelDisplayName,
      getEffectiveThinkingLevel,
      getDefaultMediaResolutionForModel,
      getAccountInfo,
      wipeOriginalSite,
      extractErrBlob,
      classifyRateLimitErr,
      uploadBlobToDrive,
      isDriveForeignToAccount,
      shouldUploadAttachmentToDrive,
    } = rpc;
    const {
      unwrapVal,
      getAaReadyPromise,
      cleanupWaaWarmupMonitor,
      startEngine,
    } = B;

  const STREAM_STALL_TIMEOUT_MS = 240000;

  const BLOCK_FINISH_REASONS = new Set([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  const BLOCK_REASON_LABELS = new Map([
    [0, 'UNSPECIFIED'],
    [3, 'SAFETY'],
    [4, 'RECITATION'],
    [5, 'OTHER (CONTENT_FILTER)'],
    [6, 'UNSUPPORTED_LANGUAGE'],
    [7, 'BLOCKLIST'],
    [8, 'PROHIBITED_CONTENT'],
    [9, 'SPII'],
    [10, 'MALFORMED_FUNCTION_CALL'],
    [11, 'IMAGE_SAFETY'],
    [12, 'UNEXPECTED_TOOL_CALL'],
    [13, 'TOOL_LIMIT_REACHED'],
    [14, 'IMAGE_PROHIBITED_CONTENT'],
    [15, 'MODEL_ARMOR'],
    [16, 'NO_IMAGE_GENERATED'],
    [17, 'IMAGE_RECITATION'],
    [18, 'MISSING_THOUGHT_SIGNATURE'],
    [19, 'MALFORMED_RESPONSE'],
  ]);
  const PROMPT_FEEDBACK_BLOCK_MAP = new Map([
    [1, 3],  // SAFETY
    [2, 5],  // OTHER
    [3, 7],  // BLOCKLIST
    [4, 8],  // PROHIBITED_CONTENT
    [5, 11], // IMAGE_SAFETY
    [6, 15], // MODEL_ARMOR
  ]);

  function isPolicyErrorMessage(msg) {
    return typeof msg === 'string' && /safety|prohibited|blocked|policy|sensitive|copyright|model[_ ]?armor|recitation|blocklist|spii|cannot be submitted|could not be submitted/i.test(msg);
  }

  function inferFinishReasonFromText(msg) {
    const s = String(msg || '');
    if (/model[_ ]?armor/i.test(s)) return 15;
    if (/prohibited/i.test(s)) return 8;
    if (/recitation|copyright/i.test(s)) return 4;
    if (/blocklist/i.test(s)) return 7;
    if (/spii/i.test(s)) return 9;
    if (/safety/i.test(s)) return 3;
    return 8;
  }

  function extractSafetyRatingsFromContainer(container) {
    const out = [];
    if (!container) return out;
    const scanArr = (arr) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const unwrapped = unwrapVal(item);
          if (unwrapped) {
            const cat = Number(item.category ?? item.harmCategory ?? unwrapped[2] ?? unwrapped[0] ?? 0);
            const prob = Number(item.probability ?? item.prob ?? unwrapped[3] ?? unwrapped[1] ?? 0);
            if (cat > 0 && prob >= 1 && prob <= 4) {
              out.push({ category: cat, probability: prob, blocked: Boolean(item.blocked || unwrapped[0] === true) });
            }
          } else {
            const cat = Number(item.category ?? item.harmCategory ?? 0);
            const prob = Number(item.probability ?? item.prob ?? 0);
            if (cat > 0 && prob >= 1 && prob <= 4) {
              out.push({ category: cat, probability: prob, blocked: Boolean(item.blocked) });
            }
          }
          continue;
        }
        if (Array.isArray(item)) {
          const cat3 = Number(item[2]);
          const prob4 = Number(item[3]);
          if (Number.isFinite(cat3) && cat3 >= 1 && cat3 <= 20 && Number.isFinite(prob4) && prob4 >= 1 && prob4 <= 4) {
            out.push({ category: cat3, probability: prob4, blocked: item[0] === true });
          } else if (item.length <= 4) {
            const cat1 = Number(item[0]);
            const prob2 = Number(item[1]);
            if (Number.isFinite(cat1) && cat1 >= 1 && cat1 <= 20 && Number.isFinite(prob2) && prob2 >= 1 && prob2 <= 4) {
              out.push({ category: cat1, probability: prob2, blocked: item[2] === true });
            }
          }
        }
      }
    };
    if (Array.isArray(container)) {
      scanArr(container);
    } else if (typeof container === 'object') {
      scanArr(container.safetyRatings || unwrapVal(container));
    }
    return out;
  }

  function mergeSafetyRatings(targetList, incoming) {
    if (!Array.isArray(incoming) || !incoming.length) return;
    for (const r of incoming) {
      if (!r || !r.category) continue;
      const existing = targetList.find(x => x.category === r.category);
      if (existing) {
        if (r.probability > existing.probability) existing.probability = r.probability;
        if (r.blocked) existing.blocked = true;
      } else {
        targetList.push({ category: r.category, probability: r.probability, blocked: Boolean(r.blocked) });
      }
    }
  }

  function readProtoValue(rawVal) {
    const v = unwrapVal(rawVal);
    if (!Array.isArray(v)) return null;
    if (typeof v[2] === 'string') return v[2];
    if (typeof v[1] === 'number') return v[1];
    if (typeof v[3] === 'boolean') return v[3];
    if (v[4] !== undefined && v[4] !== null) return readProtoStruct(v[4]);
    if (v[5] !== undefined && v[5] !== null) {
      const lv = unwrapVal(v[5]);
      const arr = Array.isArray(lv?.[0]) ? lv[0] : lv;
      return Array.isArray(arr) ? arr.map(readProtoValue) : [];
    }
    return null;
  }

  function readProtoStruct(rawStruct) {
    const s = unwrapVal(rawStruct);
    if (!Array.isArray(s)) return {};
    const fields = Array.isArray(s[0]) ? s[0] : s;
    const obj = {};
    for (const rawEntry of fields) {
      const entry = unwrapVal(rawEntry);
      if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
      obj[entry[0]] = readProtoValue(entry[1]);
    }
    return obj;
  }

  function decodeBasicEntities(s) {
    return String(s || '')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, '\'')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d) || 0))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16) || 0));
  }

  function parseSearchSuggestionHtml(html) {
    const out = [];
    if (typeof html !== 'string' || !html.trim()) return out;
    const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const attrs = m[1] || '';
      const hrefM = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const href = decodeBasicEntities((hrefM?.[1] ?? hrefM?.[2] ?? '').trim());
      const query = decodeBasicEntities(String(m[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      if (href && query) out.push({ query, url: href });
    }
    return out;
  }

  function extractGroundingChunk(rawC) {
    if (!rawC) return null;
    if (typeof rawC === 'object' && !Array.isArray(rawC)) {
      const web = rawC.web || rawC.retrievedContext || rawC;
      if (typeof web?.uri === 'string') {
        return { uri: web.uri, title: String(web.title || web.domain || '').trim() };
      }
    }
    const c = unwrapVal(rawC);
    if (!Array.isArray(c)) return null;
    if (typeof c[0] === 'string' && /^https?:\/\//i.test(c[0])) {
      return { uri: c[0], title: String(c[1] || '').trim() };
    }
    for (const slotIdx of [0, 1]) {
      const sub = unwrapVal(c[slotIdx]);
      if (Array.isArray(sub) && typeof sub[0] === 'string') {
        return { uri: sub[0], title: String(sub[1] || sub[2] || '').trim() };
      }
    }
    return null;
  }

  function extractIncomingInline(parts, mimePrefix) {
    const found = [];
    if (!Array.isArray(parts)) return found;
    for (const rawPart of parts) {
      const p = unwrapVal(rawPart);
      if (!Array.isArray(p)) continue;
      const inline = unwrapVal(p[2]);
      if (Array.isArray(inline) && typeof inline[0] === 'string' && typeof inline[1] === 'string' && inline[0].startsWith(mimePrefix)) {
        found.push({ mimeType: inline[0], base64: inline[1] });
      }
    }
    return found;
  }

  function parseChunkParts(resp) {
    const out = {
      text: '',
      thought: '',
      images: [],
      audios: [],
      usage: null,
      finishReason: 0,
      finishMessage: '',
      ratings: [],
      promptBlockReason: 0,
      toolCalls: [],
      urlContextMetadata: [],
      searchSuggestions: [],
      grounding: null,
    };
    const top = unwrapVal(resp);
    if (!top) return out;
    const cands = unwrapVal(top[0]);
    if (Array.isArray(cands)) {
      for (const c of cands) {
        const cand = unwrapVal(c);
        if (!cand) continue;
        const content = unwrapVal(cand[0]);
        const parts = content && unwrapVal(content[0]);
        if (Array.isArray(parts)) {
          out.images.push(...extractIncomingInline(parts, 'image/'));
          out.audios.push(...extractIncomingInline(parts, 'audio/'));
          for (const rawPart of parts) {
            const p = unwrapVal(rawPart);
            if (!Array.isArray(p)) continue;
            if (p[25] !== undefined && p[25] !== null) {
              const tc = unwrapVal(p[25]);
              if (Array.isArray(tc)) {
                const args = tc[2] ? readProtoStruct(tc[2]) : {};
                const queries = Array.isArray(args.queries) ? args.queries.filter(q => typeof q === 'string' && q.trim()) : [];
                const urls = Array.isArray(args.urls) ? args.urls.filter(u => typeof u === 'string' && u.trim()) : [];
                out.toolCalls.push({ toolType: Number(tc[0] || 0), queries, urls });
              }
            }
            if (p[26] !== undefined && p[26] !== null) {
              const tr = unwrapVal(p[26]);
              if (Array.isArray(tr) && tr[2]) {
                const res = readProtoStruct(tr[2]);
                if (Array.isArray(res.url_metadata)) {
                  for (const item of res.url_metadata) {
                    const url = typeof item?.retrieved_url === 'string' ? item.retrieved_url.trim() : '';
                    const status = typeof item?.url_retrieval_status === 'string' ? item.url_retrieval_status.trim() : '';
                    if (url) out.urlContextMetadata.push({ url, status: status || 'URL_RETRIEVAL_STATUS_UNSPECIFIED' });
                  }
                }
                if (typeof res.search_suggestions === 'string') {
                  out.searchSuggestions.push(...parseSearchSuggestionHtml(res.search_suggestions));
                }
              }
            }
            if (p[7] !== undefined && p[7] !== null) {
              const ec = unwrapVal(p[7]);
              if (Array.isArray(ec) && typeof ec[1] === 'string' && ec[1].trim()) {
                const lang = Number(ec[0]) === 1 ? 'python' : '';
                const codeBody = ec[1].trimEnd();
                const ticks = codeBody.match(/`+/g);
                const maxTicks = ticks ? ticks.reduce((m, s) => Math.max(m, s.length), 0) : 0;
                const fence = '`'.repeat(Math.max(3, maxTicks + 1));
                out.text += `\n${fence}${lang}\n${codeBody}\n${fence}\n`;
              }
            }
            if (p[8] !== undefined && p[8] !== null) {
              const cr = unwrapVal(p[8]);
              if (Array.isArray(cr)) {
                const outcome = Number(cr[0] || 0);
                const body = typeof cr[1] === 'string' ? cr[1].trimEnd() : '';
                const isOk = outcome === 0 || outcome === 1;
                const fenceLang = outcome === 3 ? 'output-timeout' : (!isOk ? 'output-error' : 'output');
                if (body.trim() || !isOk) {
                  const displayBody = body.trim()
                    ? body
                    : (outcome === 3
                        ? 'Execution timed out (OUTCOME_DEADLINE_EXCEEDED).'
                        : 'Execution failed (OUTCOME_FAILED).');
                  const ticks = displayBody.match(/`+/g);
                  const maxTicks = ticks ? ticks.reduce((m, s) => Math.max(m, s.length), 0) : 0;
                  const fence = '`'.repeat(Math.max(3, maxTicks + 1));
                  out.text += `\n${fence}${fenceLang}\n${displayBody}\n${fence}\n`;
                }
              }
            }
            if (p[0] !== null || typeof p[1] !== 'string') continue;
            if (p[12]) out.thought += p[1];
            else if (p[1]) out.text += p[1];
          }
        }
        const gm = unwrapVal(cand[7]);
        if (Array.isArray(gm)) {
          const gChunksRaw = unwrapVal(gm[1]);
          const chunks = Array.isArray(gChunksRaw) ? gChunksRaw.map(extractGroundingChunk) : [];
          const gSuppRaw = unwrapVal(gm[2]);
          const supports = [];
          if (Array.isArray(gSuppRaw)) {
            for (const rawS of gSuppRaw) {
              const s = unwrapVal(rawS);
              if (!Array.isArray(s)) continue;
              const seg = unwrapVal(s[0]);
              const idxs = unwrapVal(s[1]);
              const endByte = Number(seg?.[2]);
              const startByte = Number(seg?.[1] ?? 0);
              const segText = typeof seg?.[3] === 'string' ? seg[3] : '';
              if (Number.isFinite(endByte) && endByte > 0 && Array.isArray(idxs) && idxs.length) {
                supports.push({
                  startByte: Number.isFinite(startByte) ? startByte : 0,
                  endByte,
                  text: segText,
                  chunkIndices: idxs.map(n => Number(n)).filter(n => Number.isInteger(n) && n >= 0),
                });
              }
            }
          }
          const queries = [];
          for (const qIdx of [4, 5]) {
            const qList = unwrapVal(gm[qIdx]);
            if (Array.isArray(qList)) {
              for (const q of qList) if (typeof q === 'string' && q.trim()) queries.push(q.trim());
            }
          }
          const sep = unwrapVal(gm[0]);
          const sepHtml = typeof sep?.[0] === 'string' ? sep[0] : (typeof sep === 'string' ? sep : '');
          const sepSuggestions = sepHtml ? parseSearchSuggestionHtml(sepHtml) : [];
          if (chunks.some(Boolean) || supports.length || queries.length || sepSuggestions.length) {
            out.grounding = { chunks, supports, queries, searchSuggestions: sepSuggestions };
          }
        }
        const fr = Number(cand[1] ?? 0);
        if (Number.isFinite(fr) && fr > 0) out.finishReason = fr;
        if (typeof cand[3] === 'string' && cand[3].trim()) out.finishMessage = cand[3].trim();
        for (const srIdx of [4, 5, 6]) {
          const sr = unwrapVal(cand[srIdx]);
          if (Array.isArray(sr)) mergeSafetyRatings(out.ratings, extractSafetyRatingsFromContainer(sr));
        }
      }
    }
    const pf = unwrapVal(top[1]);
    if (Array.isArray(pf)) {
      const br = Number(pf[0] ?? 0);
      if (Number.isFinite(br) && br > 0) {
        out.promptBlockReason = br;
        if (!out.finishReason) out.finishReason = PROMPT_FEEDBACK_BLOCK_MAP.get(br) || 8;
      }
      const pfRatings = unwrapVal(pf[1]);
      if (Array.isArray(pfRatings)) mergeSafetyRatings(out.ratings, extractSafetyRatingsFromContainer(pfRatings));
      if (typeof pf[2] === 'string' && pf[2].trim() && !out.finishMessage) {
        out.finishMessage = pf[2].trim();
      }
    }
    const usageArr = unwrapVal(top[2]);
    if (Array.isArray(usageArr)) {
      const promptTok = Number(usageArr[0]);
      const candTok = Number(usageArr[1]);
      const totTok = Number(usageArr[2]);
      const thoughtTok = Number(usageArr[9]);
      out.usage = {
        promptTokens: Number.isFinite(promptTok) ? promptTok : null,
        candidatesTokens: Number.isFinite(candTok) ? candTok : null,
        totalTokens: Number.isFinite(totTok) ? totTok : null,
        thoughtTokens: Number.isFinite(thoughtTok) ? thoughtTok : null,
      };
    }
    return out;
  }

  let bgActiveNotification = null;
  let bgLastNotifyAt = 0;
  function clearBgNotification() {
    if (!bgActiveNotification) return;
    try { bgActiveNotification.close(); } catch (_) {}
    bgActiveNotification = null;
  }
  function notifyBgGenerationDone(chat, isOk) {
    if (typeof Notification !== 'function') return;
    if ((!document.hidden && document.hasFocus()) || Notification.permission !== 'granted') return;
    const now = Date.now();
    if (now - bgLastNotifyAt < 1800) return;
    bgLastNotifyAt = now;

    const chatTitle = String(chat?.title || '').trim() || 'AI Studio';
    const title = isOk ? `Response ready · ${chatTitle}` : `Error · ${chatTitle}`;
    const body = isOk ? 'Click to return to this chat' : 'Generation stopped with an error';
    clearBgNotification();
    try {
      const n = new Notification(title, { body, tag: 'ais_zero_' + (chat?.id || 'chat') });
      n.onclick = () => {
        try { window.focus(); } catch (_) {}
        if (chat?.id && Z.db?.store?.prefs?.activeChatId !== chat.id) {
          Z.db.selectChat(chat.id);
        }
        try { n.close(); } catch (_) {}
      };
      n.onclose = () => { if (bgActiveNotification === n) bgActiveNotification = null; };
      bgActiveNotification = n;
    } catch (_) {}
  }

  function isChatGenerating(chatId) {
    const id = chatId || Z.db?.getActiveChat?.()?.id;
    return Boolean(id && state.activeStreams.has(id));
  }

  function isAnyGenerating() {
    return state.activeStreams.size > 0;
  }

  function hasUnreadReady(chatId) {
    return Boolean(chatId && state.unreadReadyChats.has(chatId));
  }

  function clearUnreadReady(chatId) {
    if (!chatId || !state.unreadReadyChats.has(chatId)) return false;
    state.unreadReadyChats.delete(chatId);
    return true;
  }

  function syncGlobalGeneratingFlag() {
    state.isGenerating = state.activeStreams.size > 0;
  }

  function base64ToBlob(b64, mimeType = 'image/png') {
    const bin = atob(String(b64 || ''));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mimeType });
  }

  function formatTextAttachmentForModel(att, forceFull = false) {
    const nm = String(att?.name || 'file.txt').trim();
    let body = String(att?.text ?? '');
    if (!forceFull && att?.trimmed && Z.tokens?.formatOmittedBody && Z.tokens?.isTextTrimmable?.(body)) {
      body = Z.tokens.formatOmittedBody(body, 'text');
    }
    return body ? `Attachment: ${nm}\n\n${body}` : `Attachment: ${nm} (empty file)`;
  }

  function isThinkingOffError(err) {
    if (!err) return false;
    if (err.status === 400 || err.code === 3) return true;
    const msg = String(err.details || err.message || err || '');
    return /\b400\b|INVALID_ARGUMENT|invalid.*thinking|thinking.*(invalid|not.?support|unsupported|disabled)|budget.*0/i.test(msg);
  }

  function classifyWaa403(err, snapshot = state) {
    if (!err) return { is403: false, isColdWaa: false, isRetryable: false };
    const msg = String(err.details || err.message || err || '');
    const is403 = err.status === 403 || err.code === 7 || /\b403\b|permission/i.test(msg);
    if (!is403) return { is403: false, isColdWaa: false, isRetryable: false };
    const warmupDelta = Number(snapshot?.warmupDelta || 0);
    const tokenLen = Number(snapshot?.lastWaaTokenLen || 0);
    const seenTrustedInput = Boolean(snapshot?.seenTrustedInput);
    const waaWarmed = Boolean(snapshot?.waaConfirmedWarm) || warmupDelta >= 45 || tokenLen > 1530;
    const isColdWaa = !seenTrustedInput && !waaWarmed;
    return { is403: true, isColdWaa, isRetryable: !isColdWaa };
  }

  const SAFETY_CATEGORIES = [7, 8, 9, 10];

  function normalizeSafetyThreshold(val) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n) || n < 1 || n > 5) return 5;
    return n;
  }

  function buildSafetySettings(overrideMap = null) {
    const map = overrideMap || Z.db?.store?.prefs?.safetySettings || {};
    return SAFETY_CATEGORIES.map((cat) => [
      null,
      null,
      cat,
      normalizeSafetyThreshold(map[cat] ?? map[String(cat)] ?? 5),
    ]);
  }

  function getEffectiveMediaResolution(modelId = null) {
    const prefs = Z.db?.store?.prefs || {};
    const targetModelId = modelId || prefs.modelId;
    const defMr = getDefaultMediaResolutionForModel(targetModelId);
    if (!defMr) return null;
    const prefMr = Number(prefs.mediaResolution);
    if (prefMr === 1 || prefMr === 2 || prefMr === 3) return prefMr;
    return null;
  }

  function normalizeStopSequences(raw) {
    let items = [];
    if (Array.isArray(raw)) items = raw;
    else if (typeof raw === 'string') items = raw.split(/\r?\n|,/);
    const out = [];
    const seen = new Set();
    for (let i = 0; i < items.length && out.length < 5; i++) {
      const s = String(items[i] ?? '').trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  }

  function buildGenerationConfig(modelId = null) {
    const prefs = Z.db?.store?.prefs || {};
    const targetModelId = modelId || prefs.modelId;
    const meta = getModelMeta(targetModelId);
    const modelCap = (typeof meta?.maxOutTokens === 'number' && Number.isFinite(meta.maxOutTokens) && meta.maxOutTokens > 0)
      ? Math.round(meta.maxOutTokens)
      : 65536;
    let maxTok = modelCap;
    if (prefs.maxOutputTokens !== null && prefs.maxOutputTokens !== undefined && prefs.maxOutputTokens !== '') {
      const rawMax = Number(prefs.maxOutputTokens);
      if (Number.isFinite(rawMax)) {
        maxTok = Math.max(1, Math.min(modelCap, Math.round(rawMax)));
      }
    }
    const defTemp = (typeof meta?.defaultTemp === 'number' && Number.isFinite(meta.defaultTemp)) ? meta.defaultTemp : 1;
    let temp = defTemp;
    if (prefs.temperature !== null && prefs.temperature !== undefined && prefs.temperature !== '') {
      const rawTemp = Number(prefs.temperature);
      if (Number.isFinite(rawTemp)) {
        temp = Math.max(0, Math.min(2, Math.round(rawTemp * 1000) / 1000));
      }
    }
    const defTopP = (typeof meta?.defaultTopP === 'number' && Number.isFinite(meta.defaultTopP)) ? meta.defaultTopP : 0.95;
    let topP = defTopP;
    if (prefs.topP !== null && prefs.topP !== undefined && prefs.topP !== '') {
      const rawTopP = Number(prefs.topP);
      if (Number.isFinite(rawTopP)) {
        topP = Math.max(0, Math.min(1, Math.round(rawTopP * 1000) / 1000));
      }
    }
    const lvl = getEffectiveThinkingLevel(targetModelId);
    const mr = getEffectiveMediaResolution(targetModelId);
    const stops = normalizeStopSequences(prefs.stopSequences);
    const cfg = [null, stops, null, maxTok, temp, topP, 64];
    if (lvl && lvl !== 6) {
      while (cfg.length < 16) cfg.push(null);
      const wireLvl = (lvl === 5 || lvl === 7) ? 'XHIGH' : lvl;
      cfg[16] = [true, null, null, wireLvl];
    } else if (lvl === 6) {
      while (cfg.length < 16) cfg.push(null);
      cfg[16] = [false, null, null, 6];
    }
    if (mr) {
      while (cfg.length < 17) cfg.push(null);
      cfg[17] = mr;
    }
    return cfg;
  }

  function isActivePayloadTurn(m) {
    return Boolean(m && !m.hidden && (
      (m.text || '').trim().length > 0
      || (Array.isArray(m.attachments) && m.attachments.some(a => a && !a.hidden))
    ));
  }

  function validateSliceForGeneration(rawSlice, { isComposerSubmit = false, checkLastNonHidden = isComposerSubmit } = {}) {
    const slice = Array.isArray(rawSlice) ? rawSlice : [];
    let lastActiveTurn = null;
    let lastNonHiddenTurn = null;
    for (let i = slice.length - 1; i >= 0; i--) {
      const m = slice[i];
      if (!m || m.hidden) continue;
      if (!lastNonHiddenTurn) lastNonHiddenTurn = m;
      if (!lastActiveTurn && isActivePayloadTurn(m)) {
        lastActiveTurn = m;
        break;
      }
    }
    if (!lastActiveTurn) {
      return { ok: false, reason: 'empty', toast: 'Enter a message or attach a file first' };
    }
    if (lastActiveTurn.role !== 'user' || (checkLastNonHidden && lastNonHiddenTurn && lastNonHiddenTurn.role !== 'user')) {
      return {
        ok: false,
        reason: 'model-end',
        toast: isComposerSubmit
          ? 'Type a prompt or attach a file before running'
          : 'Cannot generate: last active turn must be a User message',
      };
    }
    return { ok: true, reason: '', toast: '' };
  }

  async function runGeneration(sliceEndIdx = null, opts = null) {
    return runGenerationCore({
      sliceEndIdx,
      dual: false,
      allowWhenUndecided: Boolean(opts?.allowWhenUndecided),
    });
  }

  async function runGenerationCore({ sliceEndIdx = null, dual = false, replaceMsgId = null, allowWhenUndecided = false, createTargets = null } = {}) {
    if (!Z.db?.store?.ready) await Z.db.initDb();
    const chat = Z.db.getActiveChat();
    if (!chat) return;
    const targetChatId = chat.id;
    if (state.activeStreams.has(targetChatId)) return;

    if (!state.liveFy || !state.reqCls || !state.zaFn || !state.waaTokenFn || !state.aa) {
      state.errorText = 'RPC transport is still initializing (please wait a moment).';
      Z.emit('rpc:status');
      return;
    }

    // Acquire lock immediately before any await (draft/Drive loading) so double-clicks cannot spawn duplicates
    const prevStatusTone = state.statusTone;
    const prevStatusText = state.statusText;
    const prevErrorText = state.errorText;
    const masterJob = {
      isDual: Boolean(dual),
      subJobs: [],
      stream: null,
      modelMsg: null,
      cancelled: false,
      chatId: targetChatId,
      abortCtrl: typeof AbortController === 'function' ? new AbortController() : null,
    };
    state.activeStreams.set(targetChatId, masterJob);
    syncGlobalGeneratingFlag();
    state.errorText = '';
    state.statusTone = 'wait';
    state.statusText = dual ? 'Preparing parallel request...' : 'Preparing request...';
    Z.emit('rpc:generating', { chatId: targetChatId, generating: true, dual: Boolean(dual) });
    Z.emit('rpc:status');

    let isDualEvent = Boolean(dual);
    let isMulti = Boolean(dual);
    let anyErr = false;
    let allErr = false;
    let abortEarlyUnlock = false;

    try {
      const cachedMsgs = Z.db.store?.bodies?.get?.(targetChatId);
      const messages = Array.isArray(cachedMsgs) ? cachedMsgs : await Z.db.loadChatBody(targetChatId);
      if (masterJob.cancelled) return;

      const pairAdapter = Z.getTurnPairAdapter?.() || null;
      if (!allowWhenUndecided && pairAdapter?.findUndecidedGroup) {
        const undecidedGrp = pairAdapter.findUndecidedGroup(messages);
        if (undecidedGrp) {
          abortEarlyUnlock = true;
          state.activeStreams.delete(targetChatId);
          syncGlobalGeneratingFlag();
          state.statusTone = 'ok';
          state.statusText = 'Pick a variant first';
          Z.emit('rpc:generating', { chatId: targetChatId, generating: false, cancelled: true, dual: isDualEvent });
          Z.emit('rpc:status');
          if (Z.db.store.prefs.activeChatId === targetChatId) {
            pairAdapter.notifyUndecided?.(undecidedGrp);
          }
          return;
        }
      }

      const composerTa = Z.uiRefs?.composerTa;
      const draft = composerTa ? composerTa.value : '';
      const draftAtts = Z.db.getDraftAttachments?.(targetChatId) || [];
      let draftAppendedFast = false;
      if (sliceEndIdx === null && !replaceMsgId && (draft.trim() || draftAtts.length > 0)) {
        let draftText = draft;
        let workingDraftAtts = [...draftAtts];
        const beforeSendHooks = Z.getBeforeSendHooks?.() || [];
        if (beforeSendHooks.length) {
          const hookCtx = {
            chatId: targetChatId,
            chat,
            messages,
            draft: draftText,
            attachments: workingDraftAtts,
            dual: Boolean(dual),
            signal: masterJob.abortCtrl?.signal || null,
            masterJob,
            setStatus: (txt) => {
              if (state.activeStreams.get(targetChatId) === masterJob) {
                state.statusText = String(txt || '');
                Z.emit('rpc:status');
              }
            },
          };
          for (const hook of beforeSendHooks) {
            let res;
            try {
              const maybeRes = hook(hookCtx);
              res = (maybeRes && typeof maybeRes.then === 'function') ? await maybeRes : maybeRes;
            } catch (hookErr) {
              res = { abort: true, toast: String(hookErr?.message || hookErr || 'Send cancelled') };
            }
            if (masterJob.cancelled || res === false || (res && res.abort)) {
              abortEarlyUnlock = true;
              const stillOwned = state.activeStreams.get(targetChatId) === masterJob;
              if (stillOwned) {
                state.activeStreams.delete(targetChatId);
                syncGlobalGeneratingFlag();
              }
              if (state.statusTone === 'wait') {
                state.statusTone = prevStatusTone;
                state.statusText = prevStatusText;
                state.errorText = prevErrorText;
              }
              if (stillOwned) {
                Z.emit('rpc:generating', { chatId: targetChatId, generating: false, cancelled: true, dual: isDualEvent });
              }
              Z.emit('rpc:status');
              if (!masterJob.cancelled && Z.db.store.prefs.activeChatId === targetChatId) {
                if (res && typeof res === 'object' && res.toast) Z.io?.showToast?.(String(res.toast));
                Z.uiRefs?.composerTa?.focus?.();
              }
              return;
            }
            if (res && typeof res === 'object') {
              if (typeof res.draft === 'string') hookCtx.draft = res.draft;
              if (Array.isArray(res.attachments)) hookCtx.attachments = res.attachments;
              if (Array.isArray(res.extraAttachments) && res.extraAttachments.length) {
                hookCtx.attachments = [...hookCtx.attachments, ...res.extraAttachments];
              }
            }
          }
          draftText = hookCtx.draft;
          workingDraftAtts = hookCtx.attachments;
        }
        for (const a of workingDraftAtts) {
          if (a?._uploadPromise) {
            state.statusText = `Uploading ${a.name || 'file'} to Drive...`;
            Z.emit('rpc:status');
            try { await a._uploadPromise; } catch (_) {}
            if (masterJob.cancelled) return;
          }
        }
        const finalAtts = workingDraftAtts.map(a => Z.db.serializeAttachment(a)).filter(Boolean);
        const hasDraftPayload = draftText.trim().length > 0 || finalAtts.some(a => a && !a.hidden);
        if (!hasDraftPayload) {
          abortEarlyUnlock = true;
          state.activeStreams.delete(targetChatId);
          syncGlobalGeneratingFlag();
          if (state.statusTone === 'wait' && /Preparing|Uploading/.test(state.statusText || '')) {
            state.statusTone = prevStatusTone;
            state.statusText = prevStatusText;
            state.errorText = prevErrorText;
          }
          Z.emit('rpc:generating', { chatId: targetChatId, generating: false, cancelled: true, dual: isDualEvent });
          Z.emit('rpc:status');
          if (Z.db.store.prefs.activeChatId === targetChatId) {
            Z.io?.showToast?.('Enter a message or attach a file first');
            Z.uiRefs?.composerTa?.focus?.();
          }
          return;
        }
        const userMsg = {
          id: uid('msg'),
          role: 'user',
          text: draftText,
          timestamp: Date.now(),
        };
        if (finalAtts.length) userMsg.attachments = finalAtts;
        messages.push(userMsg);
        chat.updatedAt = Date.now();
        chat.messageCount = messages.length;
        Z.db.markChatDirty(targetChatId);
        if (composerTa) {
          composerTa.value = '';
          if (composerTa.dataset?.zsVcActive === '1' && Z.perf?.setTextareaValue) {
            Z.perf.setTextareaValue(composerTa, '');
          } else {
            Z.dom.autoResize(composerTa, 18, 210);
          }
        }
        Z.db.setChatDraft?.(targetChatId, '', false);
        Z.db.setDraftAttachments?.(targetChatId, [], true);
        Z.ui?.renderComposerAttachments?.();
        Z.tokens?.scheduleDraftTokenRefresh?.();
        if (Z.turns?.appendTurnCard && Z.uiRefs?.chatCol?.querySelector('.zs-turn, .zs-turn-pair') && Z.db.store.prefs.activeChatId === targetChatId) {
          Z.turns.appendTurnCard(userMsg);
          draftAppendedFast = true;
        } else if (Z.db.store.prefs.activeChatId === targetChatId) {
          Z.emit('chat:render');
        }
      }

      let repMsg = null;
      let repIdx = -1;
      let rawSlice;
      if (replaceMsgId) {
        repIdx = messages.findIndex(m => m && m.id === replaceMsgId);
        if (repIdx < 0) return;
        repMsg = messages[repIdx];
        const skipIds = pairAdapter?.getSkipIdsForReplace?.(messages, repMsg) || null;
        if (skipIds && skipIds.size > 0) isDualEvent = true;
        rawSlice = messages.slice(0, repIdx).filter(m => m && (!skipIds || !skipIds.has(m.id)));
      } else {
        rawSlice = sliceEndIdx !== null ? messages.slice(0, sliceEndIdx + 1) : messages.slice();
      }

      const usedModelId = Z.db.store.prefs.modelId;
      const usedModelName = getModelDisplayName(usedModelId);
      const isComposerSubmit = sliceEndIdx === null && !replaceMsgId;
      const sliceCheck = validateSliceForGeneration(rawSlice, {
        isComposerSubmit,
        checkLastNonHidden: !replaceMsgId,
      });
      if (!sliceCheck.ok) {
        if (draftAppendedFast && Z.db.store.prefs.activeChatId === targetChatId) Z.emit('chat:render');
        abortEarlyUnlock = true;
        state.activeStreams.delete(targetChatId);
        syncGlobalGeneratingFlag();
        if (state.statusTone === 'wait' && /Preparing/.test(state.statusText || '')) {
          state.statusTone = prevStatusTone;
          state.statusText = prevStatusText;
          state.errorText = prevErrorText;
        }
        Z.emit('rpc:generating', { chatId: targetChatId, generating: false, cancelled: true, dual: isDualEvent });
        Z.emit('rpc:status');
        if (Z.db.store.prefs.activeChatId === targetChatId) {
          Z.io?.showToast?.(sliceCheck.toast);
          if (isComposerSubmit) Z.uiRefs?.composerTa?.focus?.();
        }
        return;
      }

      // Disarm any pending background-warmup recovery wake listener once a real request starts
      if (state.waaReady && state.statusTone !== 'ok') cleanupWaaWarmupMonitor();

      // Create target model cards with pending status indicator first
      Z.uiState.editingTurnId = null;
      state.unreadReadyChats.delete(targetChatId);

      const makeFreshModelMsg = (extra = null) => ({
        id: uid('msg'),
        role: 'model',
        text: '',
        thought: '',
        modelId: usedModelId,
        modelName: usedModelName,
        timestamp: Date.now(),
        isStreaming: true,
        ...(extra || {}),
      });

      const subJobs = [];
      if (repMsg) {
        repMsg.text = '';
        repMsg.thought = '';
        repMsg.modelId = usedModelId;
        repMsg.modelName = usedModelName;
        repMsg.timestamp = Date.now();
        repMsg.isStreaming = true;
        delete repMsg.attachments;
        delete repMsg.groundingData;
        delete repMsg.promptFeedback;
        delete repMsg.errorMessage;
        delete repMsg.durationMs;
        delete repMsg.thoughtTokenCount;
        delete repMsg.candidatesTokenCount;
        delete repMsg.thoughtStartAt;
        delete repMsg.firstTextAt;
        delete repMsg.thoughtEndAt;
        delete repMsg.finishReason;
        delete repMsg.maxTokensDismissed;
        const sj = { stream: null, modelMsg: repMsg, sideLabel: repMsg.abSide || '', cancelled: false, incomingImgPromises: [], hadErr: false, done: false };
        subJobs.push(sj);
        masterJob.subJobs = subJobs;
        masterJob.modelMsg = repMsg;
        Z.db.markChatDirty(targetChatId);
        if (Z.db.store.prefs.activeChatId === targetChatId) {
          if (!Z.turns?.patchTurnCard?.(repMsg.id)) Z.emit('chat:render');
        }
      } else if (typeof createTargets === 'function') {
        const custom = createTargets({ makeFreshModelMsg, messages, chat, sliceEndIdx, targetChatId });
        if (custom && Array.isArray(custom.subJobs) && custom.subJobs.length) {
          subJobs.push(...custom.subJobs);
          if (custom.isMulti || custom.subJobs.length > 1) {
            isDualEvent = true;
            masterJob.isDual = true;
          }
          masterJob.subJobs = subJobs;
          masterJob.modelMsg = subJobs[0].modelMsg;
        }
      } else {
        const modelMsg = makeFreshModelMsg();
        const sj = { stream: null, modelMsg, sideLabel: '', cancelled: false, incomingImgPromises: [], hadErr: false, done: false };
        subJobs.push(sj);
        masterJob.subJobs = subJobs;
        masterJob.modelMsg = modelMsg;
        if (sliceEndIdx !== null) {
          messages.splice(sliceEndIdx + 1, 0, modelMsg);
          chat.updatedAt = Date.now();
          chat.messageCount = messages.length;
          Z.db.markChatDirty(targetChatId);
          if (Z.db.store.prefs.activeChatId === targetChatId) Z.emit('chat:render');
        } else {
          messages.push(modelMsg);
          chat.updatedAt = Date.now();
          chat.messageCount = messages.length;
          Z.db.markChatDirty(targetChatId);
          if (Z.turns?.appendTurnCard && Z.uiRefs?.chatCol?.querySelector('.zs-turn, .zs-turn-pair') && Z.db.store.prefs.activeChatId === targetChatId) {
            Z.turns.appendTurnCard(modelMsg);
          } else if (Z.db.store.prefs.activeChatId === targetChatId) {
            Z.emit('chat:render');
          }
        }
      }

      const hideTh = Boolean(Z.db.store.prefs?.hideThoughtsCtx);
      const preparedContents = [];
      let firstActiveMsg = null;
      for (const m of rawSlice) {
        if (masterJob.cancelled) return;
        if (m.hidden) continue;
        const parts = [];
        if (Array.isArray(m.attachments) && m.attachments.length) {
          for (const a of m.attachments) {
            if (masterJob.cancelled) return;
            if (!a || a.hidden) continue;
            if (a.kind === 'text') {
              parts.push([null, formatTextAttachmentForModel(a)]);
            } else if (a.kind === 'image' || a.kind === 'pdf' || a.kind === 'video' || a.kind === 'audio') {
              const curAcctEmail = String(getAccountInfo()?.email || '').trim();
              const foreignDrive = isDriveForeignToAccount(a);
              let activeDriveId = foreignDrive ? '' : (a.driveId || '');
              const overInline = Number(a.size) > 25 * 1024 * 1024;
              if (!activeDriveId && a.mediaId && (shouldUploadAttachmentToDrive(a) || overInline)) {
                try {
                  const rec = await Z.db.getMediaRecord(a.mediaId);
                  if (rec?.blob) {
                    state.statusText = `Uploading ${a.name || 'media'} to Drive...`;
                    Z.emit('rpc:status');
                    const up = await uploadBlobToDrive({ blob: rec.blob, name: a.name, mimeType: a.mimeType, sha256: a.sha256 || rec.sha256 });
                    if (up?.driveId) {
                      a.driveId = up.driveId;
                      if (up.driveOwner || curAcctEmail) a.driveOwner = up.driveOwner || curAcctEmail;
                      activeDriveId = up.driveId;
                      Z.db.markChatDirty(targetChatId);
                    }
                  }
                } catch (errUp) {
                  if (overInline) throw new Error(`File "${a.name || 'file'}" (>25 MB) needs Google Drive upload on current account: ${errUp?.message || errUp}`);
                }
                if (masterJob.cancelled) return;
              } else if (activeDriveId && !a.driveOwner && curAcctEmail) {
                a.driveOwner = curAcctEmail;
              }
              if (!activeDriveId && !a.mediaId && foreignDrive) {
                throw new Error(`"${a.name || 'file'}" belongs to ${a.driveOwner} on Google Drive and has no local copy in IndexedDB.`);
              }
              if (activeDriveId) {
                parts.push([null, null, null, null, null, [activeDriveId]]);
              } else if (a.mediaId) {
                if (overInline) throw new Error(`File "${a.name || 'file'}" exceeds 25 MB inline limit and failed Drive upload.`);
                const b64 = await Z.db.getMediaBase64(a.mediaId);
                if (b64) {
                  parts.push([null, null, [a.mimeType || 'application/octet-stream', b64]]);
                }
                if (masterJob.cancelled) return;
              }
            }
          }
        }
        const thExcl = Z.tokens?.isThoughtExcluded
          ? Z.tokens.isThoughtExcluded(m)
          : (typeof m.thoughtHidden === 'boolean' ? m.thoughtHidden : Boolean(hideTh && !m.shielded));
        const skipText = Boolean(thExcl && m.thought && !(m.text || '').trim());
        const effText = skipText ? '' : (Z.tokens?.getEffectiveMessageText ? Z.tokens.getEffectiveMessageText(m) : (m.text || ''));
        if (effText.length) parts.push([null, effText]);
        if (parts.length) {
          if (!firstActiveMsg) firstActiveMsg = m;
          preparedContents.push([parts, m.role]);
        }
      }
      if (!preparedContents.length) {
        for (const sj of subJobs) sj.modelMsg.errorMessage = 'No non-empty active messages or attachments to send.';
        allErr = true;
        return;
      }
      if (preparedContents[0]?.[1] === 'model' && firstActiveMsg?.isCompactSummary) {
        preparedContents.unshift([[[null, '[Compacted conversation history]']], 'user']);
      }

      const prefs = Z.db.store.prefs;
      const safety = buildSafetySettings();
      const genCfg = buildGenerationConfig();
      const sysPrompt = Z.db.getActiveSystemPrompt(chat);
      const sysPart = sysPrompt && sysPrompt.text.trim() ? [[[null, sysPrompt.text]], 'user'] : null;

      const isGemma = /^models\/gemma/i.test(String(usedModelId || ''));
      const runPrefs = Z.db.store.prefs;
      const tools = [];
      if (!isGemma && runPrefs.useCodeExecution) tools.push([[]]);
      if (!isGemma && runPrefs.useGoogleSearch) tools.push([null, null, null, []]);
      if (runPrefs.useUrlContext) tools.push([null, null, null, null, null, null, null, []]);
      let reqCtx = null;
      if (tools.length > 0) {
        let tz = 'UTC';
        try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (_) {}
        reqCtx = [[null, null, tz], null, true];
      }

      isMulti = subJobs.length > 1 || Boolean(masterJob.isDual);
      state.statusText = isMulti ? 'Streaming parallel...' : 'Streaming...';
      Z.emit('rpc:status');

      const cloneContentsForSubJob = () => (
        subJobs.length > 1
          ? preparedContents.map(([ps, r]) => [ps.map(p => (Array.isArray(p) ? p.slice() : p)), r])
          : preparedContents
      );

      const syncDualProgressStatus = () => {
        if (!isMulti || masterJob.cancelled) return;
        const left = subJobs.filter(x => !x.done).map(x => x.sideLabel || '#');
        if (left.length > 0) {
          state.statusTone = 'wait';
          state.statusText = `Streaming (${left.join('+')} left)...`;
          Z.emit('rpc:status');
        }
      };

      const executeSubJob = async (sj) => {
        const modelMsg = sj.modelMsg;
        const jobContents = cloneContentsForSubJob();
        const streamFeedback = { finishReason: 0, finishMessage: '', ratings: [] };
        const tStart = performance.now();

        const ensureGroundingData = () => {
          if (!modelMsg.groundingData) {
            modelMsg.groundingData = { chunks: [], supports: [], queries: [], searchSuggestions: [], urls: [], liveStatus: '' };
          }
          return modelMsg.groundingData;
        };
        const mergeUniqueStrings = (target, items) => {
          for (const s of items || []) {
            if (typeof s === 'string' && s.trim() && !target.includes(s.trim())) target.push(s.trim());
          }
        };
        const upsertUrlStatus = (target, url, status) => {
          if (!url) return;
          const existing = target.find(x => x.url === url);
          if (existing) {
            if (status && (status !== 'PENDING' || !existing.status)) existing.status = status;
          } else {
            target.push({ url, status: status || 'PENDING' });
          }
        };
        const mergeSuggestions = (target, items) => {
          for (const it of items || []) {
            if (!it?.query || !it?.url) continue;
            if (!target.some(x => x.query === it.query && x.url === it.url)) target.push({ query: it.query, url: it.url });
          }
        };
        const mergeSupports = (target, items) => {
          for (const s of items || []) {
            if (!s || !Number.isFinite(s.endByte) || !s.chunkIndices?.length) continue;
            const key = `${s.endByte}:${s.chunkIndices.join(',')}`;
            if (!target.some(x => `${x.endByte}:${x.chunkIndices.join(',')}` === key)) {
              target.push({ startByte: s.startByte || 0, endByte: s.endByte, text: s.text || '', chunkIndices: s.chunkIndices.slice() });
            }
          }
        };

        const finalizeBlockedTurn = (reason, extraMessage = '') => {
          const hasAns = (modelMsg.text || '').trim().length > 0;
          const hasThought = (modelMsg.thought || '').trim().length > 0;
          let stage = 'zero';
          if (hasAns) {
            stage = 'answer';
            if (!modelMsg.text.trimEnd().endsWith('...')) {
              modelMsg.text = modelMsg.text.replace(/\s+$/, '') + '\n...';
            }
          } else if (hasThought) {
            stage = 'thought';
            modelMsg.text = '...';
          } else {
            stage = 'zero';
            modelMsg.text = '...';
          }
          const codeLabel = BLOCK_REASON_LABELS.get(reason) || `BLOCKED (${reason})`;
          modelMsg.promptFeedback = {
            finishReason: reason,
            codeLabel,
            rescueStage: stage,
            finishMessage: extraMessage || streamFeedback.finishMessage || '',
            ratings: streamFeedback.ratings.slice(),
            isLowRisk: !streamFeedback.ratings.some(r => r.probability >= 3),
            dismissed: false,
          };
          delete modelMsg.errorMessage;
          if (!isMulti) {
            state.errorText = '';
            state.statusTone = 'err';
            state.statusText = `Blocked · ${codeLabel}`;
          }
        };

        let activeGenCfg = Array.isArray(genCfg) ? genCfg.slice() : buildGenerationConfig(usedModelId);
        let activeThinkingLevel = getEffectiveThinkingLevel(usedModelId);
        let thinkingFallbackUsed = false;

        const attemptRpc = async () => {
          const aaReady = getAaReadyPromise(state.aa);
          if (aaReady) await aaReady;
          const buildReq = (tok) => new state.reqCls(
            tools.length > 0
              ? [usedModelId, deepCloneJson(jobContents), deepCloneJson(safety), deepCloneJson(activeGenCfg), tok, deepCloneJson(sysPart), deepCloneJson(tools), null, null, null, true, null, null, deepCloneJson(reqCtx)]
              : [usedModelId, deepCloneJson(jobContents), deepCloneJson(safety), deepCloneJson(activeGenCfg), tok, deepCloneJson(sysPart), [], null, null, null, true]
          );
          const req1 = buildReq(null);
          const hash = await state.zaFn(req1);
          const tok = await state.waaTokenFn(state.aa, hash);
          state.lastWaaTokenLen = String(tok || '').length;
          if (state.warmupBaseLen > 0 && state.lastWaaTokenLen > 0) {
            state.warmupDelta = Math.max(state.warmupDelta, state.lastWaaTokenLen - state.warmupBaseLen);
          }
          if (state.warmupDelta >= 45 || state.lastWaaTokenLen > 1530) state.waaConfirmedWarm = true;
          const req2 = buildReq(tok);

          let lastSaveTs = performance.now();
          const stallMs = Number(state.streamStallTimeoutMs) > 0 ? Number(state.streamStallTimeoutMs) : STREAM_STALL_TIMEOUT_MS;
          return new Promise((resolve, reject) => {
            if (masterJob.cancelled || sj.cancelled) { resolve(); return; }
            const st = state.liveFy.generateContent(req2, {});
            sj.stream = st;
            if (!isMulti) masterJob.stream = st;

            let settled = false;
            let stallTimer = null;
            const clearStall = () => {
              if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
            };
            const armStall = () => {
              clearStall();
              stallTimer = setTimeout(() => {
                if (settled) return;
                settled = true;
                try { st?.cancel?.(); } catch (_) {}
                const stallErr = new Error(`Stream stalled (no data for ${Math.round(stallMs / 1000)}s)`);
                stallErr.noRetry = true;
                stallErr.isStreamStall = true;
                reject(stallErr);
              }, stallMs);
            };
            armStall();

            st.on('data', (resp) => {
              if (settled || masterJob.cancelled || sj.cancelled) return;
              armStall();
              const piece = parseChunkParts(resp);
              if (piece.toolCalls?.length) {
                const gnd = ensureGroundingData();
                for (const tc of piece.toolCalls) {
                  if (tc.urls?.length) {
                    for (const u of tc.urls) upsertUrlStatus(gnd.urls, u, 'PENDING');
                    gnd.liveStatus = tc.urls.length > 1 ? 'Reading URLs...' : 'Reading URL...';
                  }
                  if (tc.queries?.length) {
                    mergeUniqueStrings(gnd.queries, tc.queries);
                    gnd.liveStatus = 'Searching Google...';
                  }
                }
              }
              if (piece.urlContextMetadata?.length) {
                const gnd = ensureGroundingData();
                for (const um of piece.urlContextMetadata) upsertUrlStatus(gnd.urls, um.url, um.status);
              }
              if (piece.searchSuggestions?.length) {
                const gnd = ensureGroundingData();
                mergeSuggestions(gnd.searchSuggestions, piece.searchSuggestions);
              }
              if (piece.grounding) {
                const gnd = ensureGroundingData();
                if (piece.grounding.chunks?.length) gnd.chunks = piece.grounding.chunks;
                if (piece.grounding.supports?.length) mergeSupports(gnd.supports, piece.grounding.supports);
                if (piece.grounding.queries?.length) mergeUniqueStrings(gnd.queries, piece.grounding.queries);
                if (piece.grounding.searchSuggestions?.length) mergeSuggestions(gnd.searchSuggestions, piece.grounding.searchSuggestions);
              }
              if (piece.thought) {
                if (!modelMsg.thoughtStartAt) modelMsg.thoughtStartAt = Date.now();
                modelMsg.thought = (modelMsg.thought || '') + piece.thought;
              }
              if (piece.images?.length) {
                for (const im of piece.images) {
                  const imgIdx = (modelMsg.attachments?.length || 0) + sj.incomingImgPromises.length + 1;
                  const pSave = (async () => {
                    try {
                      const blob = base64ToBlob(im.base64, im.mimeType);
                      const rec = await Z.db.saveMediaBlob({
                        blob,
                        mimeType: im.mimeType,
                        name: `generated_${imgIdx}.${(im.mimeType.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'png'}`,
                        kind: 'image',
                      });
                      if (rec) {
                        if (!Array.isArray(modelMsg.attachments)) modelMsg.attachments = [];
                        modelMsg.attachments.push({
                          id: uid('att'),
                          kind: 'image',
                          name: rec.name,
                          mimeType: rec.mimeType,
                          size: rec.size,
                          sha256: rec.sha256,
                          mediaId: rec.id,
                        });
                        if (Z.db.store.prefs.activeChatId === targetChatId) {
                          Z.emit('turn:stream', { chatId: targetChatId, msg: modelMsg });
                        }
                      }
                    } catch (_) {}
                  })();
                  sj.incomingImgPromises.push(pSave);
                }
              }
              if (piece.text) {
                if (!modelMsg.firstTextAt) modelMsg.firstTextAt = Date.now();
                modelMsg.text += piece.text;
                if (modelMsg.groundingData?.liveStatus) modelMsg.groundingData.liveStatus = '';
              }
              if (piece.finishReason > 0) streamFeedback.finishReason = piece.finishReason;
              if (piece.promptBlockReason > 0 && !streamFeedback.finishReason) {
                streamFeedback.finishReason = PROMPT_FEEDBACK_BLOCK_MAP.get(piece.promptBlockReason) || 8;
              }
              if (piece.finishMessage) streamFeedback.finishMessage = piece.finishMessage;
              if (piece.ratings?.length) mergeSafetyRatings(streamFeedback.ratings, piece.ratings);
              if (piece.usage) {
                if (Number.isFinite(piece.usage.thoughtTokens) && piece.usage.thoughtTokens > 0) {
                  modelMsg.thoughtTokenCount = piece.usage.thoughtTokens;
                }
                if (Number.isFinite(piece.usage.candidatesTokens) && piece.usage.candidatesTokens > 0) {
                  modelMsg.candidatesTokenCount = piece.usage.candidatesTokens;
                }
              }
              if (Z.db.store.prefs.activeChatId === targetChatId) {
                Z.emit('turn:stream', { chatId: targetChatId, msg: modelMsg });
              }
              const now = performance.now();
              if (now - lastSaveTs > 500) {
                Z.db.markChatDirty(targetChatId);
                lastSaveTs = now;
              }
            });
            st.on('error', (err) => {
              clearStall();
              if (settled) return;
              settled = true;
              reject(err);
            });
            st.on('end', () => {
              clearStall();
              if (settled) return;
              settled = true;
              resolve();
            });
          });
        };

        try {
          for (let attempt = 0; attempt < 4; attempt++) {
            try {
              await attemptRpc();
              break;
            } catch (err1) {
              if (masterJob.cancelled || sj.cancelled) break;
              if (err1?.noRetry) throw err1;

              const rlCls = classifyRateLimitErr(err1);
              if (rlCls && rlCls.retryable === false) {
                if (err1 && typeof err1 === 'object' && !Object.isFrozen(err1)) {
                  err1.noRetry = true;
                  err1.rateLimitInfo = rlCls;
                  throw err1;
                }
                const wrapped = new Error(String(err1?.message || err1));
                wrapped.noRetry = true;
                wrapped.rateLimitInfo = rlCls;
                throw wrapped;
              }

              const hasPartial = Boolean(modelMsg.text || modelMsg.thought || modelMsg.attachments?.length);
              if (!thinkingFallbackUsed && activeThinkingLevel === 6 && !hasPartial && isThinkingOffError(err1)) {
                thinkingFallbackUsed = true;
                const meta = getModelMeta(usedModelId);
                if (meta) meta.supportsThinkingOff = false;
                state.thinkingOffUnsupportedModels.add(usedModelId);
                activeThinkingLevel = 4;
                if (!Array.isArray(activeGenCfg)) activeGenCfg = buildGenerationConfig(usedModelId);
                while (activeGenCfg.length < 16) activeGenCfg.push(null);
                activeGenCfg[16] = [true, null, null, 4];
                state.statusTone = 'wait';
                state.statusText = 'Thinking OFF unsupported — retrying as Minimal...';
                Z.emit('rpc:status');
                continue;
              }

              const waaCls = classifyWaa403(err1);
              if (waaCls.is403 && waaCls.isColdWaa) {
                err1.isColdWaa = true;
                err1.noRetry = true;
                state.statusTone = 'err';
                state.statusText = 'Cold WAA (403) — interact with page and retry';
                Z.emit('rpc:status');
                throw err1;
              }

              if (waaCls.is403 && waaCls.isRetryable && attempt < 2) {
                state.statusTone = 'wait';
                state.statusText = `Warming up WAA — retrying (${attempt + 1}/2)...`;
                Z.emit('rpc:status');
                await new Promise(r => setTimeout(r, attempt === 0 ? 1200 : 2200));
                if (masterJob.cancelled || sj.cancelled) break;
                modelMsg.text = '';
                modelMsg.thought = '';
                delete modelMsg.attachments;
                delete modelMsg.groundingData;
                streamFeedback.finishReason = 0;
                streamFeedback.finishMessage = '';
                streamFeedback.ratings = [];
                delete modelMsg.thoughtTokenCount;
                delete modelMsg.thoughtStartAt;
                delete modelMsg.firstTextAt;
                delete modelMsg.thoughtEndAt;
                delete modelMsg.finishReason;
                delete modelMsg.maxTokensDismissed;
              } else {
                throw err1;
              }
            }
          }
          if (!state.siteWiped) wipeOriginalSite();
          if (!state.waaReady || state.statusTone !== 'ok') cleanupWaaWarmupMonitor();
          state.waaReady = true;
          modelMsg.durationMs = Math.round(performance.now() - tStart);
          if (!masterJob.cancelled && !sj.cancelled) {
            const fr = streamFeedback.finishReason;
            const isZeroBlock = fr === 0 && (
              isPolicyErrorMessage(streamFeedback.finishMessage)
              || streamFeedback.ratings.some(r => r.probability >= 2)
            );
            const isBlocked = BLOCK_FINISH_REASONS.has(fr) || isZeroBlock;
            if (isBlocked) {
              finalizeBlockedTurn(fr || (isZeroBlock ? inferFinishReasonFromText(streamFeedback.finishMessage) : 8));
            } else {
              if (fr > 0) modelMsg.finishReason = fr;
              if (!isMulti) {
                if (fr === 2) {
                  state.statusTone = 'wait';
                  state.statusText = `Max tokens (${(modelMsg.durationMs / 1000).toFixed(2)}s)`;
                } else {
                  state.statusTone = 'ok';
                  state.statusText = `OK (${(modelMsg.durationMs / 1000).toFixed(2)}s)`;
                }
              }
            }
          }
        } catch (e) {
          if (!masterJob.cancelled && !sj.cancelled) {
            const errStr = extractErrBlob(e) || String(e?.details || e?.message || e);
            const rlCls = e?.rateLimitInfo || classifyRateLimitErr(e);
            const fr = streamFeedback.finishReason;
            modelMsg.durationMs = Math.round(performance.now() - tStart);
            if (BLOCK_FINISH_REASONS.has(fr) || (!rlCls && isPolicyErrorMessage(errStr))) {
              const reason = BLOCK_FINISH_REASONS.has(fr) ? fr : inferFinishReasonFromText(errStr);
              finalizeBlockedTurn(reason, errStr);
            } else {
              sj.hadErr = true;
              anyErr = true;
              const displayErr = rlCls ? `${rlCls.title}\n${errStr}\n${rlCls.detail}` : errStr;
              modelMsg.errorMessage = displayErr;
              if (!isMulti) {
                state.errorText = displayErr;
                state.statusTone = 'err';
                state.statusText = rlCls ? rlCls.title : 'RPC error';
              }
            }
          }
        } finally {
          sj.done = true;
          if (sj.incomingImgPromises.length) {
            try { await Promise.all(sj.incomingImgPromises); } catch (_) {}
          }
          if (modelMsg.thoughtStartAt && !modelMsg.firstTextAt && !modelMsg.thoughtEndAt) {
            modelMsg.thoughtEndAt = Date.now();
          }
          modelMsg.isStreaming = false;
          if (modelMsg.groundingData?.liveStatus) modelMsg.groundingData.liveStatus = '';
          if (isMulti) {
            if (Z.db.store.prefs.activeChatId === targetChatId) {
              Z.turns?.patchTurnCard?.(modelMsg.id);
            }
            syncDualProgressStatus();
          }
        }
      };

      await Promise.all(subJobs.map(sj => executeSubJob(sj)));
      allErr = subJobs.length > 0 && subJobs.every(x => x.hadErr);
      if (isMulti && !masterJob.cancelled) {
        if (allErr) {
          state.statusTone = 'err';
          state.statusText = 'RPC error';
        } else {
          const durs = subJobs.map(s => `${((s.modelMsg.durationMs || 0) / 1000).toFixed(2)}s`).join(' / ');
          state.statusTone = 'ok';
          state.statusText = `OK (${durs})`;
        }
      }
    } catch (e) {
      if (!masterJob.cancelled) {
        const errStr = extractErrBlob(e) || String(e?.details || e?.message || e);
        const rlCls = e?.rateLimitInfo || classifyRateLimitErr(e);
        const displayErr = rlCls ? `${rlCls.title}\n${errStr}\n${rlCls.detail}` : errStr;
        anyErr = true;
        allErr = true;
        state.errorText = displayErr;
        state.statusTone = 'err';
        state.statusText = rlCls ? rlCls.title : 'RPC error';
      }
    } finally {
      if (abortEarlyUnlock) return;
      for (const sj of masterJob.subJobs) {
        if (sj.incomingImgPromises?.length) {
          try { await Promise.all(sj.incomingImgPromises); } catch (_) {}
        }
        if (sj.modelMsg) {
          sj.modelMsg.isStreaming = false;
          if (sj.modelMsg.groundingData?.liveStatus) sj.modelMsg.groundingData.liveStatus = '';
        }
      }
      const stillOwnsLock = state.activeStreams.get(targetChatId) === masterJob;
      if (stillOwnsLock) {
        state.activeStreams.delete(targetChatId);
        syncGlobalGeneratingFlag();
      }
      const chatStillExists = Z.db.store.chats.some(c => c.id === targetChatId);
      if (chatStillExists) {
        Z.db.markChatDirty(targetChatId, true);
        if (masterJob.subJobs.length && !masterJob.cancelled && (Z.db.store.prefs.activeChatId !== targetChatId || document.hidden)) {
          if (Z.db.store.prefs.activeChatId !== targetChatId) {
            state.unreadReadyChats.add(targetChatId);
          }
          notifyBgGenerationDone(chat, !allErr);
        }
        if (Z.db.store.prefs.activeChatId === targetChatId) {
          let allPatched = masterJob.subJobs.length > 0;
          for (const sj of masterJob.subJobs) {
            if (!sj.modelMsg || !Z.turns?.patchTurnCard?.(sj.modelMsg.id)) {
              allPatched = false;
            }
          }
          if (!allPatched) Z.emit('chat:render');
        }
      }
      if (stillOwnsLock || !state.activeStreams.has(targetChatId)) {
        Z.emit('rpc:generating', { chatId: targetChatId, generating: false, ok: !allErr && (!anyErr || isMulti), cancelled: masterJob.cancelled, dual: isDualEvent });
        Z.emit('rpc:status');
      }
    }
  }

  function stopGeneration(chatId = null) {
    const targetChatId = chatId || Z.db.getActiveChat()?.id;
    const job = targetChatId ? state.activeStreams.get(targetChatId) : null;
    if (!job) return;
    job.cancelled = true;
    try { job.abortCtrl?.abort(); } catch (_) {}
    const list = Array.isArray(job.subJobs) && job.subJobs.length ? job.subJobs : [job];
    for (const sj of list) {
      sj.cancelled = true;
      if (sj.stream && typeof sj.stream.cancel === 'function') {
        try { sj.stream.cancel(); } catch (_) {}
      }
      if (sj.modelMsg) {
        if (sj.modelMsg.thoughtStartAt && !sj.modelMsg.firstTextAt && !sj.modelMsg.thoughtEndAt) {
          sj.modelMsg.thoughtEndAt = Date.now();
        }
        sj.modelMsg.isStreaming = false;
      }
    }
    state.activeStreams.delete(targetChatId);
    syncGlobalGeneratingFlag();
    Z.db.markChatDirty(targetChatId, true);
    Z.emit('rpc:generating', { chatId: targetChatId, generating: false, cancelled: true, dual: Boolean(job.isDual) });
    if (Z.db.store.prefs.activeChatId === targetChatId) {
      let ok = list.length > 0;
      for (const sj of list) {
        if (!sj.modelMsg?.id || !Z.turns?.patchTurnCard?.(sj.modelMsg.id)) ok = false;
      }
      if (!ok) Z.emit('chat:render');
    }
  }

  function rerunTurn(idx) {
    const chat = Z.db.getActiveChat();
    const messages = Z.db.getActiveMessages();
    const m = messages[idx];
    if (!m || !chat || state.activeStreams.has(chat.id)) return;
    if (m.isCompactSummary) {
      Z.io?.showToast?.('Cannot rerun a compaction summary turn');
      return;
    }
    if (m.compactedIntoId) {
      Z.io?.showToast?.('Cannot rerun a compacted turn — restore compacted turns first');
      return;
    }
    if (m.hidden) {
      Z.io?.showToast?.('Cannot rerun a hidden turn — unhide it first');
      return;
    }
    const pairAdapter = Z.getTurnPairAdapter?.() || null;
    if (m.role === 'model') {
      const span = pairAdapter?.findSpanAt?.(messages, idx) || { start: idx, count: 1, paired: false };
      if (span.paired) {
        runGenerationCore({ replaceMsgId: m.id, allowWhenUndecided: true });
      } else if (idx > 0) {
        const check = validateSliceForGeneration(messages.slice(0, idx), { isComposerSubmit: false, checkLastNonHidden: true });
        if (!check.ok) {
          Z.io?.showToast?.(check.toast);
          return;
        }
        messages.splice(idx, 1);
        Z.db.markChatDirty(chat.id);
        runGenerationCore({ sliceEndIdx: idx - 1, allowWhenUndecided: false });
      }
    } else {
      const check = validateSliceForGeneration(messages.slice(0, idx + 1), { isComposerSubmit: false, checkLastNonHidden: true });
      if (!check.ok) {
        Z.io?.showToast?.(check.toast);
        return;
      }
      if (idx + 1 < messages.length && messages[idx + 1].role === 'model') {
        const span = pairAdapter?.findSpanAt?.(messages, idx + 1) || { start: idx + 1, count: 1, paired: false };
        const spanSlice = messages.slice(span.start, span.start + span.count);
        const touchesCompact = spanSlice.some((x) => Boolean(x?.isCompactSummary || x?.compactedIntoId));
        if (!touchesCompact) {
          messages.splice(idx + 1, span.count);
          Z.db.markChatDirty(chat.id);
        }
      }
      runGenerationCore({ sliceEndIdx: idx });
    }
  }

  function continueMaxTokensTurn(msgId) {
    const chat = Z.db.getActiveChat();
    const messages = Z.db.getActiveMessages();
    if (!chat || !Array.isArray(messages) || !msgId || state.activeStreams.has(chat.id)) return false;
    const undecidedGroup = Z.getTurnPairAdapter?.()?.findFirstUndecidedAbGroup?.(messages);
    if (undecidedGroup) {
      Z.getTurnPairAdapter?.()?.notifyUndecidedDualPair?.(undecidedGroup);
      return false;
    }
    const idx = messages.findIndex((x) => x && x.id === msgId);
    if (idx < 0) return false;
    const m = messages[idx];
    if (!m || m.isStreaming || m.hidden || Number(m.finishReason) !== 2) return false;
    let lastNonHiddenIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i] && !messages[i].hidden) {
        lastNonHiddenIdx = i;
        break;
      }
    }
    if (idx !== lastNonHiddenIdx) {
      Z.io?.showToast?.('Continue is only available on the latest response');
      return false;
    }
    m.maxTokensDismissed = true;
    const contMsg = {
      id: uid('msg'),
      role: 'user',
      text: 'Continue seamlessly from where you left off without repeating previous text.',
      timestamp: Date.now(),
    };
    messages.push(contMsg);
    chat.messageCount = messages.length;
    Z.db.markChatDirty(chat.id);
    if (Z.turns?.patchTurnCard) Z.turns.patchTurnCard(msgId);
    if (Z.turns?.appendTurnCard) Z.turns.appendTurnCard(contMsg);
    else Z.emit('chat:render');
    runGenerationCore({ sliceEndIdx: messages.length - 1 });
    return true;
  }

  // Defensive JSON deep-clone pattern adapted from cinkoxid/Remake-For-Ai-Studio-V2
  // to prevent Closure JSPB ownership collisions (Error: L inside zaFn) on reused arrays.
  function deepCloneJson(val) {
    if (val === null || val === undefined || typeof val !== 'object') return val;
    try {
      return JSON.parse(JSON.stringify(val));
    } catch (_) {
      const cloneFallback = (v, seen) => {
        if (v === null || v === undefined || typeof v !== 'object') return v;
        if (seen.has(v)) return null;
        seen.add(v);
        if (Array.isArray(v)) return v.map((x) => cloneFallback(x, seen));
        const o = {};
        for (const k of Object.keys(v)) o[k] = cloneFallback(v[k], seen);
        return o;
      };
      return cloneFallback(val, new WeakSet());
    }
  }

  // Normalize legacy/shorthand sysPart shapes into MakerSuite Content proto [[[null, text]], 'user'].
  function normalizeSysPart(sysPart) {
    if (!sysPart) return null;
    if (typeof sysPart === 'string') return sysPart.trim() ? [[[null, sysPart]], 'user'] : null;
    if (!Array.isArray(sysPart)) return null;
    if (sysPart.length === 2 && Array.isArray(sysPart[0]) && typeof sysPart[1] === 'string') {
      const cloned = deepCloneJson(sysPart);
      const hasNonEmpty = cloned[0].some((p) => {
        if (typeof p === 'string') return p.trim().length > 0;
        if (Array.isArray(p) && typeof p[1] === 'string') return p[1].trim().length > 0;
        return Boolean(p);
      });
      return hasNonEmpty ? cloned : null;
    }
    if (sysPart.length === 2 && sysPart[0] === null && typeof sysPart[1] === 'string') {
      return sysPart[1].trim() ? [[[null, sysPart[1]]], 'user'] : null;
    }
    if (
      sysPart.length === 1
      && Array.isArray(sysPart[0])
      && sysPart[0].length === 2
      && sysPart[0][0] === null
      && typeof sysPart[0][1] === 'string'
    ) {
      return sysPart[0][1].trim() ? [[[null, sysPart[0][1]]], 'user'] : null;
    }
    return deepCloneJson(sysPart);
  }

  function sleepAbortable(ms, signal) {
    if (!signal) return new Promise((r) => setTimeout(r, ms));
    if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  function extractInlineMediaDeep(rootVal, mimePrefix = 'image/', minLen = 64, dedupe = true) {
    const found = [];
    const seen = dedupe ? new Set() : null;
    const walk = (node, depth = 0) => {
      if (!node || depth > 14 || typeof node !== 'object') return;
      const arr = unwrapVal(node);
      if (Array.isArray(arr)) {
        if (
          typeof arr[0] === 'string'
          && arr[0].startsWith(mimePrefix)
          && typeof arr[1] === 'string'
          && arr[1].length > minLen
        ) {
          if (seen) {
            const sig = arr[0] + ':' + arr[1].length + ':' + arr[1].slice(0, 48);
            if (!seen.has(sig)) {
              seen.add(sig);
              found.push({ mimeType: arr[0], base64: arr[1] });
            }
          } else {
            found.push({ mimeType: arr[0], base64: arr[1] });
          }
          return;
        }
        for (let i = 0; i < arr.length; i++) walk(arr[i], depth + 1);
      }
    };
    walk(rootVal, 0);
    return found;
  }

  async function streamRawGenerateContent({
    modelId,
    contents,
    safetySettings = null,
    generationConfig = null,
    sysPart = null,
    tools = null,
    preserveStopSequences = false,
    signal = null,
    onChunk = null,
  } = {}) {
    if (!state.liveFy || !state.reqCls || !state.waaTokenFn || !state.zaFn || !state.aa) {
      throw new Error('RPC engine not ready');
    }
    if (!modelId) throw new Error('Model ID missing');
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const safety = Array.isArray(safetySettings) ? deepCloneJson(safetySettings) : buildSafetySettings();
    const genCfg = Array.isArray(generationConfig) ? deepCloneJson(generationConfig) : [null, [], null, null, 1, 0.95, 64];
    if (!preserveStopSequences) genCfg[1] = [];
    const normSysPart = normalizeSysPart(sysPart);
    const toolList = Array.isArray(tools) ? deepCloneJson(tools) : [];

    const out = {
      text: '',
      thought: '',
      images: [],
      audios: [],
      finishReason: 0,
      finishMessage: '',
      ratings: [],
      promptBlockReason: 0,
      blockLabel: '',
    };
    const seenImgSigs = new Set();
    let thinkingFallbackUsed = false;

    const attemptOnce = async () => {
      const aaReady = getAaReadyPromise(state.aa);
      if (aaReady) await aaReady;
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

      const buildReq = (tok) => new state.reqCls(
        toolList.length > 0
          ? [modelId, deepCloneJson(contents), deepCloneJson(safety), deepCloneJson(genCfg), tok, deepCloneJson(normSysPart), deepCloneJson(toolList), null, null, null, true]
          : [modelId, deepCloneJson(contents), deepCloneJson(safety), deepCloneJson(genCfg), tok, deepCloneJson(normSysPart), [], null, null, null, true]
      );
      const req1 = buildReq(null);
      const hash = await state.zaFn(req1);
      const tok = await state.waaTokenFn(state.aa, hash);
      state.lastWaaTokenLen = String(tok || '').length;
      if (state.warmupBaseLen > 0 && state.lastWaaTokenLen > 0) {
        state.warmupDelta = Math.max(state.warmupDelta, state.lastWaaTokenLen - state.warmupBaseLen);
      }
      if (state.warmupDelta >= 45 || state.lastWaaTokenLen > 1530) state.waaConfirmedWarm = true;
      const req2 = buildReq(tok);

      const stallMs = Number(state.streamStallTimeoutMs) > 0 ? Number(state.streamStallTimeoutMs) : STREAM_STALL_TIMEOUT_MS;
      return new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        const st = state.liveFy.generateContent(req2, {});
        let settled = false;
        let lastStatusErr = null;
        let stallTimer = null;
        const clearStall = () => {
          if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
        };
        const onAbort = () => {
          clearStall();
          if (settled) return;
          settled = true;
          try { st?.cancel?.(); } catch (_) {}
          reject(new DOMException('Aborted', 'AbortError'));
        };
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
        const cleanup = () => {
          clearStall();
          if (signal) signal.removeEventListener('abort', onAbort);
        };
        const armStall = () => {
          clearStall();
          stallTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            try { st?.cancel?.(); } catch (_) {}
            const stallErr = new Error(`Stream stalled (no data for ${Math.round(stallMs / 1000)}s)`);
            stallErr.noRetry = true;
            stallErr.isStreamStall = true;
            reject(stallErr);
          }, stallMs);
        };
        armStall();

        st.on('data', (resp) => {
          if (settled || signal?.aborted) return;
          armStall();
          const piece = parseChunkParts(resp);
          if (piece.thought) out.thought += piece.thought;
          if (piece.text) out.text += piece.text;

          const imgs = piece.images?.length ? piece.images : extractInlineMediaDeep(resp, 'image/', 64, true);
          for (const im of imgs) {
            if (!im?.base64 || !im?.mimeType) continue;
            const sig = im.mimeType + ':' + im.base64.length + ':' + im.base64.slice(0, 48);
            if (!seenImgSigs.has(sig)) {
              seenImgSigs.add(sig);
              out.images.push(im);
            }
          }
          const auds = piece.audios?.length ? piece.audios : extractInlineMediaDeep(resp, 'audio/', 8, false);
          if (auds.length) out.audios.push(...auds);
          piece.newAudios = auds;
          if (piece.finishReason > 0) out.finishReason = piece.finishReason;
          if (piece.promptBlockReason > 0 && !out.finishReason) {
            out.promptBlockReason = piece.promptBlockReason;
            out.finishReason = PROMPT_FEEDBACK_BLOCK_MAP.get(piece.promptBlockReason) || 8;
          }
          if (piece.finishMessage) out.finishMessage = piece.finishMessage;
          if (piece.ratings?.length) mergeSafetyRatings(out.ratings, piece.ratings);
          if (typeof onChunk === 'function') {
            try { onChunk(piece, out); } catch (_) {}
          }
        });
        st.on('status', (stObj) => {
          const code = Number(stObj?.code ?? 0);
          if (Number.isFinite(code) && code > 0) {
            const msg = String(stObj?.details || stObj?.message || `gRPC status ${code}`);
            const stErr = new Error(msg);
            stErr.code = code;
            stErr.details = stObj?.details || msg;
            lastStatusErr = stErr;
          }
        });
        st.on('error', (err) => { cleanup(); if (!settled) { settled = true; reject(err); } });
        st.on('end', () => {
          cleanup();
          if (!settled) {
            settled = true;
            if (lastStatusErr) reject(lastStatusErr);
            else resolve();
          }
        });
      });
    };

    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await attemptOnce();
        break;
      } catch (err) {
        if (err?.name === 'AbortError' || signal?.aborted) throw err;
        if (err?.noRetry) throw err;
        const rlCls = classifyRateLimitErr(err);
        if (rlCls && rlCls.retryable === false) {
          if (err && typeof err === 'object' && !Object.isFrozen(err)) {
            err.noRetry = true;
            err.rateLimitInfo = rlCls;
            throw err;
          }
          const wrapped = new Error(String(err?.message || err));
          wrapped.noRetry = true;
          wrapped.rateLimitInfo = rlCls;
          throw wrapped;
        }
        const hasPartial = out.images.length > 0 || out.audios.length > 0 || out.text.length > 0;
        if (!thinkingFallbackUsed && genCfg[16]?.[3] === 6 && !hasPartial && isThinkingOffError(err)) {
          thinkingFallbackUsed = true;
          const meta = getModelMeta(modelId);
          if (meta) meta.supportsThinkingOff = false;
          state.thinkingOffUnsupportedModels.add(modelId);
          genCfg[16] = [true, null, null, 4];
          continue;
        }
        const waaCls = classifyWaa403(err);
        if (waaCls.is403 && waaCls.isColdWaa) {
          err.isColdWaa = true;
          err.noRetry = true;
          throw err;
        }
        if (waaCls.is403 && waaCls.isRetryable && !hasPartial && attempt < 2) {
          await sleepAbortable(attempt === 0 ? 1200 : 2200, signal);
          out.text = '';
          out.thought = '';
          out.images = [];
          out.audios = [];
          seenImgSigs.clear();
          out.finishReason = 0;
          out.finishMessage = '';
          out.ratings = [];
          out.promptBlockReason = 0;
          continue;
        }
        throw err;
      }
    }

    if (out.finishReason > 0 && BLOCK_FINISH_REASONS.has(out.finishReason)) {
      out.blockLabel = BLOCK_REASON_LABELS.get(out.finishReason) || `BLOCKED (${out.finishReason})`;
    } else if (out.finishReason === 0 && (isPolicyErrorMessage(out.finishMessage) || out.ratings.some(r => r.probability >= 2))) {
      const rsn = inferFinishReasonFromText(out.finishMessage);
      out.finishReason = rsn;
      out.blockLabel = BLOCK_REASON_LABELS.get(rsn) || 'BLOCKED';
    }
    return out;
  }

    Object.assign(rpc, {
      BLOCK_FINISH_REASONS,
      BLOCK_REASON_LABELS,
      parseChunkParts,
      getEffectiveMediaResolution,
      buildSafetySettings,
      normalizeStopSequences,
      buildGenerationConfig,
      isChatGenerating,
      isAnyGenerating,
      hasUnreadReady,
      clearUnreadReady,
      formatTextAttachmentForModel,
      validateSliceForGeneration,
      runGeneration,
      runGenerationCore,
      stopGeneration,
      rerunTurn,
      continueMaxTokensTurn,
      deepCloneJson,
      normalizeSysPart,
      streamRawGenerateContent,
      base64ToBlob,
      classifyWaa403,
      isThinkingOffError,
    });

    if (typeof Notification === 'function') {
      if (Notification.permission === 'default') {
        window.addEventListener('pointerdown', () => {
          try { Notification.requestPermission().catch(() => {}); } catch (_) {}
        }, { once: true, capture: true });
      }
      document.addEventListener('visibilitychange', () => { if (!document.hidden) clearBgNotification(); });
      window.addEventListener('focus', clearBgNotification);
    }

    startEngine();
  } finally {
    delete Z.__rpcBoot;
  }
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 03c_rpc_generation.js <<<<<<<<<<<<<<<<<<<<
