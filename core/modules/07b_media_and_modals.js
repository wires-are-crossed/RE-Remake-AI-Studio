// >>>>>>>>>>>>>>>>>>>> MODULE: 07b_media_and_modals.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 07B: MEDIA ATTACHMENTS, TEXT EDITORS & WORKSPACE MODALS === */
(() => {
  'use strict';

  const Z = window.__aisZero;
  const C = Z?.uiCtrl;
  if (!Z || !C || !Z.registerModule('07b_media_and_modals', { name: 'Media Attachments & Workspace Modals' })) return;

  const { h, makeSvg, ICONS, autoResize, uid, fmtTime } = Z.dom;

  function getFirstLinePreview(text) {
    const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    return lines[0] || '';
  }

  function openNamedTextEditorModal(item, opts = {}) {
    const isSnip = opts.kind === 'snippet';
    const isNewSnip = Boolean(isSnip && opts.isNew);
    if (!item && !isNewSnip) return;

    const store = Z.db.store;
    const host = document.getElementById('__zero_portal') || document.getElementById('__zero_root') || document.body;
    const existing = document.querySelector('.zs-prompt-modal-backdrop');
    if (existing) existing.remove();

    let settled = false;
    const closeModal = () => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      Z.uiState.editingPromptId = null;
      Z.uiState.editingSnippetId = null;
    };

    const draftItem = item || {
      id: uid('sn'),
      title: `Snippet ${(Z.db.getSnippets?.().length || 0) + 1}`,
      text: '',
    };

    const titleIn = h('input', {
      className: 'zs-prompt-modal-title',
      value: draftItem.title || '',
      placeholder: isSnip ? 'Snippet / idea name...' : 'Prompt name...',
    });
    const footMetaEl = h('span', {
      textContent: isSnip
        ? `Quick snippet · ${(draftItem.text || '').length} chars`
        : 'Full-screen prompt editor',
    });
    const syncBodyCount = () => {
      if (!isSnip) return;
      const len = (bodyTa.value || '').length;
      footMetaEl.textContent = len >= 10000
        ? `Quick snippet · ${(len / 1000).toFixed(1)}K chars`
        : `Quick snippet · ${len} chars`;
    };
    const bodyTa = h('textarea', {
      className: 'zs-prompt-modal-ta',
      value: draftItem.text || '',
      placeholder: isSnip ? 'Text, idea, or template to insert at cursor...' : 'System instruction text...',
      onInput: syncBodyCount,
    });

    const saveAndClose = async () => {
      const nextTitle = titleIn.value.trim() || 'Untitled';
      const nextText = bodyTa.value;
      if (isSnip) {
        if (isNewSnip || !Z.db.getSnippets?.().some(s => s.id === draftItem.id)) {
          Z.db.addSnippet({ id: draftItem.id, title: nextTitle, text: nextText });
        } else {
          Z.db.updateSnippet(draftItem.id, { title: nextTitle, text: nextText });
        }
        closeModal();
        return;
      }
      draftItem.title = nextTitle;
      draftItem.text = nextText;
      draftItem.updatedAt = Date.now();
      await Z.db.markPromptDirty(draftItem.id, true);
      closeModal();
      C.renderPromptsList();
    };

    const delBtn = isNewSnip ? null : h('button', {
      type: 'button',
      className: 'zs-pill-btn',
      style: 'color:#f28b82; border-color:rgba(242,139,130,0.4);',
      onClick: async () => {
        const label = isSnip ? 'snippet' : 'prompt';
        const ok = await Z.confirm({
          title: `Delete ${label}?`,
          message: `Are you sure you want to delete "${titleIn.value.trim() || draftItem.title || 'Untitled'}"?`,
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!ok) return;
        if (isSnip) {
          Z.db.deleteSnippet(draftItem.id);
          closeModal();
          return;
        }
        const idx = store.prompts.findIndex(x => x.id === draftItem.id);
        if (idx >= 0) store.prompts.splice(idx, 1);
        await Z.db.deletePromptRecord(draftItem.id);
        for (const ch of store.chats) {
          if (ch.systemPromptId === draftItem.id) {
            ch.systemPromptId = null;
            Z.db.markChatDirty(ch.id);
          }
        }
        if (store.prefs.activeSystemId === draftItem.id || store.prefs.lastSystemPromptId === draftItem.id) {
          if (store.prefs.activeSystemId === draftItem.id) store.prefs.activeSystemId = null;
          if (store.prefs.lastSystemPromptId === draftItem.id) store.prefs.lastSystemPromptId = null;
          Z.db.markPrefsDirty(true);
        }
        closeModal();
        C.renderPromptsList();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    }, makeSvg(ICONS.trash, 15), 'Delete');

    const cancelBtn = h('button', {
      type: 'button',
      className: 'zs-pill-btn',
      textContent: 'Cancel',
      onClick: closeModal,
    });

    const saveBtn = h('button', {
      type: 'button',
      className: 'zs-pill-btn primary',
      textContent: 'Save',
      onClick: saveAndClose,
    });

    const onKey = (e) => {
      if (document.querySelector('.zs-confirm-backdrop')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        saveAndClose();
      }
    };

    const expModalBtn = isNewSnip ? null : h('button', {
      type: 'button',
      className: 'zs-pill-btn',
      title: isSnip ? 'Export snippet (.md)' : 'Export prompt (.md)',
      onClick: () => (isSnip ? Z.io?.exportSnippetMarkdown?.(draftItem.id) : Z.io?.exportPromptMarkdown?.(draftItem.id)),
    }, makeSvg(ICONS.download, 15), 'Export');

    const modal = h('div', {
      className: 'zs-prompt-modal',
      onClick: (e) => e.stopPropagation(),
    },
      h('div', { className: 'zs-prompt-modal-head' }, titleIn, expModalBtn, delBtn, cancelBtn, saveBtn),
      bodyTa,
      h('div', { className: 'zs-prompt-modal-foot' },
        footMetaEl,
        h('span', { textContent: 'Ctrl+Enter — save · Esc — cancel' })
      )
    );

    const backdrop = h('div', {
      className: 'zs-prompt-modal-backdrop',
      onClick: closeModal,
    }, modal);

    if (isSnip) Z.uiState.editingSnippetId = draftItem.id;
    else Z.uiState.editingPromptId = draftItem.id;
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
    requestAnimationFrame(() => (isNewSnip ? titleIn : bodyTa).focus());
  }

  function openPromptEditorModal(p) {
    openNamedTextEditorModal(p, { kind: 'prompt' });
  }

  function openSnippetEditorModal(sn, isNew = false) {
    openNamedTextEditorModal(sn, { kind: 'snippet', isNew });
  }

  const TEXT_EXT_RE = /\.(?:txt|md|markdown|json|jsonc|jsonl|js|mjs|cjs|jsx|ts|tsx|py|pyw|java|kt|kts|scala|groovy|gradle|c|h|cc|cpp|cxx|hpp|hh|cs|go|rs|rb|php|swift|lua|r|sql|sh|bash|zsh|ps1|bat|cmd|html|htm|css|scss|sass|less|svg|xml|yaml|yml|toml|ini|cfg|conf|env|properties|log|csv|tsv|gitignore|dockerfile|makefile|user\.js)$/i;
  const TEXT_MIME_SET = new Set([
    'application/json', 'application/ld+json', 'application/javascript', 'application/x-javascript',
    'application/typescript', 'application/xml', 'application/yaml', 'application/x-yaml',
    'application/x-sh', 'application/sql', 'application/toml', 'application/csv',
    'application/vnd.google-apps.script',
  ]);

  const AUDIO_EXT_MIME_MAP = {
    mp3: 'audio/mpeg',
    flac: 'audio/flac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/ogg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    weba: 'audio/webm',
    webm: 'audio/webm',
    aiff: 'audio/aiff',
    aif: 'audio/aiff',
    wma: 'audio/x-ms-wma',
  };

  function resolveAudioMimeType(name, rawMime) {
    const clean = String(rawMime || '').toLowerCase().split(';')[0].trim();
    if (clean === 'audio/mp3' || clean === 'audio/x-mp3') return 'audio/mpeg';
    if (clean === 'audio/x-flac') return 'audio/flac';
    if (clean === 'audio/x-wav' || clean === 'audio/wave') return 'audio/wav';
    if (clean && clean !== 'application/octet-stream') return clean;
    const m = String(name || '').trim().match(/\.([a-z0-9]{2,5})$/i);
    if (m && AUDIO_EXT_MIME_MAP[m[1].toLowerCase()]) return AUDIO_EXT_MIME_MAP[m[1].toLowerCase()];
    return 'audio/mpeg';
  }

  function isTextFileObj(file) {
    if (!file) return false;
    const mime = String(file.type || '').toLowerCase().split(';')[0].trim();
    if (mime.startsWith('image/') || mime.startsWith('video/') || mime.startsWith('audio/') || mime === 'application/pdf') return false;
    if (mime.startsWith('text/') || TEXT_MIME_SET.has(mime)) return true;
    return TEXT_EXT_RE.test(String(file.name || ''));
  }

  function formatStorageBytes(bytes) {
    const n = Math.max(0, Number(bytes) || 0);
    if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
  }

  async function resolveAttachmentBlob(att) {
    if (!att) return null;
    if (att.blob) return att.blob;
    if (att.kind === 'text') {
      return new Blob([String(att.text ?? '')], { type: att.mimeType || 'text/plain;charset=utf-8' });
    }
    if (att.mediaId) {
      const rec = await Z.db?.getMediaRecord?.(att.mediaId);
      if (rec?.blob) return rec.blob;
    }
    if (att.driveId && Z.rpc?.downloadDriveBlob) {
      Z.io?.showToast?.(`Downloading "${att.name || 'file'}" (${formatStorageBytes(att.size)}) from Google Drive...`, 4500);
      try {
        const blob = await Z.rpc.downloadDriveBlob(att.driveId);
        if (blob) return blob;
      } catch (_) {}
    }
    return null;
  }

  async function downloadAttachmentObj(att) {
    if (!att) return;
    if (att.mediaId && Number(att.size) > 5 * 1024 * 1024) {
      Z.io?.showToast?.(`Preparing download (${formatStorageBytes(att.size)})...`, 1800);
    }
    const blob = await resolveAttachmentBlob(att);
    if (!blob) {
      Z.io?.showToast?.('File data is no longer stored locally or on Drive');
      return;
    }
    Z.dom.triggerBlobDownload?.(blob, att.name || 'attachment');
  }

  async function openImageLightbox(att) {
    if (!att) return;

    const host = document.getElementById('__zero_root') || document.body;
    if (!host) return;
    document.querySelector('.zs-lightbox-backdrop')?.remove();

    const isPdf = att.kind === 'pdf';
    const isVideo = att.kind === 'video';
    const isAudio = att.kind === 'audio';
    let src = '';
    if (isPdf) {
      src = att.coverUrl || (await Z.pdf?.ensurePdfCoverUrl?.(att)) || '';
    } else {
      src = att.previewUrl || (att.mediaId ? Z.db?.getCachedMediaUrl?.(att.mediaId) : '');
      if (!src && att.mediaId) src = await Z.db?.ensureMediaUrl?.(att.mediaId);
      if (!src && att.driveId && Z.rpc?.downloadDriveBlob) {
        const noun = isVideo ? 'video' : (isAudio ? 'audio' : 'image');
        Z.io?.showToast?.(`Loading ${noun} from Drive...`);
        try {
          const blob = await Z.rpc.downloadDriveBlob(att.driveId);
          if (blob) {
            const rec = await Z.db.saveMediaBlob({ sha256: att.sha256, blob, mimeType: blob.type || att.mimeType, name: att.name, kind: isVideo ? 'video' : (isAudio ? 'audio' : 'image') });
            if (rec) {
              att.mediaId = rec.id;
              src = await Z.db.ensureMediaUrl(rec.id);
            }
          }
        } catch (_) {}
      }
    }
    if (!src) {
      if (isPdf) downloadAttachmentObj(att);
      else Z.io?.showToast?.(`${isVideo ? 'Video' : (isAudio ? 'Audio' : 'Image')} preview unavailable`);
      return;
    }

    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    const rightBtns = [
      h('button', { type: 'button', className: 'zs-pill-btn', onClick: () => downloadAttachmentObj(att) }, makeSvg(ICONS.download, 14), 'Download'),
      h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Close', onClick: close }),
    ];
    const bar = h('div', { className: 'zs-lightbox-bar', onClick: (e) => e.stopPropagation() },
      h('div', { style: 'display:flex; align-items:center; gap:8px; min-width:0;' },
        h('span', { style: 'overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500;', textContent: `${att.name || (isPdf ? 'PDF' : (isVideo ? 'Video' : (isAudio ? 'Audio' : 'Image')))}${isPdf && att.pageCount ? ` (${att.pageCount} pages · Page 1 preview)` : ''}` }),
        h('span', { className: 'zs-src-badge ' + (att.driveId ? 'is-drive' : 'is-local'), textContent: att.driveId ? 'Drive' : 'Local' })
      ),
      h('div', { style: 'display:inline-flex; gap:6px; flex-shrink:0;' }, ...rightBtns)
    );
    let mediaEl;
    if (isAudio) {
      mediaEl = h('audio', {
        className: 'zs-lightbox-audio',
        src,
        controls: true,
        autoplay: true,
        onClick: (e) => e.stopPropagation(),
      });
    } else if (isVideo) {
      mediaEl = h('video', {
        className: 'zs-lightbox-img',
        src,
        controls: true,
        autoplay: true,
        playsinline: true,
        onClick: (e) => e.stopPropagation(),
      });
    } else {
      mediaEl = h('img', { className: 'zs-lightbox-img', src, alt: att.name || 'Preview', onClick: (e) => e.stopPropagation() });
    }
    const backdrop = h('div', { className: 'zs-lightbox-backdrop', onClick: close }, bar, mediaEl);
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
  }

  function openTextAttachmentModal(att, opts = {}) {
    if (!att || att.kind !== 'text') return;
    const host = document.getElementById('__zero_root') || document.body;
    if (!host) return;
    document.querySelector('.zs-prompt-modal-backdrop')?.remove();

    const nameIn = h('input', {
      className: 'zs-prompt-modal-title-in',
      value: att.name || 'file.txt',
      placeholder: 'File name...',
    });
    const bodyTa = h('textarea', {
      className: 'zs-prompt-modal-ta',
      value: att.text || '',
      placeholder: 'File text content...',
    });

    const closeModal = () => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    const saveAndClose = async () => {
      att.name = nameIn.value.trim() || att.name || 'file.txt';
      att.text = bodyTa.value;
      att.size = new Blob([att.text]).size;
      delete att.tokenExact;
      delete att.tokenCount;
      await opts.onSave?.(att);
      Z.tokens?.scheduleTokenRefresh?.(true);
      closeModal();
    };
    const onKey = (e) => {
      if (document.querySelector('.zs-confirm-backdrop')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        saveAndClose();
      }
    };

    const modal = h('div', { className: 'zs-prompt-modal', onClick: (e) => e.stopPropagation() },
      h('div', { className: 'zs-prompt-modal-head' },
        nameIn,
        h('button', { type: 'button', className: 'zs-pill-btn', onClick: () => downloadAttachmentObj({ ...att, name: nameIn.value.trim() || att.name, text: bodyTa.value }) }, makeSvg(ICONS.download, 14), 'Download'),
        h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Cancel', onClick: closeModal }),
        h('button', { type: 'button', className: 'zs-pill-btn primary', textContent: 'Save', onClick: saveAndClose })
      ),
      bodyTa,
      h('div', { className: 'zs-prompt-modal-foot' },
        h('span', { textContent: `${(att.text || '').length.toLocaleString('en-US')} chars` }),
        h('span', { textContent: 'Ctrl+Enter — save · Esc — cancel' })
      )
    );
    const backdrop = h('div', { className: 'zs-prompt-modal-backdrop', onClick: closeModal }, modal);
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
    requestAnimationFrame(() => bodyTa.focus());
  }

  async function openStorageManagerModal() {
    const host = document.getElementById('__zero_root') || document.body;
    if (!host) return;
    document.querySelector('.zs-dbm-backdrop')?.remove();

    let activeFilter = 'all';
    let sortBy = 'size'; // 'size' | 'date'
    let sortDir = 'desc'; // 'desc' | 'asc'
    let overview = null;

    const fmtDateShort = (ts) => {
      if (!ts) return '';
      const d = new Date(Number(ts) || ts);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    };

    const sortRows = (rows, getTs) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      return [...(rows || [])].sort((a, b) => {
        if (sortBy === 'date') {
          const dt = ((Number(getTs(a)) || 0) - (Number(getTs(b)) || 0)) * dir;
          if (dt !== 0) return dt;
          return ((a.size || 0) - (b.size || 0)) * dir;
        }
        const ds = ((a.size || 0) - (b.size || 0)) * dir;
        if (ds !== 0) return ds;
        return ((Number(getTs(a)) || 0) - (Number(getTs(b)) || 0)) * dir;
      });
    };

    let activeThumbObserver = null;
    const disposeThumbObserver = () => {
      if (activeThumbObserver) {
        try { activeThumbObserver.disconnect(); } catch (_) {}
        activeThumbObserver = null;
      }
    };

    const closeModal = () => {
      disposeThumbObserver();
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    const onKey = (e) => {
      if (document.querySelector('.zs-confirm-backdrop:not(.zs-dbm-backdrop)') || document.querySelector('.zs-prompt-modal-backdrop')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      }
    };

    const fmtPct = (part, total) => {
      if (!total || total <= 0) return '0%';
      const pct = Math.max(0, Math.min(100, (part / total) * 100));
      if (pct === 0) return '0%';
      if (pct < 0.01) return '<0.01%';
      if (pct < 1) return `${pct.toFixed(2)}%`;
      return `${pct.toFixed(1)}%`;
    };

    const modal = h('div', { className: 'zs-dbm-modal', onClick: (e) => e.stopPropagation() });
    const backdrop = h('div', { className: 'zs-confirm-backdrop zs-dbm-backdrop', onClick: closeModal }, modal);

    const renderFromOverview = () => {
      const store = Z.db?.store;
      if (!overview || !store || !backdrop.isConnected) return;

      const orphanRows = overview.rows.filter(r => r.usedBy.length === 0);
      const orphanBytes = orphanRows.reduce((s, r) => s + (r.size || 0), 0);
      const filteredMedia = sortRows(overview.rows.filter((r) => {
        if (activeFilter === 'images') return r.kind === 'image';
        if (activeFilter === 'videos') return r.kind === 'video' || r.kind === 'audio';
        if (activeFilter === 'pdfs') return r.kind === 'pdf';
        if (activeFilter === 'unused') return r.usedBy.length === 0;
        return true;
      }), r => r.createdAt);

      const confirmDeleteIds = async (ids, label) => {
        if (!ids.length) return;
        const ok = await Z.confirm({
          title: `Delete ${ids.length} local file(s)?`,
          message: `Remove ${label} from local IndexedDB? Chat messages stay intact (cleared media shows a placeholder unless backed up on Drive).`,
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!ok) return;
        await Z.db.deleteMediaRecords(ids);
        C.renderChatMessages();
        Z.tokens?.scheduleTokenRefresh?.(true);
        await refreshView(true);
      };

      const makeFilterTab = (id, text) => h('button', {
        type: 'button',
        className: 'zs-studio-tab' + (activeFilter === id ? ' active' : ''),
        textContent: text,
        onClick: () => { activeFilter = id; renderFromOverview(); },
      });

      const diskUsageBytes = overview.browserUsageBytes || overview.zeroTotalBytes;
      const quotaBytes = overview.quotaBytes || 0;
      const usedQuotaPct = quotaBytes > 0 ? fmtPct(diskUsageBytes, quotaBytes) : '—';
      const freeQuotaPct = quotaBytes > 0 ? `${Math.max(0, 100 - (diskUsageBytes / quotaBytes) * 100).toFixed(2)}%` : '—';

      const segDefs = [
        { label: 'Chats', bytes: overview.chatTextBytes, color: '#8ab4f8' },
        { label: 'Images', bytes: overview.imagesBytes, color: '#81c995' },
        { label: 'Videos/Audio', bytes: (overview.videosBytes || 0) + (overview.audiosBytes || 0), color: '#78d9ec' },
        { label: 'PDFs', bytes: overview.pdfsBytes, color: '#f28b82' },
        { label: 'Prompts', bytes: overview.promptsBytes, color: '#fdd663' },
        { label: 'Token cache & prefs', bytes: overview.tokCacheBytes + overview.otherKvBytes, color: '#a8c7fa' },
        { label: 'AI Studio site & IDB overhead', bytes: overview.originOtherBytes, color: '#5f6368' },
      ];
      const breakdownTotal = Math.max(1, segDefs.reduce((s, x) => s + Math.max(0, Number(x.bytes) || 0), 0));
      const totalRef = breakdownTotal;

      disposeThumbObserver();
      const listEl = h('div', { className: 'zs-dbm-list' });
      const pendingThumbs = [];
      if (typeof IntersectionObserver === 'function') {
        activeThumbObserver = new IntersectionObserver((entries) => {
          for (const ent of entries) {
            if (!ent.isIntersecting) continue;
            const loadFn = ent.target.__zsLoadThumb;
            activeThumbObserver?.unobserve(ent.target);
            if (loadFn) {
              ent.target.__zsLoadThumb = null;
              loadFn();
            }
          }
        }, { root: listEl, rootMargin: '220px 0px' });
      }
      const makeLazyThumbBox = ({ initialSrc = '', ensureSrc = null, fallbackIcon, onClick = null }) => {
        const box = h('div', {
          className: 'zs-dbm-thumb',
          ...(onClick ? { style: 'cursor:pointer;', onClick } : {}),
        });
        const setImgSrc = (url) => {
          if (!url || !box.isConnected) return;
          const im = h('img', {
            src: url,
            alt: '',
            width: '46',
            height: '46',
            decoding: 'async',
            loading: 'lazy',
            onError: (e) => { try { e.currentTarget.replaceWith(fallbackIcon()); } catch (_) {} },
          });
          box.replaceChildren(im);
        };
        if (initialSrc) {
          box.appendChild(h('img', {
            src: initialSrc,
            alt: '',
            width: '46',
            height: '46',
            decoding: 'async',
            loading: 'lazy',
            onError: (e) => { try { e.currentTarget.replaceWith(fallbackIcon()); } catch (_) {} },
          }));
        } else {
          box.appendChild(fallbackIcon());
          if (typeof ensureSrc === 'function') {
            let started = false;
            const triggerLoad = () => {
              if (started || !box.isConnected) return;
              started = true;
              ensureSrc().then((url) => {
                if (url) setImgSrc(url);
              }).catch(() => {});
            };
            box.__zsLoadThumb = triggerLoad;
            pendingThumbs.push(box);
          }
        }
        return box;
      };
      const addEmpty = (msg) => {
        listEl.appendChild(h('div', {
          style: 'padding:28px; text-align:center; color:var(--ais-muted, #9aa0a6); font-size:13px;',
          textContent: msg,
        }));
      };

      if (activeFilter === 'chats') {
        const chatRows = sortRows(overview.chatRows || [], c => c.updatedAt);
        if (!chatRows.length) addEmpty('No local chats found.');
        for (const c of chatRows) {
          const chatObj = store.chats.find(x => x.id === c.id);
          const pctStr = fmtPct(c.size, totalRef);
          const metaParts = [`${formatStorageBytes(c.size)} (${pctStr})`, `${c.messageCount} msgs`];
          if (c.attachmentCount > 0) metaParts.push(`${c.attachmentCount} attachment(s)`);
          const dtStr = fmtDateShort(c.updatedAt);
          if (dtStr) metaParts.push(dtStr);
          if (c.active) metaParts.push('Active');
          listEl.appendChild(h('div', { className: 'zs-dbm-row' },
            h('div', { className: 'zs-dbm-thumb' }, makeSvg(ICONS.spark, 18)),
            h('div', { className: 'zs-dbm-meta' },
              h('div', { className: 'zs-dbm-name', textContent: c.title }),
              h('div', { className: 'zs-dbm-sub', textContent: metaParts.join(' · ') })
            ),
            h('div', { className: 'zs-dbm-row-acts' },
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                onClick: async () => { await Z.db.selectChat(c.id); closeModal(); },
                textContent: 'Open',
              }),
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                style: 'color:#f28b82; border-color:rgba(242,139,130,0.35);',
                title: 'Delete chat',
                onClick: async () => {
                  if (chatObj && await C.deleteChatInteractive(chatObj)) await refreshView(true);
                },
              }, makeSvg(ICONS.trash, 14))
            )
          ));
        }
      } else if (activeFilter === 'prompts') {
        const promptRows = sortRows(overview.promptRows || [], p => p.updatedAt);
        if (!promptRows.length) addEmpty('No local system prompts found.');
        for (const pr of promptRows) {
          const pObj = store.prompts.find(x => x.id === pr.id);
          const pctStr = fmtPct(pr.size, totalRef);
          const dtStr = fmtDateShort(pr.updatedAt);
          listEl.appendChild(h('div', { className: 'zs-dbm-row' },
            h('div', { className: 'zs-dbm-thumb' }, makeSvg(ICONS.tune, 18)),
            h('div', { className: 'zs-dbm-meta' },
              h('div', { className: 'zs-dbm-name', textContent: `${pr.title}${pr.active ? ' · Active' : ''} · ${formatStorageBytes(pr.size)} (${pctStr})` }),
              h('div', { className: 'zs-dbm-sub', textContent: `${pr.charCount.toLocaleString('en-US')} chars${dtStr ? ` · ${dtStr}` : ''}${pr.snippet ? ` — ${pr.snippet}` : ''}` })
            ),
            h('div', { className: 'zs-dbm-row-acts' },
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                onClick: () => {
                  Z.db.setChatSystemPrompt?.(pr.active ? null : pr.id);
                  C.renderPromptsList();
                  Z.tokens?.scheduleTokenRefresh?.(true);
                  refreshView(true);
                },
                textContent: pr.active ? 'Unuse' : 'Use',
              }),
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                title: 'Edit prompt',
                onClick: () => { if (pObj) { closeModal(); openPromptEditorModal(pObj); } },
              }, makeSvg(ICONS.edit, 14)),
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                style: 'color:#f28b82; border-color:rgba(242,139,130,0.35);',
                title: 'Delete prompt',
                onClick: async () => {
                  if (pObj && await C.deletePromptInteractive(pObj)) await refreshView(true);
                },
              }, makeSvg(ICONS.trash, 14))
            )
          ));
        }
      } else {
        if (!filteredMedia.length) {
          addEmpty('No cached media files in this category.');
        } else {
          for (const r of filteredMedia) {
            const openMedia = () => openImageLightbox({ kind: r.kind, mediaId: r.id, sha256: r.sha256, name: r.name, mimeType: r.mimeType, size: r.size, coverUrl: r.kind === 'pdf' ? (r.thumbUrl || r.objectUrl || '') : '', pageCount: r.pageCount, driveId: r.inDrive ? (Z.db.getDriveEntry(r.sha256)?.driveId || '') : '' });
            const thumbEl = (r.kind === 'video' || r.kind === 'audio')
              ? h('div', { className: 'zs-dbm-thumb', style: 'cursor:pointer;', onClick: openMedia }, makeSvg(r.kind === 'audio' ? ICONS.audio : ICONS.video, 22))
              : makeLazyThumbBox({
                  initialSrc: r.thumbUrl || (r.kind === 'pdf' ? r.objectUrl : ''),
                  ensureSrc: (r.kind === 'image' && Z.db.ensureMediaThumbUrl) ? () => Z.db.ensureMediaThumbUrl(r.id) : null,
                  fallbackIcon: () => makeSvg(r.kind === 'pdf' ? ICONS.pdf : ICONS.image, 22),
                  onClick: openMedia,
                });
            const usedStr = r.usedBy.length
              ? `Used in ${r.usedBy.length} chat(s): ${r.usedBy.slice(0, 3).map(u => u.title).join(', ')}`
              : 'Unused (not referenced in any chat)';
            const dtStr = fmtDateShort(r.createdAt);
            const subLine = dtStr ? `${usedStr} · ${dtStr}` : usedStr;
            const pctStr = fmtPct(r.size, totalRef);
            const acts = [
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                title: 'Download file',
                onClick: () => downloadAttachmentObj({ kind: r.kind, mediaId: r.id, sha256: r.sha256, name: r.name, mimeType: r.mimeType, size: r.size }),
              }, makeSvg(ICONS.download, 14)),
            ];
            acts.push(h('button', {
              type: 'button',
              className: 'zs-small-btn',
              style: 'color:#f28b82; border-color:rgba(242,139,130,0.35);',
              title: 'Delete local media blob (keeps chat text)',
              onClick: () => confirmDeleteIds([r.id], `"${r.name}" (${formatStorageBytes(r.size)})`),
            }, makeSvg(ICONS.trash, 14)));

            listEl.appendChild(h('div', { className: 'zs-dbm-row' },
              thumbEl,
              h('div', { className: 'zs-dbm-meta' },
                h('div', { style: 'display:flex; align-items:center; gap:6px; min-width:0;' },
                  h('span', { className: 'zs-dbm-name', textContent: `${r.name} · ${formatStorageBytes(r.size)} (${pctStr})${r.pageCount ? ` · ${r.pageCount}p` : ''}` }),
                  h('span', { className: 'zs-src-badge ' + (r.inDrive ? 'is-drive' : 'is-local'), textContent: r.inDrive ? 'Local + Drive' : 'Local' })
                ),
                h('div', { className: 'zs-dbm-sub', style: r.usedBy.length ? '' : 'color:#fdd663;', textContent: subLine })
              ),
              h('div', { className: 'zs-dbm-row-acts' }, ...acts)
            ));
          }
        }
      }

      const makeSortBtn = (field, label) => {
        const isAct = sortBy === field;
        const arrow = isAct ? (sortDir === 'desc' ? ' ↓' : ' ↑') : '';
        return h('button', {
          type: 'button',
          className: 'zs-small-btn zs-dbm-sort-btn' + (isAct ? ' active' : ''),
          title: `Sort by ${label.toLowerCase()} (click to reverse)`,
          textContent: `${label}${arrow}`,
          onClick: () => {
            if (sortBy === field) sortDir = sortDir === 'desc' ? 'asc' : 'desc';
            else {
              sortBy = field;
              sortDir = 'desc';
            }
            renderFromOverview();
          },
        });
      };

      const barSegs = segDefs.filter(s => s.bytes > 0).map(s => h('div', {
        className: 'zs-dbm-seg',
        style: `width:${((s.bytes / totalRef) * 100).toFixed(2)}%; background:${s.color};`,
        title: `${s.label}: ${formatStorageBytes(s.bytes)} (${fmtPct(s.bytes, totalRef)})`,
      }));
      const legItems = segDefs.filter(s => s.bytes > 0).map(s => h('span', { className: 'zs-dbm-leg-item' },
        h('span', { className: 'zs-dbm-leg-dot', style: `background:${s.color};` }),
        h('span', { textContent: `${s.label}: ${formatStorageBytes(s.bytes)} (${fmtPct(s.bytes, totalRef)})` })
      ));

      modal.replaceChildren(
        h('div', { className: 'zs-dbm-head' },
          h('div', { style: 'display:flex; align-items:center; gap:8px;' },
            makeSvg(ICONS.db, 18),
            h('strong', { textContent: 'IndexedDB Storage Manager', style: 'font-size:15px;' })
          ),
          h('button', { type: 'button', className: 'zs-icon-btn', onClick: closeModal }, makeSvg(ICONS.close, 16))
        ),
        h('div', { className: 'zs-dbm-summary' },
          h('div', { className: 'zs-dbm-stat' },
            h('span', { className: 'zs-dbm-stat-val', textContent: `${overview.chatCount} (${formatStorageBytes(overview.chatTextBytes)})` }),
            h('span', { className: 'zs-dbm-stat-lbl', textContent: `Chats (${fmtPct(overview.chatTextBytes, totalRef)})` })
          ),
          h('div', { className: 'zs-dbm-stat' },
            h('span', { className: 'zs-dbm-stat-val', textContent: `${overview.imagesCount} (${formatStorageBytes(overview.imagesBytes)})` }),
            h('span', { className: 'zs-dbm-stat-lbl', textContent: `Local images (${fmtPct(overview.imagesBytes, totalRef)})` })
          ),
          h('div', { className: 'zs-dbm-stat' },
            h('span', { className: 'zs-dbm-stat-val', textContent: `${(overview.videosCount || 0) + (overview.audiosCount || 0)} (${formatStorageBytes((overview.videosBytes || 0) + (overview.audiosBytes || 0))})` }),
            h('span', { className: 'zs-dbm-stat-lbl', textContent: `Videos / Audio (${fmtPct((overview.videosBytes || 0) + (overview.audiosBytes || 0), totalRef)})` })
          ),
          h('div', { className: 'zs-dbm-stat' },
            h('span', { className: 'zs-dbm-stat-val', textContent: `${overview.pdfsCount} (${formatStorageBytes(overview.pdfsBytes)})` }),
            h('span', { className: 'zs-dbm-stat-lbl', textContent: `Local PDFs (${fmtPct(overview.pdfsBytes, totalRef)})` })
          )
        ),
        h('div', { className: 'zs-dbm-quota-wrap' },
          h('div', { className: 'zs-dbm-quota-head' },
            h('span', {
              style: 'font-weight:500;',
              textContent: quotaBytes > 0
                ? `Quota: ${formatStorageBytes(diskUsageBytes)} / ${formatStorageBytes(quotaBytes)} (${usedQuotaPct} used · ${freeQuotaPct} free)`
                : `Origin usage: ${formatStorageBytes(diskUsageBytes)}`,
            }),
            h('span', {
              style: 'color:var(--ais-muted, #9aa0a6); font-size:11px;',
              textContent: overview.originOtherBytes > 0
                ? `Remake Studio: ${formatStorageBytes(overview.zeroTotalBytes)} · AI Studio / IDB overhead: ${formatStorageBytes(overview.originOtherBytes)}`
                : `Remake data: ${formatStorageBytes(overview.zeroTotalBytes)} · Browser disk (compressed): ${formatStorageBytes(diskUsageBytes)}`,
            })
          ),
          h('div', { className: 'zs-dbm-bar' }, ...barSegs),
          h('div', { className: 'zs-dbm-legend' }, ...legItems)
        ),
        h('div', { className: 'zs-dbm-actions' },
          h('div', { className: 'zs-dbm-tabs' },
            makeFilterTab('all', `Media (${overview.rows.length})`),
            makeFilterTab('images', `Images (${overview.imagesCount})`),
            makeFilterTab('videos', `Vid/Aud (${(overview.videosCount || 0) + (overview.audiosCount || 0)})`),
            makeFilterTab('pdfs', `PDFs (${overview.pdfsCount})`),
            makeFilterTab('unused', `Unused (${orphanRows.length})`),
            makeFilterTab('chats', `Chats (${overview.chatCount})`),
            makeFilterTab('prompts', `Prompts (${overview.promptsCount})`)
          ),
          h('div', { style: 'display:flex; gap:6px; flex-wrap:wrap; align-items:center;' },
            h('div', { className: 'zs-dbm-sort-grp' },
              makeSortBtn('size', 'Weight'),
              makeSortBtn('date', 'Date')
            ),
            h('button', {
              type: 'button',
              className: 'zs-small-btn',
              disabled: overview.pdfsCount === 0,
              onClick: () => confirmDeleteIds(overview.rows.filter(r => r.kind === 'pdf').map(r => r.id), `all ${overview.pdfsCount} PDF(s) (${formatStorageBytes(overview.pdfsBytes)})`),
              textContent: 'Clear PDFs',
            }),
            h('button', {
              type: 'button',
              className: 'zs-small-btn',
              disabled: overview.imagesCount === 0,
              onClick: () => confirmDeleteIds(overview.rows.filter(r => r.kind === 'image').map(r => r.id), `all ${overview.imagesCount} image(s) (${formatStorageBytes(overview.imagesBytes)})`),
              textContent: 'Clear images',
            }),
            h('button', {
              type: 'button',
              className: 'zs-small-btn',
              disabled: ((overview.videosCount || 0) + (overview.audiosCount || 0)) === 0,
              onClick: () => confirmDeleteIds(overview.rows.filter(r => r.kind === 'video' || r.kind === 'audio').map(r => r.id), `all ${(overview.videosCount || 0) + (overview.audiosCount || 0)} video/audio file(s) (${formatStorageBytes((overview.videosBytes || 0) + (overview.audiosBytes || 0))})`),
              textContent: 'Clear vid/aud',
            }),
            h('button', {
              type: 'button',
              className: 'zs-small-btn',
              disabled: orphanRows.length === 0,
              onClick: () => confirmDeleteIds(orphanRows.map(r => r.id), `${orphanRows.length} unused file(s) (${formatStorageBytes(orphanBytes)})`),
              textContent: 'Clean unused',
            }),
            h('button', {
              type: 'button',
              className: 'zs-small-btn',
              disabled: overview.tokCacheBytes === 0,
              title: 'Clear cached exact token entries (recalculated on demand)',
              onClick: async () => {
                await Z.db.clearTokenCache?.();
                Z.io?.showToast?.('Token cache cleared');
                await refreshView(true);
              },
              textContent: 'Clear cache',
            })
          )
        ),
        listEl
      );
      if (activeThumbObserver && pendingThumbs.length) {
        for (const boxEl of pendingThumbs) activeThumbObserver.observe(boxEl);
      } else if (pendingThumbs.length) {
        for (const boxEl of pendingThumbs.slice(0, 12)) boxEl.__zsLoadThumb?.();
      }
    };

    const refreshView = async (force = false) => {
      if (force || !overview) {
        overview = await Z.db?.getStorageOverview?.();
      }
      renderFromOverview();
    };

    modal.replaceChildren(
      h('div', { className: 'zs-dbm-head' },
        h('div', { style: 'display:flex; align-items:center; gap:8px;' },
          makeSvg(ICONS.db, 18),
          h('strong', { textContent: 'IndexedDB Storage Manager', style: 'font-size:15px;' })
        ),
        h('button', { type: 'button', className: 'zs-icon-btn', onClick: closeModal }, makeSvg(ICONS.close, 16))
      ),
      h('div', {
        style: 'padding:36px 18px; text-align:center; color:var(--ais-muted, #9aa0a6); font-size:13px;',
        textContent: 'Loading local storage breakdown...',
      })
    );
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
    await refreshView();
  }

  function openDriveSplitSettingsModal() {
    const host = document.getElementById('__zero_root') || document.body;
    const prefs = Z.db?.store?.prefs;
    if (!host || !prefs) return;
    document.querySelector('.zs-dsplit-backdrop')?.remove();

    const maxPagesCap = Z.pdf?.PDF_MAX_PAGES_PER_PART || 900;
    const closeModal = () => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    const clampInt = (v, min, max, fallback) => {
      const n = Math.round(Number(v));
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    };

    const tokChk = h('input', { type: 'checkbox', checked: Boolean(prefs.driveSplitUseTok) });
    const tokInp = h('input', {
      type: 'number',
      className: 'zs-dsplit-inp',
      min: 2000,
      max: 1000000,
      step: 1000,
      value: String(clampInt(prefs.driveSplitMaxTok, 2000, 1000000, 100000)),
    });
    const pagesChk = h('input', { type: 'checkbox', checked: prefs.driveSplitUsePages !== false });
    const pagesInp = h('input', {
      type: 'number',
      className: 'zs-dsplit-inp',
      min: 1,
      max: maxPagesCap,
      step: 10,
      value: String(clampInt(prefs.driveSplitMaxPages, 1, maxPagesCap, maxPagesCap)),
    });
    const mbChk = h('input', { type: 'checkbox', checked: prefs.driveSplitUseMb !== false });
    const mbInp = h('input', {
      type: 'number',
      className: 'zs-dsplit-inp',
      min: 1,
      max: 48,
      step: 1,
      value: String(clampInt(prefs.driveSplitMaxMb, 1, 48, 48)),
    });
    const effBox = h('div', { className: 'zs-dsplit-eff' });

    const refreshPreview = () => {
      tokInp.disabled = !tokChk.checked;
      pagesInp.disabled = !pagesChk.checked;
      mbInp.disabled = !mbChk.checked;
      const mid = prefs.modelId || '';
      const mr = Z.rpc?.getDefaultMediaResolutionForModel?.(mid) || 3;
      const perPage = mr === 3 ? 1120 : 560;
      let effPages = maxPagesCap;
      let effMb = 48;
      if (pagesChk.checked) {
        effPages = Math.min(effPages, clampInt(pagesInp.value, 1, maxPagesCap, maxPagesCap));
      }
      if (tokChk.checked) {
        const t = clampInt(tokInp.value, perPage + 1, 1000000, 100000);
        effPages = Math.min(effPages, Math.max(1, Math.floor((t - 1) / perPage)));
      }
      if (mbChk.checked) {
        effMb = Math.min(effMb, clampInt(mbInp.value, 1, 48, 48));
      }
      const maxTokReal = (effPages * perPage) + 1;
      effBox.textContent = `Effective Drive split: <= ${effPages}p (~${maxTokReal.toLocaleString('en-US')} tok @ ${perPage} tok/p) · <= ${effMb} MB per part`;
    };

      const drivePdfChk = h('input', { type: 'checkbox', checked: prefs.driveUploadPdf !== false });
      const driveVidChk = h('input', { type: 'checkbox', checked: prefs.driveUploadVideo === true });
      const driveImgChk = h('input', { type: 'checkbox', checked: prefs.driveUploadImage === true });
      const driveAudChk = h('input', { type: 'checkbox', checked: prefs.driveUploadAudio === true });

      const saveAndClose = () => {
        prefs.driveUploadPdf = Boolean(drivePdfChk.checked);
        prefs.driveUploadVideo = Boolean(driveVidChk.checked);
        prefs.driveUploadImage = Boolean(driveImgChk.checked);
        prefs.driveUploadAudio = Boolean(driveAudChk.checked);
        prefs.driveSplitUseTok = Boolean(tokChk.checked);
        prefs.driveSplitMaxTok = clampInt(tokInp.value, 2000, 1000000, 100000);
        prefs.driveSplitUsePages = Boolean(pagesChk.checked);
        prefs.driveSplitMaxPages = clampInt(pagesInp.value, 1, maxPagesCap, maxPagesCap);
        prefs.driveSplitUseMb = Boolean(mbChk.checked);
        prefs.driveSplitMaxMb = clampInt(mbInp.value, 1, 48, 48);
        Z.db.markPrefsDirty(true);
        syncToolsUi();
        closeModal();
      };

      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeModal();
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (e.target?.tagName === 'INPUT' && e.target.type !== 'checkbox'))) {
          e.preventDefault();
          e.stopPropagation();
          saveAndClose();
        }
      };

      [tokChk, pagesChk, mbChk].forEach(c => c.addEventListener('change', refreshPreview));
      [tokInp, pagesInp, mbInp].forEach(i => i.addEventListener('input', refreshPreview));
      refreshPreview();

      const makeRow = (chk, title, hint, inp) => h('div', { className: 'zs-dsplit-row' },
        h('label', { className: 'zs-dsplit-chk' },
          chk,
          h('span', { className: 'zs-tool-meta' },
            h('span', { className: 'zs-tool-name', textContent: title }),
            h('span', { className: 'zs-tool-sub', style: 'white-space:normal;', textContent: hint })
          )
        ),
        inp
      );

      const makeTypeChk = (chk, title) => h('label', { className: 'zs-dsplit-type-chk' }, chk, h('span', { textContent: title }));

      const box = h('div', { className: 'zs-confirm-box', style: 'width: min(480px, 100%);', onClick: (e) => e.stopPropagation() },
        h('div', { className: 'zs-confirm-title', textContent: 'Google Drive sync & PDF split settings' }),
        h('div', {
          className: 'zs-confirm-msg',
          textContent: 'Unchecked types stay strictly in Local IndexedDB (up to ~25 MB inline).',
        }),
        h('div', { className: 'zs-dsplit-subhead', textContent: 'Auto-upload to Drive when "Upload to Drive" is ON:' }),
        h('div', { className: 'zs-dsplit-types-grid' },
          makeTypeChk(drivePdfChk, 'PDF documents'),
          makeTypeChk(driveVidChk, 'Uploaded videos'),
          makeTypeChk(driveImgChk, 'Uploaded images'),
          makeTypeChk(driveAudChk, 'Uploaded audio')
        ),
        h('div', { className: 'zs-dsplit-subhead', textContent: 'PDF split limits (smallest checked limit wins):' }),
        h('div', { className: 'zs-dsplit-list' },
          makeRow(tokChk, 'Max tokens per part', 'Converted to max pages via active resolution (1120 High / 560 Medium tok/p)', tokInp),
          makeRow(pagesChk, 'Max pages per part', `Pages per PDF file (1–${maxPagesCap})`, pagesInp),
          makeRow(mbChk, 'Max file size (MB)', 'Size limit per Drive part (1–48 MB)', mbInp)
        ),
        effBox,
        h('div', { className: 'zs-confirm-actions' },
          h('button', {
            type: 'button',
            className: 'zs-pill-btn',
            textContent: 'Reset',
            onClick: () => {
              drivePdfChk.checked = true;
              driveVidChk.checked = false;
              driveImgChk.checked = false;
              driveAudChk.checked = false;
              tokChk.checked = false;
              tokInp.value = '100000';
              pagesChk.checked = true;
              pagesInp.value = String(maxPagesCap);
              mbChk.checked = true;
              mbInp.value = '48';
              refreshPreview();
            },
          }),
          h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Cancel', onClick: closeModal }),
          h('button', { type: 'button', className: 'zs-pill-btn primary', textContent: 'Save', onClick: saveAndClose })
        )
      );
    const backdrop = h('div', { className: 'zs-confirm-backdrop zs-dsplit-backdrop', onClick: closeModal }, box);
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
  }

  async function openOpticalPdfModal(initialChatId = null) {
    const opt = Z.pdf?.optical;
    const host = document.getElementById('__zero_root') || document.body;
    if (!opt || !host) return;
    await Z.db.initDb();
    document.querySelector('.zs-opdf-backdrop')?.remove();

    const opState = {
      view: initialChatId ? 'workspace' : 'picker',
      pickerFilter: '',
      sourceChatId: initialChatId || '',
      rawSource: '',
      parsed: { title: 'Optical PDF', systemPrompt: '', turns: [] },
      fromChat: false,
      hasChatHidden: false,
      activePreset: null,
      hCount: 2,
      kCount: 2,
      canvases: [],
      pageUrls: [],
      previewPage: 0,
      pdfResult: null,
      buildSeq: 0,
      buildTimer: 0,
    };

    const backdrop = h('div', { className: 'zs-opdf-backdrop' });
    const modal = h('div', { className: 'zs-opdf-modal', role: 'dialog', 'aria-label': 'Optical Chat-to-PDF' });
    modal.addEventListener('click', (e) => e.stopPropagation());
    backdrop.appendChild(modal);

    const fileInput = h('input', {
      type: 'file',
      accept: '.md,.txt,.json,.log',
      style: 'display:none;',
    });
    modal.appendChild(fileInput);

    let subBackdrop = null;
    const closeSubModal = () => {
      if (subBackdrop) {
        subBackdrop.remove();
        subBackdrop = null;
      }
    };
    const closeModal = () => {
      clearTimeout(opState.buildTimer);
      closeSubModal();
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (subBackdrop) closeSubModal();
        else closeModal();
      }
    };
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });

    const openSubModal = ({ title, value, readOnly, buttons }) => {
      closeSubModal();
      const ta = h('textarea', { className: 'zs-prompt-modal-ta', readOnly: Boolean(readOnly) });
      ta.value = String(value || '');
      const actBtns = (buttons || []).map(cfg => h('button', {
        type: 'button',
        className: 'zs-opdf-btn is-sm' + (cfg.primary ? ' is-primary' : ''),
        textContent: cfg.label,
        onClick: () => cfg.onClick?.(ta.value),
      }));
      const box = h('div', { className: 'zs-prompt-modal', style: 'width: min(760px, 94vw);', onClick: (e) => e.stopPropagation() },
        h('div', { className: 'zs-prompt-modal-head' },
          h('strong', { style: 'margin-right:auto; font-size:14px;', textContent: title }),
          ...actBtns
        ),
        ta
      );
      subBackdrop = h('div', { className: 'zs-confirm-backdrop', onClick: closeSubModal }, box);
      host.appendChild(subBackdrop);
      return ta;
    };

    const copySilent = async (txt) => {
      try {
        await navigator.clipboard.writeText(String(txt || ''));
        return true;
      } catch (_) {
        try {
          const ta = h('textarea', { style: 'position:fixed;left:-9999px;top:0;opacity:0;' });
          ta.value = String(txt || '');
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand('copy');
          ta.remove();
          return ok;
        } catch (__) {
          return false;
        }
      }
    };

    const loadExternalText = (rawTxt, toastMsg = '') => {
      opState.view = 'workspace';
      opState.sourceChatId = '';
      opState.rawSource = String(rawTxt || '');
      opState.parsed = opt.parseSource(opState.rawSource);
      opState.fromChat = false;
      opState.hasChatHidden = false;
      applyStrategy(opState.parsed.turns.length >= 2 ? 'hk' : 'all_pdf');
      if (toastMsg) Z.io?.showToast?.(toastMsg);
    };

    fileInput.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (f) loadExternalText(await f.text(), `Loaded ${f.name}`);
      e.target.value = '';
    });

    const handlePasteClick = async () => {
      try {
        const txt = await navigator.clipboard.readText();
        if (!txt.trim()) {
          Z.io?.showToast?.('Clipboard is empty');
          return;
        }
        loadExternalText(txt, 'Pasted from clipboard');
      } catch (_) {
        const ta = openSubModal({
          title: 'Paste chat text',
          value: '',
          readOnly: false,
          buttons: [
            { label: 'Cancel', onClick: closeSubModal },
            { label: 'Load', primary: true, onClick: (v) => { loadExternalText(v, 'Loaded'); closeSubModal(); } },
          ],
        });
        requestAnimationFrame(() => ta?.focus());
      }
    };

    const loadChatIntoOptical = async (chatId) => {
      const data = await opt.extractChatForOptical(chatId);
      if (!data) {
        Z.io?.showToast?.('Chat not found');
        return;
      }
      opState.view = 'workspace';
      opState.sourceChatId = data.chatId;
      opState.rawSource = data.rawMd || '';
      opState.parsed = { title: data.title, systemPrompt: data.systemPrompt, turns: data.turns };
      opState.fromChat = true;
      opState.hasChatHidden = data.turns.some(t => t.chatHidden);
      applyStrategy(opState.hasChatHidden ? 'hidden' : 'hk');
    };

    // UI elements refreshed during builds
    let renderCurrentView = () => {};

    const rebuildPdf = async () => {
      const seq = ++opState.buildSeq;
      const pdfTurns = opState.parsed.turns.filter(t => t.mode === 'pdf');
      if (!pdfTurns.length) {
        opState.pdfResult = null;
        opState.canvases = [];
        opState.pageUrls = [];
        opState.previewPage = 0;
        if (opState.view === 'workspace') renderFooterAndPreview();
        return;
      }
      const { canvases } = opt.renderCanvases(pdfTurns);
      if (seq !== opState.buildSeq || !backdrop.isConnected) return;
      opState.canvases = canvases;
      opState.pageUrls = canvases.map(c => c.toDataURL('image/png'));
      opState.previewPage = Math.max(0, Math.min(canvases.length - 1, opState.previewPage));
      if (opState.view === 'workspace') renderFooterAndPreview();

      const pdfRes = await opt.buildGrayFlatePdf(canvases, 'chat_compressed.pdf');
      if (seq !== opState.buildSeq || !backdrop.isConnected || !pdfRes) return;
      opState.pdfResult = pdfRes;
      if (opState.view === 'workspace') renderFooterAndPreview();
    };

    const scheduleRebuild = (delay = 30) => {
      clearTimeout(opState.buildTimer);
      opState.buildTimer = setTimeout(() => {
        rebuildPdf().catch(err => Z.io?.showToast?.(`Optical PDF error: ${err?.message || err}`));
      }, delay);
    };

    const applyStrategy = (strategy) => {
      const turns = opState.parsed.turns;
      const hVal = Math.max(0, Math.min(turns.length, Number(opState.hCount) || 0));
      const kVal = Math.max(0, Math.min(turns.length, Number(opState.kCount) || 0));
      const tailStart = Math.max(0, turns.length - kVal);
      for (let i = 0; i < turns.length; i++) {
        if (strategy === 'all_pdf') turns[i].mode = 'pdf';
        else if (strategy === 'tail_only') turns[i].mode = i >= tailStart ? 'shield' : 'pdf';
        else if (strategy === 'hidden') turns[i].mode = turns[i].chatHidden ? 'pdf' : 'shield';
        else turns[i].mode = (i < hVal || i >= tailStart) ? 'shield' : 'pdf';
      }
      opState.activePreset = strategy;
      opState.previewPage = 0;
      renderCurrentView();
      scheduleRebuild(15);
    };

    let statsEl = null;
    let previewTitleEl = null;
    let previewImgSlot = null;
    let prevPageBtn = null;
    let nextPageBtn = null;
    let dlPdfBtn = null;
    let attachPdfBtn = null;
    let fastChatBtn = null;

    function renderFooterAndPreview() {
      const pdfTurns = opState.parsed.turns.filter(t => t.mode === 'pdf');
      const shieldTurns = opState.parsed.turns.filter(t => t.mode === 'shield');
      const pagesCount = opState.canvases.length || 0;
      const cfg = opt.CFG;
      const estTok = pagesCount ? (pagesCount * cfg.perPageTokens + cfg.overheadTokens) : 0;
      const bytes = opState.pdfResult?.bytes || 0;
      const sizeStr = bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${Math.round(bytes / 1024)} KB`;

      if (statsEl) {
        statsEl.replaceChildren(
          'PDF turns: ', h('b', { textContent: String(pdfTurns.length) }),
          ' · Shield turns: ', h('b', { className: 'hl-good', textContent: String(shieldTurns.length) }),
          ' · Pages: ', h('b', { className: 'hl-accent', textContent: String(pagesCount) }),
          ' · PDF (High): ', h('b', { className: 'hl-good', textContent: `${estTok.toLocaleString('en-US')} tok` }),
          ' · Size: ', h('b', { textContent: bytes ? sizeStr : (pagesCount ? 'Building...' : '0 KB') })
        );
      }
      if (dlPdfBtn) dlPdfBtn.disabled = !opState.pdfResult;
      if (attachPdfBtn) attachPdfBtn.disabled = !opState.pdfResult;
      if (fastChatBtn) fastChatBtn.disabled = !opState.pdfResult;

      if (previewImgSlot) {
        if (opState.pageUrls.length) {
          const idx = Math.max(0, Math.min(opState.pageUrls.length - 1, opState.previewPage));
          opState.previewPage = idx;
          previewImgSlot.replaceChildren(h('img', { src: opState.pageUrls[idx], alt: `Optical PDF Page ${idx + 1}` }));
          if (previewTitleEl) previewTitleEl.textContent = `Page ${idx + 1} / ${opState.pageUrls.length} (1024×1024 Gray)`;
          if (prevPageBtn) prevPageBtn.disabled = idx <= 0;
          if (nextPageBtn) nextPageBtn.disabled = idx >= opState.pageUrls.length - 1;
        } else {
          previewImgSlot.replaceChildren(h('div', { style: 'color:var(--ais-muted, #9aa0a6); font-size:12.5px;', textContent: 'Select turns for PDF mode to render preview' }));
          if (previewTitleEl) previewTitleEl.textContent = 'Preview (0 pages)';
          if (prevPageBtn) prevPageBtn.disabled = true;
          if (nextPageBtn) nextPageBtn.disabled = true;
        }
      }
    }

    const createPdfAttachmentObj = async (pdfRes) => {
      const fname = `chat_${pdfRes.pages}p_${Math.round(pdfRes.bytes / 1024)}kb.pdf`;
      const file = new File([pdfRes.blob], fname, { type: 'application/pdf' });
      const sha256 = await Z.db.computeSha256Hex(file);
      const att = {
        id: uid('att'),
        kind: 'pdf',
        name: fname,
        mimeType: 'application/pdf',
        size: file.size,
        sha256,
        pageCount: pdfRes.pages,
      };
      if (opState.pageUrls[0]) att.coverUrl = opState.pageUrls[0];
      const useDrive = Boolean(Z.db.store.prefs.uploadMediaToDrive);
      const existingDrive = Z.db.getDriveEntry?.(sha256);
      if (useDrive && existingDrive?.driveId) {
        att.driveId = existingDrive.driveId;
      }
      if (!useDrive || !att.driveId) {
        const rec = await Z.db.saveMediaBlob({ sha256, blob: file, mimeType: 'application/pdf', name: fname, kind: 'pdf', pageCount: pdfRes.pages, coverUrl: att.coverUrl || '' });
        if (rec) att.mediaId = rec.id;
      }
      if (useDrive && !att.driveId && Z.rpc?.uploadBlobToDrive) {
        try {
          const res = await Z.rpc.uploadBlobToDrive({ blob: file, name: fname, mimeType: 'application/pdf', sha256 });
          if (res?.driveId) att.driveId = res.driveId;
        } catch (_) {}
      }
      return att;
    };

    const renderPickerView = () => {
      Z.db.warmAllChatBodies?.();
      const activeId = Z.db.store.prefs.activeChatId;
      const listBox = h('div', { className: 'zs-opdf-picker-list' });
      const searchIn = h('input', {
        className: 'zs-input',
        placeholder: 'Search local chats by title or content...',
        value: opState.pickerFilter,
      });

      const fillChats = () => {
        const q = String(opState.pickerFilter || '').trim().toLowerCase();
        const chats = (Z.db.store.chats || []).filter(c => {
          if (!q) return true;
          const t = String(c.title || '').toLowerCase();
          const p = String(c.previewText || '').toLowerCase();
          return t.includes(q) || p.includes(q);
        });
        if (!chats.length) {
          listBox.replaceChildren(h('div', { style: 'padding:28px; text-align:center; color:var(--ais-muted, #9aa0a6);', textContent: 'No matching local chats. You can still Paste or open a .md/.txt file above.' }));
          return;
        }
        listBox.replaceChildren(...chats.map(c => {
          const isAct = c.id === activeId;
          const cnt = c.messageCount ?? Z.db.store.bodies.get(c.id)?.length ?? 0;
          const dateStr = c.updatedAt ? new Date(c.updatedAt).toLocaleDateString() : '';
          return h('button', {
            type: 'button',
            className: 'zs-opdf-chat-card' + (isAct ? ' is-active' : ''),
            onClick: () => loadChatIntoOptical(c.id),
          },
            h('div', { className: 'zs-opdf-chat-meta' },
              h('div', { className: 'zs-opdf-chat-name', textContent: c.title || 'Untitled' }),
              h('div', { className: 'zs-opdf-chat-prev', textContent: c.previewText || '(Empty chat)' })
            ),
            h('div', { className: 'zs-opdf-chat-stats' },
              isAct ? h('span', { className: 'zs-badge', textContent: 'Active' }) : null,
              h('span', { textContent: `${cnt} turns` }),
              dateStr ? h('span', { style: 'opacity:0.7; font-weight:400;', textContent: dateStr }) : null
            )
          );
        }));
      };
      searchIn.addEventListener('input', (e) => {
        opState.pickerFilter = e.target.value;
        fillChats();
      });
      fillChats();

      const topbar = h('div', { className: 'zs-opdf-topbar' },
        h('div', { className: 'zs-opdf-title-wrap' },
          makeSvg(ICONS.pdf, 18),
          h('span', { className: 'zs-opdf-title', textContent: 'Optical PDF Studio — Select a chat to compress' })
        ),
        h('div', { className: 'zs-opdf-acts' },
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', textContent: '📋 Paste Text', onClick: handlePasteClick }),
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', textContent: '📂 Open File', onClick: () => fileInput.click() }),
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', onClick: closeModal }, makeSvg(ICONS.close, 14), 'Close')
        )
      );
      const pane = h('div', { className: 'zs-opdf-pane', style: 'flex:1 1 auto;' }, searchIn, listBox);
      modal.replaceChildren(topbar, pane, fileInput);
      requestAnimationFrame(() => searchIn.focus());
    };

    const renderWorkspaceView = () => {
      const topbar = h('div', { className: 'zs-opdf-topbar' },
        h('div', { className: 'zs-opdf-title-wrap' },
          h('button', {
            type: 'button',
            className: 'zs-opdf-btn is-sm',
            textContent: '← Switch chat',
            onClick: () => {
              clearTimeout(opState.buildTimer);
              opState.view = 'picker';
              renderCurrentView();
            },
          }),
          makeSvg(ICONS.pdf, 17),
          h('span', { className: 'zs-opdf-title', textContent: `Optical PDF · ${opState.parsed.title || 'Chat'}` })
        ),
        h('div', { className: 'zs-opdf-acts' },
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', textContent: '📋 Paste', onClick: handlePasteClick }),
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', textContent: '📂 File', onClick: () => fileInput.click() }),
          h('button', {
            type: 'button',
            className: 'zs-opdf-btn is-sm',
            textContent: '👁 Source',
            onClick: () => openSubModal({
              title: 'Source Chat Text',
              value: opState.rawSource,
              readOnly: false,
              buttons: [
                { label: 'Close', onClick: closeSubModal },
                { label: 'Apply', primary: true, onClick: (v) => { loadExternalText(v, 'Updated source'); closeSubModal(); } },
              ],
            }),
          }),
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', onClick: closeModal }, makeSvg(ICONS.close, 14))
        )
      );

      const hInp = h('input', { type: 'number', min: 0, max: 50, value: String(opState.hCount) });
      const kInp = h('input', { type: 'number', min: 0, max: 50, value: String(opState.kCount) });
      hInp.addEventListener('change', () => { opState.hCount = Number(hInp.value) || 0; applyStrategy('hk'); });
      kInp.addEventListener('change', () => { opState.kCount = Number(kInp.value) || 0; applyStrategy(opState.activePreset === 'tail_only' ? 'tail_only' : 'hk'); });

      const toolbar = h('div', { className: 'zs-opdf-toolbar' },
        h('button', { type: 'button', className: 'zs-opdf-btn is-sm' + (opState.activePreset === 'hk' ? ' is-active' : ''), textContent: '🛡 H+K', title: 'Keep first H and last K turns live under Shield, compress middle to PDF', onClick: () => applyStrategy('hk') }),
        h('button', { type: 'button', className: 'zs-opdf-btn is-sm' + (opState.activePreset === 'all_pdf' ? ' is-active' : ''), textContent: '📄 All PDF', title: 'Compress all turns into PDF', onClick: () => applyStrategy('all_pdf') }),
        h('button', { type: 'button', className: 'zs-opdf-btn is-sm' + (opState.activePreset === 'tail_only' ? ' is-active' : ''), textContent: '🛡 Tail K', title: 'Keep only last K turns live', onClick: () => applyStrategy('tail_only') }),
        h('button', {
          type: 'button',
          className: 'zs-opdf-btn is-sm' + (opState.activePreset === 'hidden' ? ' is-active' : ''),
          textContent: '👁 Hidden',
          disabled: !opState.fromChat || !opState.hasChatHidden,
          title: (!opState.fromChat || !opState.hasChatHidden) ? 'No eye-hidden turns in selected chat' : 'Put eye-hidden turns into PDF, visible turns under Shield',
          onClick: () => applyStrategy('hidden'),
        }),
        h('div', { className: 'zs-opdf-hk' },
          h('label', null, 'H:', hInp),
          h('label', null, 'K:', kInp)
        )
      );

      const turnsList = h('div', { className: 'zs-opdf-list' });
      if (!opState.parsed.turns.length) {
        turnsList.appendChild(h('div', { style: 'padding:28px; text-align:center; color:var(--ais-muted, #9aa0a6);', textContent: 'No turns found. Switch chat, paste text, or open a file.' }));
      } else {
        for (const t of opState.parsed.turns) {
          const cleanOne = String(t.text || '').replace(/\s+/g, ' ').trim();
          const roleLbl = `#${t.id} ${t.role === 'user' ? 'User' : (t.role === 'model' ? 'Model' : 'Doc')}`;
          const roleCls = t.role === 'user' ? 'is-user' : (t.role === 'model' ? 'is-model' : 'is-doc');
          const modeCtrls = h('div', { className: 'zs-opdf-modes' },
            ...[
              ['pdf', 'PDF', 'Compress into Optical PDF', 'm-pdf'],
              ['shield', 'Shield', 'Keep live under Shield in Fast Chat / .md', 'm-shield'],
              ['skip', 'Skip', 'Exclude turn completely', 'm-skip'],
            ].map(([mKey, label, tip, cls]) => h('button', {
              type: 'button',
              className: `zs-opdf-mode-btn ${cls}${t.mode === mKey ? ' active' : ''}`,
              title: tip,
              textContent: label,
              onClick: () => {
                t.mode = mKey;
                opState.activePreset = null;
                renderCurrentView();
                scheduleRebuild(15);
              },
            }))
          );
          turnsList.appendChild(h('div', { className: `zs-opdf-row state-${t.mode}` },
            h('span', { className: `zs-opdf-role ${roleCls}`, textContent: roleLbl }),
            h('div', { className: 'zs-opdf-snip', title: cleanOne.slice(0, 500) },
              cleanOne.slice(0, 84) + (cleanOne.length > 84 ? '…' : ''),
              h('small', { textContent: `(${t.text.length})` })
            ),
            modeCtrls
          ));
        }
      }

      const leftPane = h('div', { className: 'zs-opdf-pane' }, toolbar, turnsList);

      previewTitleEl = h('span', { textContent: 'Preview' });
      prevPageBtn = h('button', {
        type: 'button',
        className: 'zs-opdf-btn is-sm',
        textContent: '◀',
        onClick: () => { opState.previewPage = Math.max(0, opState.previewPage - 1); renderFooterAndPreview(); },
      });
      nextPageBtn = h('button', {
        type: 'button',
        className: 'zs-opdf-btn is-sm',
        textContent: '▶',
        onClick: () => { opState.previewPage = Math.min(Math.max(0, opState.pageUrls.length - 1), opState.previewPage + 1); renderFooterAndPreview(); },
      });
      previewImgSlot = h('div', { className: 'zs-opdf-canvas-wrap' });
      const rightPane = h('div', { className: 'zs-opdf-pane zs-opdf-preview-pane' },
        h('div', { className: 'zs-opdf-preview-head' },
          previewTitleEl,
          h('div', { style: 'display:inline-flex; gap:4px;' }, prevPageBtn, nextPageBtn)
        ),
        previewImgSlot
      );

      statsEl = h('div', { className: 'zs-opdf-stats' });
      dlPdfBtn = h('button', {
        type: 'button',
        className: 'zs-opdf-btn is-primary',
        textContent: '⬇ Download PDF',
        title: 'Download complete Optical PDF (never split)',
        onClick: () => {
          if (!opState.pdfResult) return;
          const fname = `chat_${opState.pdfResult.pages}p_${Math.round(opState.pdfResult.bytes / 1024)}kb.pdf`;
          Z.dom.triggerBlobDownload(opState.pdfResult.blob, fname);
          Z.io?.showToast?.(`PDF saved (${opState.pdfResult.pages} p., ${(opState.pdfResult.bytes / 1024).toFixed(0)} KB)`);
        },
      });
      attachPdfBtn = h('button', {
        type: 'button',
        className: 'zs-opdf-btn',
        textContent: '📎 Attach to chat',
        title: 'Save Optical PDF and append it with context hint as a User turn to the target/active chat',
        onClick: async () => {
          if (!opState.pdfResult) return;
          const pdfTurns = opState.parsed.turns.filter(t => t.mode === 'pdf');
          const targetCid = opState.sourceChatId || Z.db.store.prefs.activeChatId;
          if (!targetCid) return;
          attachPdfBtn.disabled = true;
          attachPdfBtn.textContent = 'Attaching...';
          try {
            const att = await createPdfAttachmentObj(opState.pdfResult);
            const hint = opt.buildAttachPrompt(pdfTurns, opState.pdfResult.pages);
            await copySilent(hint);
            const msgs = await Z.db.loadChatBody(targetCid);
            msgs.push({
              id: uid('msg'),
              role: 'user',
              text: hint,
              timestamp: Date.now(),
              attachments: [att],
            });
            const chatMeta = Z.db.store.chats.find(c => c.id === targetCid);
            if (chatMeta) {
              chatMeta.messageCount = msgs.length;
              chatMeta.updatedAt = Date.now();
              chatMeta.previewText = hint.slice(0, 120);
              chatMeta.previewRole = 'user';
            }
            Z.db.markChatDirty(targetCid, true);
            await Z.db.selectChat(targetCid);
            closeModal();
            Z.tokens?.scheduleTokenRefresh?.(true);
            Z.io?.showToast?.(`Attached Optical PDF (${opState.pdfResult.pages} p.) to chat`, 3600);
          } catch (err) {
            Z.io?.showToast?.(`Attach failed: ${err?.message || err}`);
            attachPdfBtn.disabled = false;
            attachPdfBtn.textContent = '📎 Attach to chat';
          }
        },
      });
      fastChatBtn = h('button', {
        type: 'button',
        className: 'zs-opdf-btn',
        textContent: '⚡ Fast Chat',
        title: 'Create a new compressed chat with the Optical PDF + Shield turns already imported',
        onClick: async () => {
          if (!opState.pdfResult) return;
          const pdfTurns = opState.parsed.turns.filter(t => t.mode === 'pdf');
          const shieldTurns = opState.parsed.turns.filter(t => t.mode === 'shield');
          fastChatBtn.disabled = true;
          fastChatBtn.textContent = 'Creating...';
          try {
            const att = await createPdfAttachmentObj(opState.pdfResult);
            const hint = opt.buildContextHint(pdfTurns, opState.pdfResult.pages);
            const now = Date.now();
            const newCid = uid('chat');
            const newTitle = `${opState.parsed.title || 'Chat'} (Optical PDF)`;
            const newMsgs = [];
            let ts = now;
            if (shieldTurns.length === 0) {
              newMsgs.push({ id: uid('msg'), role: 'user', text: hint, timestamp: ts++, attachments: [att] });
            } else {
              let attachedDone = false;
              for (const t of shieldTurns) {
                const role = t.role === 'model' ? 'model' : 'user';
                if (!attachedDone && role === 'model') {
                  newMsgs.push({ id: uid('msg'), role: 'user', text: hint, timestamp: ts++, attachments: [att] });
                  attachedDone = true;
                }
                const cloneAtts = t.origAttachments?.map(a => ({ ...a, id: uid('att') })) || [];
                let body = String(t.origText ?? t.text ?? '').trimEnd();
                const msg = { id: uid('msg'), role, text: body, timestamp: ts++ };
                if (!attachedDone && role === 'user') {
                  msg.text = body ? `${hint}\n\n${body}` : hint;
                  cloneAtts.unshift(att);
                  attachedDone = true;
                }
                if (cloneAtts.length) msg.attachments = cloneAtts;
                newMsgs.push(msg);
              }
            }
            const store = Z.db.store;
            const srcChat = opState.sourceChatId ? store.chats.find(c => c.id === opState.sourceChatId) : null;
            const lastM = newMsgs[newMsgs.length - 1];
            store.chats.unshift({
              id: newCid,
              title: newTitle,
              sortOrder: now,
              updatedAt: now,
              messageCount: newMsgs.length,
              previewText: String(lastM?.text || '').slice(0, 120),
              previewRole: lastM?.role || 'user',
              systemPromptId: srcChat?.systemPromptId ?? null,
            });
            store.bodies.set(newCid, newMsgs);
            Z.db.markChatDirty(newCid, true);
            await Z.db.selectChat(newCid);
            C.renderChatsList();
            closeModal();
            Z.tokens?.scheduleTokenRefresh?.(true);
            Z.io?.showToast?.(`Created Fast Chat with Optical PDF (${opState.pdfResult.pages} p.)`, 3600);
          } catch (err) {
            Z.io?.showToast?.(`Fast Chat failed: ${err?.message || err}`);
            fastChatBtn.disabled = false;
            fastChatBtn.textContent = '⚡ Fast Chat';
          }
        },
      });

      const getMdOut = () => opt.buildShieldMd(opState.parsed, opState.pdfResult ? opState.pdfResult.pages : opState.canvases.length);
      const footer = h('div', { className: 'zs-opdf-footer' },
        statsEl,
        h('div', { className: 'zs-opdf-actions' },
          dlPdfBtn,
          attachPdfBtn,
          fastChatBtn,
          h('span', { className: 'zs-opdf-spacer' }),
          h('button', {
            type: 'button',
            className: 'zs-opdf-btn is-good',
            textContent: '📋 Copy .md',
            onClick: async () => {
              await copySilent(getMdOut());
              Z.io?.showToast?.('Copied Fast Chat .md');
            },
          }),
          h('button', {
            type: 'button',
            className: 'zs-opdf-btn',
            textContent: '⬇ .md',
            onClick: () => {
              Z.dom.triggerBlobDownload(new Blob([getMdOut()], { type: 'text/markdown;charset=utf-8' }), 'shield_import_fastchat.md');
              Z.io?.showToast?.('Saved shield_import_fastchat.md');
            },
          }),
          h('button', {
            type: 'button',
            className: 'zs-opdf-btn',
            textContent: '👁 .md',
            onClick: () => {
              const out = getMdOut();
              openSubModal({
                title: 'Fast Chat Output (.md)',
                value: out,
                readOnly: true,
                buttons: [
                  { label: '⬇ .md', onClick: () => { Z.dom.triggerBlobDownload(new Blob([out], { type: 'text/markdown;charset=utf-8' }), 'shield_import_fastchat.md'); Z.io?.showToast?.('Saved shield_import_fastchat.md'); } },
                  { label: '📋 Copy', primary: true, onClick: async () => { await copySilent(out); Z.io?.showToast?.('Copied'); } },
                  { label: 'Close', onClick: closeSubModal },
                ],
              });
            },
          })
        )
      );

      modal.replaceChildren(
        topbar,
        h('div', { className: 'zs-opdf-body' }, leftPane, rightPane),
        footer,
        fileInput
      );
      renderFooterAndPreview();
    };

    renderCurrentView = () => {
      if (opState.view === 'picker') renderPickerView();
      else renderWorkspaceView();
    };

    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);

    if (initialChatId) await loadChatIntoOptical(initialChatId);
    else renderCurrentView();
  }

  function renderComposerAttachments() {
    const tray = Z.uiRefs?.attTray;
    if (!tray || !Z.db?.store?.ready) return;
    const cid = Z.db.store.prefs.activeChatId;
    const list = cid ? (Z.db.getDraftAttachments?.(cid) || []) : [];
    if (!list.length) {
      tray.style.display = 'none';
      tray.replaceChildren();
      return;
    }
    tray.style.display = 'flex';
    const prevScrollLeft = tray.scrollLeft;
    const modelId = Z.db.store.prefs.modelId || '';
    const cards = list.map((att, idx) => {
      let cardEl = null;
      let eyeBtn = null;
      let trimBtn = null;
      let txtPreviewEl = null;
      let tokBadgeEl = null;
      const removeAtt = (e) => {
        e.stopPropagation();
        const keepScroll = tray.scrollLeft;
        const cur = [...(Z.db.getDraftAttachments?.(cid) || [])];
        cur.splice(idx, 1);
        Z.db.setDraftAttachments?.(cid, cur, true);
        renderComposerAttachments();
        if (tray.isConnected) tray.scrollLeft = keepScroll;
        Z.tokens?.scheduleDraftTokenRefresh?.();
      };
      const toggleAttHidden = (e) => {
        e.stopPropagation();
        const keepScroll = tray.scrollLeft;
        att.hidden = !att.hidden;
        if (cardEl && eyeBtn) {
          const isPdf = att.kind === 'pdf';
          const isVideo = att.kind === 'video';
          const isAudio = att.kind === 'audio';
          const isText = att.kind !== 'image' && !isPdf && !isVideo && !isAudio;
          const noun = isPdf ? 'PDF' : (isVideo ? 'video' : (isAudio ? 'audio' : (isText ? 'file' : 'image')));
          cardEl.classList.toggle('is-ctx-excluded', Boolean(att.hidden));
          cardEl.classList.toggle('is-txt-trimmed', Boolean(att.trimmed && isText && !att.hidden));
          eyeBtn.classList.toggle('is-excluded', Boolean(att.hidden));
          cardEl.title = isText
            ? `Click to view / edit ${att.name} (${formatStorageBytes(att.size)})${att.hidden ? ' · Excluded from context' : ''}`
            : `${att.name} (${formatStorageBytes(att.size)})${att.pageCount ? ` · ${att.pageCount} pages` : ''}${att.hidden ? ' · Excluded from context' : ''}${att.driveId ? ' · Drive synced' : ' · Local'}${att._uploadErr ? `\nDrive err: ${att._uploadErr}` : ''}`;
          eyeBtn.title = att.hidden
            ? `Include ${noun} in AI context`
            : `Exclude ${noun} from AI context`;
          eyeBtn.replaceChildren(makeSvg(att.hidden ? ICONS.eyeOff : ICONS.eye, 12));
          Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), true);
        } else {
          Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), true);
          renderComposerAttachments();
        }
        if (tray.isConnected) tray.scrollLeft = keepScroll;
        Z.tokens?.scheduleDraftTokenRefresh?.();
      };
      const tokInfo = Z.tokens?.getAttachmentTokenInfo?.(att, modelId) || { tokens: att.tokenCount || 0, exact: Boolean(att.tokenExact) };
      const fmtTok = (n) => (Z.tokens?.formatTokCompact ? Z.tokens.formatTokCompact(n) : n);
      const isPdf = att.kind === 'pdf';
      const isVideo = att.kind === 'video';
      const isAudio = att.kind === 'audio';
      const isImg = att.kind === 'image';
      const isText = !isImg && !isPdf && !isVideo && !isAudio;
      const canTrimText = isText && Boolean(
        Z.tokens?.isTextTrimmable
          ? Z.tokens.isTextTrimmable(att.text)
          : (String(att.text || '').replace(/\r\n?/g, '\n').split('\n').length >= 20)
      );
      const isTrimmedText = Boolean(canTrimText && att.trimmed);
      const preTok = tokInfo.exact ? '' : '~';
      const showTrimRatio = !att.hidden && tokInfo.trimmed && (tokInfo.origTokens ?? tokInfo.tokens) > tokInfo.tokens;
      const tokTxt = tokInfo.tokens > 0 ? `${preTok}${fmtTok(tokInfo.tokens)} tok` : '... tok';
      const tokTitle = showTrimRatio
        ? `Trimmed in AI context: ${preTok}${tokInfo.tokens.toLocaleString('en-US')} of ${tokInfo.origTokens.toLocaleString('en-US')} tokens`
        : '';
      const srcCornerPill = h('span', {
        className: 'zs-src-pill-corner ' + (!isText && att._uploading ? 'is-uploading' : (!isText && att.driveId ? 'is-drive' : 'is-local')),
        textContent: !isText && att._uploading ? 'Uploading' : (!isText && att.driveId ? 'Drive' : 'Local'),
      });
      const durStr = isAudio && att.duration ? (Z.dom.formatDurationSec?.(att.duration) || '') : '';
      const cardTitle = isText
        ? `Click to view / edit ${att.name} (${formatStorageBytes(att.size)})${att.hidden ? ' · Excluded from context' : (isTrimmedText ? ' · Middle trimmed in context' : '')}`
        : `${att.name} (${formatStorageBytes(att.size)})${att.pageCount ? ` · ${att.pageCount} pages` : ''}${durStr ? ` · ${durStr}` : ''}${att.hidden ? ' · Excluded from context' : ''}${att.driveId ? ' · Drive synced' : ' · Local'}${att._uploadErr ? `\nDrive err: ${att._uploadErr}` : ''}`;
      cardEl = h('div', {
        className: `zs-att-img-card${isPdf ? ' is-pdf-card' : (isVideo ? ' is-vid-card' : (isAudio ? ' is-aud-card' : (isText ? ' is-txt-card' : '')))}${att.hidden ? ' is-ctx-excluded' : ''}${isTrimmedText && !att.hidden ? ' is-txt-trimmed' : ''}`,
        title: cardTitle,
        onClick: () => {
          if (isText) {
            openTextAttachmentModal(att, {
              onSave: async () => {
                await Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), true);
                renderComposerAttachments();
              },
            });
          } else {
            openImageLightbox(att);
          }
        },
      });
      if (isVideo) {
        const cached = att.mediaId ? Z.db?.getCachedMediaUrl?.(att.mediaId) : '';
        const vidEl = h('video', {
          className: 'zs-att-vid-preview',
          muted: true,
          playsinline: true,
          preload: 'metadata',
        });
        const pillEl = h('span', {
          className: 'zs-pdf-cover-pill is-vid-pill',
          textContent: att.duration ? `VID · ${Z.dom.formatDurationSec?.(att.duration)}` : 'VID',
        });
        vidEl.addEventListener('loadedmetadata', () => {
          if (!att.duration && Number.isFinite(vidEl.duration) && vidEl.duration > 0) {
            att.duration = Math.round(vidEl.duration * 100) / 100;
            if (pillEl.isConnected) {
              pillEl.textContent = `VID · ${Z.dom.formatDurationSec?.(att.duration)}`;
            }
            Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), false);
          }
          try {
            const targetT = Math.min(0.15, (vidEl.duration || 1) * 0.1);
            if (targetT > 0) vidEl.currentTime = targetT;
          } catch (_) {}
        }, { once: true });
        if (cached) {
          vidEl.src = cached;
        } else if (att.mediaId) {
          Z.db?.ensureMediaUrl?.(att.mediaId)?.then((u) => { if (u && vidEl.isConnected) vidEl.src = u; });
        }
        cardEl.appendChild(vidEl);
        cardEl.appendChild(h('span', { className: 'zs-att-vid-play' }, makeSvg(ICONS.video, 16)));
        cardEl.appendChild(pillEl);
      } else if (isAudio) {
        const cached = att.mediaId ? Z.db?.getCachedMediaUrl?.(att.mediaId) : '';
        const audProbe = h('audio', { preload: 'metadata', style: 'display:none;' });
        const ext = String(att.name || '').match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toUpperCase() || '';
        const pillEl = h('span', {
          className: 'zs-pdf-cover-pill is-aud-pill',
          textContent: durStr ? `AUD · ${durStr}` : (ext ? `AUD · ${ext}` : 'AUD'),
        });
        audProbe.addEventListener('loadedmetadata', () => {
          if (!att.duration && Number.isFinite(audProbe.duration) && audProbe.duration > 0) {
            att.duration = Math.round(audProbe.duration * 100) / 100;
            const dLbl = Z.dom.formatDurationSec?.(att.duration) || '';
            if (pillEl.isConnected && dLbl) pillEl.textContent = `AUD · ${dLbl}`;
            Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), false);
          }
        }, { once: true });
        if (cached) {
          audProbe.src = cached;
        } else if (att.mediaId) {
          Z.db?.ensureMediaUrl?.(att.mediaId)?.then((u) => { if (u && audProbe.isConnected) audProbe.src = u; });
        }
        cardEl.appendChild(audProbe);
        cardEl.appendChild(h('div', { className: 'zs-att-aud-stage' },
          h('span', { className: 'zs-att-aud-icon' }, makeSvg(ICONS.audio, 22))
        ));
        cardEl.appendChild(pillEl);
      } else if (isText) {
        const keepLines = isTrimmedText && Z.tokens?.getOmittedLineBounds ? Z.tokens.getOmittedLineBounds(att.text).headKeep : 0;
        txtPreviewEl = h('div', { className: 'zs-att-txt-preview' },
          Z.dom.buildTextPreviewBody(att.text, 3, 600, true, 120, keepLines)
        );
        cardEl.appendChild(txtPreviewEl);
        cardEl.appendChild(h('span', {
          className: 'zs-pdf-cover-pill is-txt-pill',
          textContent: Z.dom.getTextFilePillLabel(att),
        }));
      } else if (isPdf) {
        const slot = h('div', { style: 'width:100%; height:100%; display:flex; align-items:center; justify-content:center;' });
        const renderPdfThumb = (cov) => {
          if (cov) slot.replaceChildren(h('img', { src: cov, alt: att.name }));
          else slot.replaceChildren(h('div', { className: 'zs-att-pdf-fallback' }, makeSvg(ICONS.pdf, 26)));
        };
        renderPdfThumb(att.coverUrl || '');
        if (!att.coverUrl && Z.pdf?.ensurePdfCoverUrl) {
          Z.pdf.ensurePdfCoverUrl(att).then((cov) => {
            if (cov && slot.isConnected) {
              renderPdfThumb(cov);
              Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), false);
            }
          });
        }
        cardEl.appendChild(slot);
        cardEl.appendChild(h('span', {
          className: 'zs-pdf-cover-pill',
          textContent: att.pageCount ? `PDF · ${att.pageCount}p` : 'PDF',
        }));
      } else {
        const cached = att.mediaId ? (Z.db?.getCachedMediaThumbUrl?.(att.mediaId) || Z.db?.getCachedMediaUrl?.(att.mediaId)) : '';
        const imgEl = h('img', { alt: att.name, decoding: 'async' });
        if (cached) {
          imgEl.src = cached;
        } else if (att.mediaId) {
          (Z.db?.ensureMediaThumbUrl?.(att.mediaId) || Z.db?.ensureMediaUrl?.(att.mediaId))?.then((u) => { if (u && imgEl.isConnected) imgEl.src = u; });
        }
        cardEl.appendChild(imgEl);
      }

      const noun = isPdf ? 'PDF' : (isVideo ? 'video' : (isAudio ? 'audio' : (isText ? 'file' : 'image')));
      eyeBtn = h('button', {
        type: 'button',
        className: 'zs-att-mini-btn' + (att.hidden ? ' is-excluded' : ''),
        title: att.hidden
          ? `Include ${noun} in AI context`
          : `Exclude ${noun} from AI context`,
        onClick: toggleAttHidden,
      }, makeSvg(att.hidden ? ICONS.eyeOff : ICONS.eye, 12));
      const topBtns = [eyeBtn];
      if (canTrimText) {
        trimBtn = h('button', {
          type: 'button',
          className: 'zs-att-mini-btn' + (isTrimmedText ? ' is-trimmed' : ''),
          title: isTrimmedText
            ? 'Restore full file in AI context'
            : 'Trim middle from AI context (keep head & tail lines)',
          onClick: (e) => {
            e.stopPropagation();
            att.trimmed = !att.trimmed;
            const trimmedNow = Boolean(canTrimText && att.trimmed);
            const ti = Z.tokens?.getAttachmentTokenInfo?.(att, modelId) || { tokens: att.tokenCount || 0, exact: Boolean(att.tokenExact) };
            const pre = ti.exact ? '' : '~';
            const showTip = !att.hidden && trimmedNow && (ti.origTokens ?? ti.tokens) > ti.tokens;
            cardEl?.classList.toggle('is-txt-trimmed', trimmedNow && !att.hidden);
            trimBtn.classList.toggle('is-trimmed', trimmedNow);
            trimBtn.title = trimmedNow
              ? 'Restore full file in AI context'
              : 'Trim middle from AI context (keep head & tail lines)';
            if (cardEl) {
              cardEl.title = `Click to view / edit ${att.name} (${formatStorageBytes(att.size)})${att.hidden ? ' · Excluded from context' : (trimmedNow ? ' · Middle trimmed in context' : '')}`;
            }
            if (tokBadgeEl) {
              tokBadgeEl.textContent = ti.tokens > 0 ? `${pre}${fmtTok(ti.tokens)} tok` : '... tok';
              tokBadgeEl.title = showTip
                ? `Trimmed in AI context: ${pre}${ti.tokens.toLocaleString('en-US')} of ${ti.origTokens.toLocaleString('en-US')} tokens`
                : '';
            }
            if (txtPreviewEl) {
              const keepNow = trimmedNow && Z.tokens?.getOmittedLineBounds ? Z.tokens.getOmittedLineBounds(att.text).headKeep : 0;
              Z.dom.applyTextPreviewZones?.(txtPreviewEl, keepNow);
            }
            Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), true);
            Z.tokens?.scheduleDraftTokenRefresh?.();
            Z.tokens?.scheduleTokenRefresh?.(true);
          },
        }, makeSvg(ICONS.trimCut || ICONS.eye, 12));
        topBtns.push(trimBtn);
      }
      if (isText || isPdf || isVideo || isAudio) {
        topBtns.push(h('button', {
          type: 'button',
          className: 'zs-att-mini-btn',
          title: isText ? 'Download file' : (isPdf ? 'Download PDF' : (isAudio ? 'Download audio' : 'Download video')),
          onClick: (e) => { e.stopPropagation(); downloadAttachmentObj(att); },
        }, makeSvg(ICONS.download, 12)));
      }
      topBtns.push(h('button', {
        type: 'button',
        className: 'zs-att-mini-btn danger',
        title: 'Remove attachment',
        onClick: removeAtt,
      }, makeSvg(ICONS.close, 12)));

      cardEl.appendChild(srcCornerPill);
      tokBadgeEl = h('span', { className: 'zs-att-tok-badge', 'data-att-id': att.id, textContent: tokTxt, title: tokTitle });
      cardEl.appendChild(h('div', { className: 'zs-att-img-overlay' },
        h('span', { className: 'zs-att-img-name', textContent: !isText && att._uploading ? 'Uploading...' : att.name }),
        tokBadgeEl
      ));
      cardEl.appendChild(h('div', { className: 'zs-att-img-topbtns' }, ...topBtns));
      return cardEl;
    });
    const clearAllBtn = h('button', {
      type: 'button',
      className: 'zs-att-clear-all',
      title: `Clear all attachments (${list.length})`,
      'aria-label': 'Clear all attachments',
      onClick: async (e) => {
        e.stopPropagation();
        await Z.db.setDraftAttachments?.(cid, [], true);
        renderComposerAttachments();
        Z.tokens?.scheduleDraftTokenRefresh?.();
        Z.tokens?.scheduleTokenRefresh?.(true);
        Z.io?.showToast?.('Cleared all attachments');
      },
    }, makeSvg(ICONS.trash, 15));
    tray.replaceChildren(clearAllBtn, ...cards);
    tray.scrollLeft = prevScrollLeft;
  }

  function maybeHandleLargeComposerPaste(clipText) {
    if (typeof clipText !== 'string' || !clipText) return false;
    if (Z.db?.store?.prefs?.autoFileLargePaste === false) return false;
    if (clipText.length <= 25000) return false;
    const cid = Z.db?.store?.prefs?.activeChatId || Z.db?.getActiveChat?.()?.id;
    const existing = new Set((cid ? (Z.db?.getDraftAttachments?.(cid) || []) : []).map(a => a?.name).filter(Boolean));
    let idx = 1;
    while (existing.has(`pasted_${idx}.txt`)) idx++;
    const fname = `pasted_${idx}.txt`;
    const f = new File([clipText], fname, { type: 'text/plain;charset=utf-8' });
    handleComposerFiles([f]);
    Z.io?.showToast?.(`Pasted ${(clipText.length / 1000).toFixed(1)}K chars as ${fname}`);
    return true;
  }

  let composerFilesQueue = Promise.resolve();

  function handleComposerFiles(fileList) {
    const arr = Array.from(fileList || []);
    if (!arr.length) return Promise.resolve(0);
    const queuedCid = Z.db?.store?.prefs?.activeChatId || '';

    const next = composerFilesQueue.catch(() => {}).then(async () => {
      await Z.db.initDb();
      const cid = queuedCid || Z.db.store.prefs.activeChatId;
      if (!cid) return 0;

      const toUploadDrive = Boolean(Z.db.store.prefs.uploadMediaToDrive);
      const drvCfg = toUploadDrive && Z.pdf?.getDriveSplitConfig ? Z.pdf.getDriveSplitConfig() : null;
      const splitMaxPages = drvCfg ? drvCfg.maxPages : (Z.pdf?.PDF_MAX_PAGES_PER_PART || 900);
      const splitMaxBytes = drvCfg ? drvCfg.maxBytes : (Z.pdf?.PDF_MAX_LOCAL_BYTES || (24 * 1024 * 1024));
      const appendedItems = [];

      const preparedQueue = [];
      for (const file of arr) {
        if (!file) continue;
        const mime = String(file.type || '').toLowerCase().split(';')[0].trim();
        const name = String(file.name || '').trim() || (
          mime.startsWith('image/') ? `image_${Date.now()}.png` : (
            mime.startsWith('video/') ? `video_${Date.now()}.mp4` : (
              mime.startsWith('audio/') ? `audio_${Date.now()}.mp3` : 'file.txt'
            )
          )
        );
        const isImg = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name);
        const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(name);
        const isVideo = !mime.startsWith('audio/') && (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|ogv|3gp|mpeg|mpg|flv|wmv)$/i.test(name));
        const isAudio = !isVideo && (mime.startsWith('audio/') || /\.(mp3|flac|wav|ogg|oga|opus|m4a|aac|weba|aiff|aif|wma)$/i.test(name));

        if (isPdf && Z.pdf?.splitPdfFileIfNeedsSplit) {
          if (Number(file.size) > 8 * 1024 * 1024) {
            Z.io?.showToast?.(`Inspecting / splitting "${name}" (${formatStorageBytes(file.size)})...`, 3500);
          }
          try {
            const parts = await Z.pdf.splitPdfFileIfNeedsSplit(file, {
              maxPages: splitMaxPages,
              maxBytes: splitMaxBytes,
            });
            if (parts.some(p => p.wasSplit)) {
              const origP = parts[0]?.origTotalPages || '';
              Z.io?.showToast?.(`Split "${name}"${origP ? ` (${origP}p)` : ''} into ${parts.length} parts (<= ${splitMaxPages}p, <= ${(splitMaxBytes / 1048576).toFixed(0)}MB)`, 4000);
            }
            for (const p of parts) {
              preparedQueue.push({
                file: p.file,
                mime: 'application/pdf',
                name: p.file.name,
                isImg: false,
                isPdf: true,
                isVideo: false,
                isAudio: false,
                pageCount: p.pageCount || 0,
                coverUrl: p.coverUrl || '',
              });
            }
          } catch (err) {
            Z.io?.showToast?.(`Cannot attach "${name}": ${err?.message || 'unsupported PDF'}`, 5500);
          }
        } else {
          preparedQueue.push({ file, mime, name, isImg, isPdf, isVideo, isAudio, pageCount: 0, coverUrl: '' });
        }
      }

      for (const item of preparedQueue) {
        const { file, mime, name, isImg, isPdf, isVideo, isAudio, pageCount, coverUrl } = item;
        if (isImg || isPdf || isVideo || isAudio) {
          const kind = isImg ? 'image' : (isPdf ? 'pdf' : (isVideo ? 'video' : 'audio'));
          const finalMime = isAudio
            ? resolveAudioMimeType(name, mime)
            : (mime || (isImg ? 'image/png' : (isVideo ? 'video/mp4' : 'application/pdf')));
          const useDrive = Boolean(Z.rpc?.shouldUploadAttachmentToDrive
            ? Z.rpc.shouldUploadAttachmentToDrive({ kind })
            : (toUploadDrive && kind === 'pdf'));
          const sha256 = await Z.db.computeSha256Hex(file);
          const att = {
            id: uid('att'),
            kind,
            name,
            mimeType: finalMime,
            size: Number(file.size) || 0,
            sha256,
          };
          if (isPdf && pageCount > 0) att.pageCount = pageCount;
          if (isPdf && coverUrl) att.coverUrl = coverUrl;
          const existingDrive = useDrive ? Z.db.getDriveEntry?.(sha256) : null;
          if (useDrive && existingDrive?.driveId) {
            att.driveId = existingDrive.driveId;
          }
          if (!useDrive || !att.driveId) {
            const savedRec = await Z.db.saveMediaBlob({ sha256, blob: file, mimeType: finalMime, name, kind, pageCount, coverUrl });
            if (savedRec) att.mediaId = savedRec.id;
          }
          if (!useDrive && Number(file.size) > 25 * 1024 * 1024) {
            Z.io?.showToast?.(`"${name}" (${formatStorageBytes(file.size)}) exceeds Google's ~25 MB inline RPC limit — stored locally only.`, 4800);
          }
          if (useDrive && !att.driveId && Z.rpc?.uploadBlobToDrive) {
            att._uploading = true;
            att._uploadPromise = (async () => {
              try {
                const res = await Z.rpc.uploadBlobToDrive({ blob: file, name, mimeType: finalMime, sha256 });
                if (res?.driveId) att.driveId = res.driveId;
              } catch (err) {
                att._uploadErr = String(err?.message || err);
                if (!att.mediaId) {
                  const rec = await Z.db.saveMediaBlob({ sha256, blob: file, mimeType: finalMime, name, kind, pageCount, coverUrl });
                  if (rec) att.mediaId = rec.id;
                }
              } finally {
                delete att._uploading;
                delete att._uploadPromise;
                const liveDraft = Z.db.getDraftAttachments?.(cid) || [];
                if (liveDraft.includes(att)) {
                  await Z.db.setDraftAttachments?.(cid, liveDraft, true);
                }
                if (Z.db?.store?.prefs?.activeChatId === cid) {
                  renderComposerAttachments();
                  Z.tokens?.scheduleTokenRefresh?.(true);
                }
              }
            })();
          }
          appendedItems.push(att);
        } else if (isTextFileObj(file)) {
          const txt = await file.text();
          appendedItems.push({
            id: uid('att'),
            kind: 'text',
            name,
            mimeType: mime || 'text/plain',
            size: Number(file.size) || new Blob([txt]).size,
            text: txt,
          });
        } else {
          Z.io?.showToast?.(`Skipped unsupported file: ${name}`);
        }
      }

      if (appendedItems.length > 0) {
        const latest = [...(Z.db.getDraftAttachments?.(cid) || []), ...appendedItems];
        await Z.db.setDraftAttachments?.(cid, latest, true);
        if (Z.db?.store?.prefs?.activeChatId === cid) {
          renderComposerAttachments();
          Z.tokens?.scheduleTokenRefresh?.(true);
        }
      }
      return appendedItems.length;
    });

    composerFilesQueue = next.catch(() => 0);
    return next;
  }

  Object.assign(C, {
    getFirstLinePreview,
    openNamedTextEditorModal,
    openPromptEditorModal,
    openSnippetEditorModal,
    formatStorageBytes,
    downloadAttachmentObj,
    openImageLightbox,
    openTextAttachmentModal,
    openStorageManagerModal,
    openDriveSplitSettingsModal,
    openOpticalPdfModal,
    renderComposerAttachments,
    maybeHandleLargeComposerPaste,
    handleComposerFiles,
  });
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 07b_media_and_modals.js <<<<<<<<<<<<<<<<<<<<
