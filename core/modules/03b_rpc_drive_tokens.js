// >>>>>>>>>>>>>>>>>>>> MODULE: 03b_rpc_drive_tokens.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 03b: GOOGLE DRIVE STORAGE & EXACT TOKEN COUNTING === */
(() => {
  'use strict';
  try { if (window.top !== window.self) return; } catch (_) { return; }

  const Z = window.__aisZero;
  const rpc = Z?.rpc;
  const B = Z?.__rpcBoot;
  if (!Z || !rpc || !B || !Z.registerModule('03b_rpc_drive_tokens', { name: 'RPC Drive Storage & Token Counting' })) return;

  const {
    state,
    scanNs,
    getAccountInfo,
    ensureListModelsFallback,
    hydrateModelProtos,
    getDefaultMediaResolutionForModel,
  } = rpc;
  const {
    normalizeBaseUrl,
    parseJsonWireRaw,
    isRateLimitErr,
    directCountTokensProbe,
  } = B;

  function extractTokenString(val) {
    if (typeof val === 'string' && val.length > 20) return val;
    if (Array.isArray(val)) {
      for (const item of val) {
        const hit = extractTokenString(item);
        if (hit) return hit;
      }
    } else if (val && typeof val === 'object') {
      for (const item of Object.values(val)) {
        const hit = extractTokenString(item);
        if (hit) return hit;
      }
    }
    return '';
  }

  async function getDriveBearerToken(force = false) {
    const ns = state.ns || window.default_MakerSuite;
    if (ns && (!state.genAccessTokenFn || !state.genAccessTokenReqFn)) scanNs(ns);
    if (!state.liveFy || !state.genAccessTokenFn || !state.genAccessTokenReqFn) {
      throw new Error('Google Drive auth unavailable in current RPC state');
    }
    if (!force && state.driveToken && Date.now() < state.driveTokenExpTs) {
      return state.driveToken;
    }
    const res = await state.genAccessTokenFn(state.liveFy, state.genAccessTokenReqFn());
    const tok = extractTokenString(res);
    if (!tok) throw new Error('Empty Google Drive OAuth token');
    state.driveToken = tok;
    state.driveTokenExpTs = Date.now() + 45 * 60 * 1000;
    return tok;
  }

  async function checkDriveFileAlive(driveId, tok) {
    if (!driveId) return false;
    try {
      const resp = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?fields=id,trashed,mimeType`, {
        headers: { Authorization: `Bearer ${tok}` },
        cache: 'no-store',
      });
      if (!resp.ok) return false;
      const meta = await resp.json();
      return Boolean(meta?.id && !meta?.trashed);
    } catch (_) {
      return false;
    }
  }

  const driveUploadInflight = new Map();
  async function uploadBlobToDrive(opts) {
    const blob = opts?.blob;
    if (!blob) throw new Error('Empty blob for Drive upload');
    const hash = opts.sha256 || await Z.db.computeSha256Hex(blob);
    if (driveUploadInflight.has(hash)) {
      const first = await driveUploadInflight.get(hash);
      return { ...first, reused: true };
    }
    const p = uploadBlobToDriveInner({ ...opts, blob, sha256: hash }).finally(() => {
      driveUploadInflight.delete(hash);
    });
    driveUploadInflight.set(hash, p);
    return p;
  }

  function isDriveForeignToAccount(att) {
    if (!att?.driveId || !att?.driveOwner) return false;
    const curEmail = String(getAccountInfo()?.email || '').trim().toLowerCase();
    if (!curEmail) return false;
    return String(att.driveOwner).trim().toLowerCase() !== curEmail;
  }

  async function uploadBlobToDriveInner({ blob, name, mimeType, sha256 }) {
    if (!blob) throw new Error('Empty blob for Drive upload');
    const hash = sha256 || await Z.db.computeSha256Hex(blob);
    let tok = await getDriveBearerToken(false);
    const curEmail = String(getAccountInfo()?.email || '').trim();

    const existing = Z.db.getDriveEntry(hash);
    const sameOwner = !existing?.owner || !curEmail || existing.owner.toLowerCase() === curEmail.toLowerCase();
    if (existing?.driveId && sameOwner) {
      let alive = await checkDriveFileAlive(existing.driveId, tok);
      if (!alive) {
        tok = await getDriveBearerToken(true);
        alive = await checkDriveFileAlive(existing.driveId, tok);
      }
      if (alive) {
        return { driveId: existing.driveId, driveOwner: curEmail || existing.owner || '', sha256: hash, reused: true };
      }
      await Z.db.setDriveEntry(hash, null);
    }

    const cleanMime = String(mimeType || blob.type || 'application/octet-stream');
    const cleanName = String(name || 'attachment');
    const doUpload = async (bearer) => {
      if (blob.size <= 4 * 1024 * 1024) {
        const crlf = '\r\n';
        const bnd = '===zero_drv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
        const meta = JSON.stringify({ name: cleanName, mimeType: cleanMime });
        const head = `--${bnd}${crlf}Content-Type: application/json; charset=UTF-8${crlf}${crlf}${meta}${crlf}--${bnd}${crlf}Content-Type: ${cleanMime}${crlf}${crlf}`;
        const tail = `${crlf}--${bnd}--`;
        return fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bearer}`,
            'Content-Type': `multipart/related; boundary="${bnd}"`,
          },
          body: new Blob([head, blob, tail]),
        });
      }
      const initResp = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': cleanMime,
          'X-Upload-Content-Length': String(blob.size),
        },
        body: JSON.stringify({ name: cleanName, mimeType: cleanMime }),
      });
      if (!initResp.ok) return initResp;
      const uploadUrl = initResp.headers.get('location');
      if (!uploadUrl) throw new Error('Missing Drive resumable upload Location');
      return fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': cleanMime },
        body: blob,
      });
    };

    let upResp = await doUpload(tok);
    if (upResp.status === 401) {
      tok = await getDriveBearerToken(true);
      upResp = await doUpload(tok);
    }
    if (!upResp.ok) {
      const errTxt = await upResp.text().catch(() => '');
      throw new Error(`Drive upload HTTP ${upResp.status}: ${errTxt.slice(0, 140)}`);
    }
    const json = await upResp.json();
    if (!json?.id) throw new Error('Drive upload returned no file ID');
    await Z.db.setDriveEntry(hash, {
      driveId: json.id,
      owner: curEmail,
      name: cleanName,
      mimeType: cleanMime,
      size: blob.size,
      updatedAt: Date.now(),
    });
    return { driveId: json.id, driveOwner: curEmail, sha256: hash, reused: false };
  }

  async function listDrivePromptFiles(maxItems = 500) {
    let tok = await getDriveBearerToken(false);
    const q = "trashed = false and mimeType = 'application/vnd.google-makersuite.prompt'";
    const out = [];
    let pageToken = '';
    while (out.length < maxItems) {
      const qs = new URLSearchParams({
        pageSize: String(Math.min(100, maxItems - out.length)),
        orderBy: 'modifiedTime desc',
        fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,createdTime)',
        q,
      });
      if (pageToken) qs.set('pageToken', pageToken);
      let resp = await fetch(`https://www.googleapis.com/drive/v3/files?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${tok}` },
        cache: 'no-store',
      });
      if (resp.status === 401) {
        tok = await getDriveBearerToken(true);
        resp = await fetch(`https://www.googleapis.com/drive/v3/files?${qs.toString()}`, {
          headers: { Authorization: `Bearer ${tok}` },
          cache: 'no-store',
        });
      }
      if (!resp.ok) {
        const errTxt = await resp.text().catch(() => '');
        throw new Error(`Drive list HTTP ${resp.status}: ${errTxt.slice(0, 140)}`);
      }
      const data = await resp.json();
      if (Array.isArray(data?.files)) out.push(...data.files);
      if (!data?.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return out;
  }

  async function getDriveFileMeta(driveId) {
    if (!driveId) return null;
    let tok = await getDriveBearerToken(false);
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?fields=id,name,mimeType,size,modifiedTime,trashed`;
    let resp = await fetch(url, { headers: { Authorization: `Bearer ${tok}` }, cache: 'no-store' });
    if (resp.status === 401) {
      tok = await getDriveBearerToken(true);
      resp = await fetch(url, { headers: { Authorization: `Bearer ${tok}` }, cache: 'no-store' });
    }
    if (!resp.ok) return null;
    return resp.json().catch(() => null);
  }

  async function downloadDriveBlob(driveId) {
    if (!driveId) throw new Error('Missing Drive ID');
    let tok = await getDriveBearerToken(false);
    let resp = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?alt=media`, {
      headers: { Authorization: `Bearer ${tok}` },
      cache: 'no-store',
    });
    if (resp.status === 401) {
      tok = await getDriveBearerToken(true);
      resp = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?alt=media`, {
        headers: { Authorization: `Bearer ${tok}` },
        cache: 'no-store',
      });
    }
    if (!resp.ok) throw new Error(`Drive download HTTP ${resp.status}`);
    return await resp.blob();
  }

  async function deleteDriveFile(driveId) {
    if (!driveId) return false;
    try {
      const tok = await getDriveBearerToken(false);
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tok}` },
      });
      return r.ok;
    } catch (_) {
      return false;
    }
  }

  const SKIP_TEMPLATE_PROP_RE = /^(id|fileid|name|title|description|summary|preview|text|tokencount|updated|modified|created)/i;

  function filterStructuralDriveProps(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(obj)) {
      if (!k || SKIP_TEMPLATE_PROP_RE.test(k)) continue;
      if (v === null || v === undefined) continue;
      out[k] = String(v);
      count++;
    }
    return count > 0 ? out : null;
  }

  async function findAiStudioDriveTemplateMeta(tok = null) {
    const curEmail = String(getAccountInfo()?.email || '').trim().toLowerCase();
    const cached = state.aiStudioDriveTemplate;
    if (cached && (!curEmail || cached.email === curEmail)) {
      return {
        folderId: cached.folderId || null,
        appProperties: cached.appProperties ? { ...cached.appProperties } : null,
        properties: cached.properties ? { ...cached.properties } : null,
      };
    }
    let bearer = tok || await getDriveBearerToken(false);
    const fetchWithRetry = async (url) => {
      let resp = await fetch(url, { headers: { Authorization: `Bearer ${bearer}` }, cache: 'no-store' });
      if (resp.status === 401) {
        bearer = await getDriveBearerToken(true);
        resp = await fetch(url, { headers: { Authorization: `Bearer ${bearer}` }, cache: 'no-store' });
      }
      return resp;
    };
    let folderId = state.aiStudioFolderId && (!curEmail || state.aiStudioFolderEmail === curEmail)
      ? state.aiStudioFolderId
      : '';
    let appProperties = null;
    let properties = null;

    const promptQ = encodeURIComponent("trashed = false and mimeType = 'application/vnd.google-makersuite.prompt'");
    try {
      const r1 = await fetchWithRetry(`https://www.googleapis.com/drive/v3/files?q=${promptQ}&orderBy=modifiedTime%20desc&pageSize=10&fields=files(id,name,parents,appProperties,properties)`);
      if (r1.ok) {
        const d1 = await r1.json().catch(() => null);
        const files = Array.isArray(d1?.files) ? d1.files : [];
        for (const f of files) {
          if (!folderId && f?.parents?.[0]) folderId = String(f.parents[0]);
          if (!appProperties && f?.appProperties) {
            appProperties = filterStructuralDriveProps(f.appProperties);
          }
          if (!properties && f?.properties) {
            properties = filterStructuralDriveProps(f.properties);
          }
          if (folderId && appProperties && properties) break;
        }
      }
    } catch (_) {}

    if (!folderId) {
      const folderQ = encodeURIComponent("trashed = false and mimeType = 'application/vnd.google-apps.folder' and name = 'Google AI Studio'");
      try {
        const r2 = await fetchWithRetry(`https://www.googleapis.com/drive/v3/files?q=${folderQ}&pageSize=1&fields=files(id)`);
        if (r2.ok) {
          const d2 = await r2.json().catch(() => null);
          const fId = d2?.files?.[0]?.id || '';
          if (fId) folderId = String(fId);
        }
      } catch (_) {}
    }

    state.aiStudioFolderId = folderId || '';
    state.aiStudioFolderEmail = curEmail;
    state.aiStudioDriveTemplate = {
      folderId: folderId || null,
      appProperties,
      properties,
      email: curEmail,
    };
    return {
      folderId: folderId || null,
      appProperties: appProperties ? { ...appProperties } : null,
      properties: properties ? { ...properties } : null,
    };
  }

  async function findAiStudioDriveFolderId(tok = null) {
    const tmpl = await findAiStudioDriveTemplateMeta(tok);
    return tmpl?.folderId || null;
  }

  async function saveDrivePromptFile({ driveId = null, name = 'Untitled', jsonObj } = {}) {
    if (!jsonObj || typeof jsonObj !== 'object') {
      throw new Error('Invalid prompt payload for Drive save');
    }
    const cleanName = String(name || 'Untitled').trim() || 'Untitled';
    let tok = await getDriveBearerToken(false);
    let isUpdate = false;
    if (driveId) {
      let alive = await checkDriveFileAlive(driveId, tok);
      if (!alive) {
        tok = await getDriveBearerToken(true);
        alive = await checkDriveFileAlive(driveId, tok);
      }
      isUpdate = Boolean(alive);
    }
    const tmpl = await findAiStudioDriveTemplateMeta(tok).catch(() => ({ folderId: null, appProperties: null, properties: null }));
    const jsonBody = JSON.stringify(jsonObj, null, 2);
    const doSave = async (bearer) => {
      const crlf = '\r\n';
      const bnd = '===zero_prompt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const metaObj = {
        name: cleanName,
        mimeType: 'application/vnd.google-makersuite.prompt',
        ...(!isUpdate && tmpl?.folderId ? { parents: [tmpl.folderId] } : {}),
      };
      if (tmpl?.appProperties && Object.keys(tmpl.appProperties).length) {
        const appProps = { ...tmpl.appProperties };
        if (Object.prototype.hasOwnProperty.call(appProps, 'model') && jsonObj?.runSettings?.model) {
          appProps.model = String(jsonObj.runSettings.model);
        }
        metaObj.appProperties = appProps;
      }
      if (tmpl?.properties && Object.keys(tmpl.properties).length) {
        metaObj.properties = { ...tmpl.properties };
      }
      const meta = JSON.stringify(metaObj);
      const head = `--${bnd}${crlf}Content-Type: application/json; charset=UTF-8${crlf}${crlf}${meta}${crlf}--${bnd}${crlf}Content-Type: application/vnd.google-makersuite.prompt${crlf}${crlf}`;
      const tail = `${crlf}--${bnd}--`;
      const url = isUpdate
        ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(driveId)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime`
        : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime';
      return fetch(url, {
        method: isUpdate ? 'PATCH' : 'POST',
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': `multipart/related; boundary="${bnd}"`,
        },
        body: new Blob([head, jsonBody, tail]),
      });
    };
    let resp = await doSave(tok);
    if (resp.status === 401) {
      tok = await getDriveBearerToken(true);
      resp = await doSave(tok);
    }
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => '');
      throw new Error(`Drive save HTTP ${resp.status}: ${errTxt.slice(0, 160)}`);
    }
    const json = await resp.json();
    if (!json?.id) throw new Error('Drive save returned no file ID');
    return {
      id: json.id,
      name: json.name || cleanName,
      mimeType: json.mimeType || 'application/vnd.google-makersuite.prompt',
      modifiedTime: json.modifiedTime || '',
      updated: isUpdate,
      url: 'https://aistudio.google.com/prompts/' + encodeURIComponent(json.id),
    };
  }

  function parseSapisidCookies(cookieStr) {
    const raw = typeof cookieStr === 'string'
      ? cookieStr
      : (typeof document !== 'undefined' ? String(document.cookie || '') : '');
    const map = Object.create(null);
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k && v) map[k] = v;
    }
    return map;
  }

  async function sha1Hex(text) {
    if (!globalThis.crypto?.subtle?.digest) return '';
    const buf = new TextEncoder().encode(String(text));
    const digest = await globalThis.crypto.subtle.digest('SHA-1', buf);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    return hex;
  }

  // Fallback-only exact token counter: used strictly when minified internal countTokensFn
  // symbols are unavailable or fail. Targets only same-origin MakerSuiteService/CountTokens.
  async function computeSapisidHash(cookieStr = null, origin = null, tsSec = Math.floor(Date.now() / 1000)) {
    const cookies = parseSapisidCookies(cookieStr);
    const targetOrigin = origin || (typeof window !== 'undefined' && window.location?.origin) || 'https://aistudio.google.com';
    const primary = cookies.SAPISID || cookies['__Secure-3PAPISID'] || cookies['__Secure-1PAPISID'] || '';
    if (!primary) return null;
    const primaryHex = await sha1Hex(`${tsSec} ${primary} ${targetOrigin}`);
    if (!primaryHex) return null;
    const parts = [`SAPISIDHASH ${tsSec}_${primaryHex}`];
    if (cookies['__Secure-1PAPISID']) {
      const h1 = await sha1Hex(`${tsSec} ${cookies['__Secure-1PAPISID']} ${targetOrigin}`);
      if (h1) parts.push(`SAPISID1PHASH ${tsSec}_${h1}`);
    }
    if (cookies['__Secure-3PAPISID']) {
      const h3 = await sha1Hex(`${tsSec} ${cookies['__Secure-3PAPISID']} ${targetOrigin}`);
      if (h3) parts.push(`SAPISID3PHASH ${tsSec}_${h3}`);
    }
    return parts.join(' ');
  }

  function getApiKeyCandidates() {
    const out = [];
    const pushKey = (k) => {
      const s = typeof k === 'string' ? k.trim() : '';
      if (s && !out.includes(s)) out.push(s);
    };
    try { pushKey(globalThis.WIZ_global_data?.WIu0Nc); } catch (_) {}
    try { pushKey(typeof window !== 'undefined' ? window.WIZ_global_data?.WIu0Nc : ''); } catch (_) {}
    for (const k of state.sniffedApiKeys || []) pushKey(k);
    try {
      const md = state.aa?.getMetadata?.();
      if (md && typeof md === 'object') {
        pushKey(md['X-Goog-Api-Key'] || md['x-goog-api-key']);
      }
    } catch (_) {}
    return out;
  }

  async function countTokensDirectRest(chunkStr, role, modelId) {
    if (state.directCountTokensDisabled) return null;
    if (!directCountTokensProbe.probedOk && directCountTokensProbe.inFlight) {
      const probeRes = await directCountTokensProbe.inFlight;
      if (probeRes?.err) throw probeRes.err;
      if (state.directCountTokensDisabled) return null;
      if (!probeRes?.ok) return null;
    }

    const runOnce = async () => {
      if (state.directCountTokensDisabled) return null;
      const fetchFn = (typeof window !== 'undefined' && typeof window.fetch === 'function')
        ? window.fetch
        : (typeof globalThis.fetch === 'function' ? globalThis.fetch : null);
      if (!fetchFn) return null;
      const authHeader = await computeSapisidHash();
      const allApiKeys = getApiKeyCandidates();
      if (!authHeader || !allApiKeys.length) return null;
      const apiKeys = allApiKeys.filter((k) => !state.directCountTokensBadKeys.has(k));
      if (!apiKeys.length) {
        state.directCountTokensDisabled = true;
        return null;
      }

      const url = normalizeBaseUrl(state.baseUrl) + '/$rpc/google.internal.alkali.applications.makersuite.v1.MakerSuiteService/CountTokens';
      const body = JSON.stringify([modelId, [[[[null, chunkStr]], role === 'model' ? 'model' : 'user']]]);
      let attempted = 0;
      let authFailures = 0;

      for (const apiKey of apiKeys) {
        attempted++;
        let res;
        try {
          res = await fetchFn(url, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json+protobuf',
              'X-Goog-Api-Key': apiKey,
              'Authorization': authHeader,
            },
            body,
          });
        } catch (_) {
          continue;
        }
        if (!res) continue;
        if (res.status === 401 || res.status === 403) {
          authFailures++;
          state.directCountTokensBadKeys.add(apiKey);
          continue;
        }
        if (res.status === 429) {
          const e = new Error('RATE_LIMIT_429');
          e.isRateLimit = true;
          throw e;
        }
        if (!res.ok) continue;
        try {
          const rawText = await res.text();
          const parsed = parseJsonWireRaw(rawText);
          const val = Array.isArray(parsed) ? parsed[0] : parsed?.totalTokens;
          if (val !== null && val !== undefined && val !== '' && typeof val !== 'boolean' && !Array.isArray(val)) {
            const num = Number(val);
            if (Number.isFinite(num) && num > 0) return Math.round(num);
          }
        } catch (_) {}
      }
      if (attempted > 0 && authFailures === attempted) {
        const remaining = getApiKeyCandidates().filter((k) => !state.directCountTokensBadKeys.has(k));
        if (!remaining.length) state.directCountTokensDisabled = true;
      }
      return null;
    };

    if (!directCountTokensProbe.probedOk && !directCountTokensProbe.inFlight) {
      const p = runOnce().then(
        (val) => ({ ok: val !== null, val, err: null }),
        (err) => ({ ok: false, val: null, err })
      );
      directCountTokensProbe.inFlight = p;
      let probeRes;
      try {
        probeRes = await p;
      } finally {
        if (directCountTokensProbe.inFlight === p) directCountTokensProbe.inFlight = null;
      }
      if (probeRes.err) throw probeRes.err;
      if (probeRes.val !== null) directCountTokensProbe.probedOk = true;
      return probeRes.val;
    }
    const res = await runOnce();
    if (res !== null) directCountTokensProbe.probedOk = true;
    return res;
  }

  async function countTokensExact(text, role = 'user', modelId = null) {
    const ns = state.ns || window.default_MakerSuite;
    if (ns && (!state.countTokensFn || !state.qmFn || !state.modelProtoCls || !state.ctClientProp || !state.ctTypeKey)) scanNs(ns);
    if (state.modelProtos.size === 0 && state.lastRawModelsPayload) {
      if (!state.qmFn || !state.modelProtoCls) ensureListModelsFallback();
      hydrateModelProtos();
    }
    const str = String(text ?? '');
    if (!str.trim()) return 0;
    const mid = modelId || Z.db?.store?.prefs?.modelId || 'models/gemini-2.5-flash';
    let mProto = state.modelProtos.get(mid);
    if (!mProto && state.modelProtos.size > 0) mProto = state.modelProtos.values().next().value;

    const countChunk = async (chunkStr) => {
      if (state.liveFy && state.countTokensFn && state.ctClientProp && state.ctTypeKey && mProto) {
        const chunk = {
          id: 'ct_' + Math.random().toString(36).slice(2, 8),
          role: role === 'model' ? 'model' : 'user',
          text: chunkStr,
          thought: false,
          [state.ctTypeKey || 'Bb']: 'text',
        };
        const caller = { [state.ctClientProp || 'Ra']: state.liveFy };
        try {
          const val = await state.countTokensFn(caller, chunk, mProto, {});
          if (val !== null && val !== undefined && val !== '' && typeof val !== 'boolean' && !Array.isArray(val)) {
            const num = Number(val);
            if (Number.isFinite(num) && num > 0) return Math.round(num);
          }
        } catch (err) {
          if (isRateLimitErr(err)) {
            const e = new Error('RATE_LIMIT_429');
            e.isRateLimit = true;
            throw e;
          }
        }
      }

      // Fallback to same-origin Direct REST CountTokens only if internal countTokensFn is unavailable or returns null.
      return await countTokensDirectRest(chunkStr, role, mid);
    };

    const MAX_CT_CHUNK = 2900000;
    if (str.length <= MAX_CT_CHUNK) {
      return await countChunk(str);
    }
    let sum = 0;
    for (let pos = 0; pos < str.length; pos += MAX_CT_CHUNK) {
      const part = str.slice(pos, pos + MAX_CT_CHUNK);
      if (!part.trim()) continue;
      const c = await countChunk(part);
      if (c === null) return null;
      sum += c;
    }
    return sum;
  }

  function shouldUploadAttachmentToDrive(att) {
    const prefs = Z.db?.store?.prefs;
    if (!prefs?.uploadMediaToDrive || !att) return false;
    const k = String(att.kind || '');
    if (k === 'pdf') return prefs.driveUploadPdf !== false;
    if (k === 'video') return prefs.driveUploadVideo === true;
    if (k === 'image') return prefs.driveUploadImage === true;
    if (k === 'audio') return prefs.driveUploadAudio === true;
    return false;
  }

  async function countMediaTokensExact(att, modelId = null) {
    const ns = state.ns || window.default_MakerSuite;
    if (ns && (!state.countTokensFn || !state.qmFn || !state.modelProtoCls || !state.ctClientProp || !state.ctTypeKey || !state.ctDriveKeySet)) scanNs(ns);
    if (state.modelProtos.size === 0 && state.lastRawModelsPayload) {
      if (!state.qmFn || !state.modelProtoCls) ensureListModelsFallback();
      hydrateModelProtos();
    }
    if (!state.liveFy || !state.countTokensFn || !state.ctClientProp || !state.ctTypeKey) return null;
    const k = String(att?.kind || '');
    if (!att || (k !== 'image' && k !== 'pdf' && k !== 'video' && k !== 'audio')) return null;
    const mid = modelId || Z.db?.store?.prefs?.modelId;
    let mProto = state.modelProtos.get(mid);
    if (!mProto && state.modelProtos.size > 0) mProto = state.modelProtos.values().next().value;
    if (!mProto) return null;

    const typeKey = state.ctTypeKey || 'Bb';
    const chunk = {
      id: 'ct_m_' + Math.random().toString(36).slice(2, 8),
      role: 'user',
    };
    if (att.driveId && !isDriveForeignToAccount(att)) {
      chunk[typeKey] = k === 'image' ? 'image' : (k === 'video' ? 'video' : (k === 'audio' ? 'audio' : 'file'));
      chunk[state.ctDriveKey || 'xb'] = { id: att.driveId };
    } else {
      if (Number(att.size) > 25 * 1024 * 1024) {
        att._countErr = isDriveForeignToAccount(att)
          ? 'File >25 MB is linked to another account Drive; click Re-upload to current Drive'
          : 'File >25 MB inline limit; upload to Drive or enable in Drive Settings';
        return null;
      }
      const b64 = att.base64 || (att.mediaId ? await Z.db.getMediaBase64(att.mediaId) : '');
      if (!b64) return null;
      chunk[typeKey] = k === 'image' ? 'image' : (k === 'audio' ? 'audio' : 'file');
      const inlineKey = k === 'image'
        ? (state.ctImgInlineKey || 'Xe')
        : (k === 'audio' ? (state.ctAudInlineKey || 'Jk') : (state.ctFileInlineKey || 'Ed'));
      const defMime = k === 'image' ? 'image/png' : (k === 'video' ? 'video/mp4' : (k === 'audio' ? 'audio/mpeg' : 'application/pdf'));
      chunk[inlineKey] = { [state.ctBytesKey || 'rc']: b64, mimeType: att.mimeType || defMime };
    }
    try {
      const caller = { [state.ctClientProp || 'Ra']: state.liveFy };
      const prefMr = Number(Z.db?.store?.prefs?.mediaResolution);
      const resolvedMr = (prefMr === 1 || prefMr === 2 || prefMr === 3)
        ? prefMr
        : (getDefaultMediaResolutionForModel(mid) || 3);
      const val = await state.countTokensFn(caller, chunk, mProto, { mediaResolution: () => resolvedMr });
      delete att._countErr;
      if (val === null || val === undefined || val === '' || typeof val === 'boolean' || Array.isArray(val)) return null;
      const num = Number(val);
      if (!Number.isFinite(num) || num <= 0) return null;
      return Math.round(num);
    } catch (err) {
      if (isRateLimitErr(err)) {
        const e = new Error('RATE_LIMIT_429');
        e.isRateLimit = true;
        throw e;
      }
      const msg = String(err?.details || err?.message || err || '');
      if (msg) att._countErr = msg;
      return null;
    }
  }

  Object.assign(rpc, {
    countTokensExact,
    countMediaTokensExact,
    shouldUploadAttachmentToDrive,
    isDriveForeignToAccount,
    getDriveBearerToken,
    uploadBlobToDrive,
    downloadDriveBlob,
    deleteDriveFile,
    listDrivePromptFiles,
    getDriveFileMeta,
    findAiStudioDriveTemplateMeta,
    findAiStudioDriveFolderId,
    saveDrivePromptFile,
    computeSapisidHash,
    getApiKeyCandidates,
    countTokensDirectRest,
  });
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 03b_rpc_drive_tokens.js <<<<<<<<<<<<<<<<<<<<
