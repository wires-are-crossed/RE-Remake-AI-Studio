// >>>>>>>>>>>>>>>>>>>> MODULE: 07f_cli_settings_tab.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 07F: CLI SETTINGS TAB & DIAGNOSTICS === */
(() => {
  'use strict';
  try { if (window.top !== window.self) return; } catch (_) { return; }

  const Z = window.__aisZero;
  const C = Z?.uiCtrl;
  if (!Z || !C || !Z.registerModule('07f_cli_settings_tab', { name: 'CLI Settings Tab & Diagnostics' })) return;

  const { h, makeSvg, ICONS } = Z.dom;
  const {
    WIDTH_PRESETS,
    renderThinkingLevelSelect,
    syncToolsUi,
    renderPromptsList,
  } = C;

  function buildSettingsTab(uiCtx) {
    const {
      store,
      isFeatEnabled,
      makeKbBtn,
      switchTab,
      cycleTab,
      syncCliFooter,
    } = uiCtx;

    const wrapSelect = (sel) => h('div', { className: 'zs-select-wrap' },
      sel,
      h('span', { className: 'zs-select-arrow' }, makeSvg(ICONS.chevron, 14))
    );

    const modelSelect = h('select', {
      className: 'zs-select',
      onChange: (e) => {
        store.prefs.modelId = e.target.value;
        Z.db.markPrefsDirty(true);
        renderThinkingLevelSelect();
        syncToolsUi();
        syncCliFooter();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    });
    const thinkLevelSelect = h('select', {
      className: 'zs-select',
      onChange: (e) => {
        Z.rpc?.setThinkingLevelForModel?.(store.prefs.modelId, e.target.value);
        syncCliFooter();
      },
    });
    const tempValEl = h('span', { className: 'zs-rs-val-pill' });
    const tempResetBtn = h('button', { type: 'button', className: 'zs-rs-reset-btn', textContent: 'Reset', onClick: () => { store.prefs.temperature = null; Z.db.markPrefsDirty(true); syncRunSettingsParams(); syncCliFooter(); } });
    const tempRange = h('input', { type: 'range', min: '0', max: '2', step: '0.05', onInput: (e) => { store.prefs.temperature = Math.max(0, Math.min(2, Math.round(Number(e.target.value) * 100) / 100)); Z.db.markPrefsDirty(false); syncRunSettingsParams(); syncCliFooter(); }, onChange: () => Z.db.markPrefsDirty(true) });
    const tempNumIn = h('input', {
      type: 'number', min: '0', max: '2', step: '0.05', className: 'zs-rs-num-in', placeholder: 'Auto',
      onChange: (e) => {
        const raw = String(e.target.value || '').trim();
        if (!raw) store.prefs.temperature = null;
        else { const v = Number(raw); if (Number.isFinite(v)) store.prefs.temperature = Math.max(0, Math.min(2, Math.round(v * 1000) / 1000)); }
        Z.db.markPrefsDirty(true); syncRunSettingsParams(); syncCliFooter();
      },
    });
    const topPValEl = h('span', { className: 'zs-rs-val-pill' });
    const topPResetBtn = h('button', { type: 'button', className: 'zs-rs-reset-btn', textContent: 'Reset', onClick: () => { store.prefs.topP = null; Z.db.markPrefsDirty(true); syncRunSettingsParams(); } });
    const topPRange = h('input', { type: 'range', min: '0', max: '1', step: '0.01', onInput: (e) => { store.prefs.topP = Math.max(0, Math.min(1, Math.round(Number(e.target.value) * 100) / 100)); Z.db.markPrefsDirty(false); syncRunSettingsParams(); }, onChange: () => Z.db.markPrefsDirty(true) });
    const topPNumIn = h('input', {
      type: 'number', min: '0', max: '1', step: '0.01', className: 'zs-rs-num-in', placeholder: 'Auto',
      onChange: (e) => {
        const raw = String(e.target.value || '').trim();
        if (!raw) store.prefs.topP = null;
        else { const v = Number(raw); if (Number.isFinite(v)) store.prefs.topP = Math.max(0, Math.min(1, Math.round(v * 1000) / 1000)); }
        Z.db.markPrefsDirty(true); syncRunSettingsParams();
      },
    });
    const maxTokValEl = h('span', { className: 'zs-rs-val-pill' });
    const maxTokResetBtn = h('button', { type: 'button', className: 'zs-rs-reset-btn', textContent: 'Reset', onClick: () => { store.prefs.maxOutputTokens = null; Z.db.markPrefsDirty(true); syncRunSettingsParams(); } });
    const maxTokNumIn = h('input', {
      type: 'number', min: '1', max: '65536', step: '1', className: 'zs-rs-num-in', style: 'width:100%; text-align:left;', placeholder: 'Model default (65536)',
      onChange: (e) => {
        const raw = String(e.target.value || '').trim();
        if (!raw) store.prefs.maxOutputTokens = null;
        else {
          const v = Number(raw);
          const cap = Z.rpc?.getModelMeta?.(store.prefs.modelId)?.maxOutTokens || 65536;
          if (Number.isFinite(v)) store.prefs.maxOutputTokens = Math.max(1, Math.min(cap, Math.round(v)));
        }
        Z.db.markPrefsDirty(true); syncRunSettingsParams();
      },
    });
    const maxTokCapNoteEl = h('div', { className: 'ais-re-cap-note', textContent: 'Up to 65,536 output tokens.' });
    const mediaResSelect = h('select', {
      className: 'zs-select',
      onChange: (e) => {
        const val = Number(e.target.value);
        store.prefs.mediaResolution = (val === 1 || val === 2 || val === 3) ? val : 0;
        Z.db.markPrefsDirty(true);
        syncRunSettingsParams();
        Z.tokens?.scheduleDraftTokenRefresh?.();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    },
      h('option', { value: '0', textContent: 'Default (Model auto)' }),
      h('option', { value: '1', textContent: 'Low (1)' }),
      h('option', { value: '2', textContent: 'Medium (2)' }),
      h('option', { value: '3', textContent: 'High (3)' })
    );

    // Stop Sequences tag editor (wired to prefs.stopSequences -> RPC cfg[1])
    const stopChipsEl = h('div', { className: 'cli-stop-chips' });
    const stopInput = h('input', {
      type: 'text',
      className: 'zs-input',
      placeholder: 'Add stop sequence (max 5)...',
      onKeydown: (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addStopSeq();
        }
      },
    });
    const renderStopChips = () => {
      const list = Z.rpc?.normalizeStopSequences
        ? Z.rpc.normalizeStopSequences(store.prefs.stopSequences)
        : (Array.isArray(store.prefs.stopSequences) ? store.prefs.stopSequences : []);
      if (!list.length) {
        stopChipsEl.replaceChildren(h('span', { className: 'ais-re-cap-note', textContent: 'No stop sequences configured.' }));
        return;
      }
      stopChipsEl.replaceChildren(...list.map((seq, idx) =>
        h('span', { className: 'cli-stop-chip' },
          h('span', { textContent: seq }),
          h('button', {
            type: 'button',
            'aria-label': `Remove stop sequence ${seq}`,
            textContent: '\u00d7',
            onClick: () => {
              const next = list.filter((_, i) => i !== idx);
              store.prefs.stopSequences = next;
              Z.db.markPrefsDirty(true);
              renderStopChips();
            },
          })
        )
      ));
    };
    const addStopSeq = () => {
      const raw = stopInput.value.trim();
      if (!raw) return;
      const cur = Array.isArray(store.prefs.stopSequences) ? [...store.prefs.stopSequences] : [];
      cur.push(raw);
      store.prefs.stopSequences = Z.rpc?.normalizeStopSequences ? Z.rpc.normalizeStopSequences(cur) : cur.slice(0, 5);
      stopInput.value = '';
      Z.db.markPrefsDirty(true);
      renderStopChips();
    };

    const SAFETY_ITEMS = [
      [7, 'Harassment'],
      [8, 'Hate Speech'],
      [9, 'Sexually Explicit'],
      [10, 'Dangerous Content'],
    ];
    const safetySelects = new Map();
    const safetyRows = SAFETY_ITEMS.map(([cat, label]) => {
      const sel = h('select', {
        className: 'zs-select zs-rs-safety-sel',
        onChange: (e) => {
          if (!store.prefs.safetySettings || typeof store.prefs.safetySettings !== 'object') {
            store.prefs.safetySettings = { 7: 5, 8: 5, 9: 5, 10: 5 };
          }
          store.prefs.safetySettings[cat] = Math.max(1, Math.min(5, Math.round(Number(e.target.value) || 5)));
          Z.db.markPrefsDirty(true);
        },
      },
        h('option', { value: '5', textContent: 'Off (5)' }),
        h('option', { value: '4', textContent: 'Block few (4)' }),
        h('option', { value: '3', textContent: 'Block some (3)' }),
        h('option', { value: '2', textContent: 'Block most (2)' }),
        h('option', { value: '1', textContent: 'Strict (1)' })
      );
      safetySelects.set(cat, sel);
      return h('div', { className: 'zs-rs-safety-row' },
        h('span', { className: 'zs-rs-safety-lbl', textContent: label, title: label }),
        wrapSelect(sel)
      );
    });
    let safetyPanelOpen = false;
    const safetyPanelEl = h('div', { className: 'zs-rs-safety-list ais-re-safety-panel is-collapsed' }, ...safetyRows);
    const safetyEditBtn = h('button', {
      type: 'button',
      className: 'cli-btn ais-re-safety-edit-btn',
      textContent: 'Edit',
      onClick: () => {
        safetyPanelOpen = !safetyPanelOpen;
        safetyPanelEl.classList.toggle('is-collapsed', !safetyPanelOpen);
        safetyEditBtn.textContent = safetyPanelOpen ? 'Done' : 'Edit';
      },
    });

    const syncRunSettingsParams = () => {
      const meta = Z.rpc?.getModelMeta?.(store.prefs.modelId);
      const defTemp = (typeof meta?.defaultTemp === 'number' && Number.isFinite(meta.defaultTemp)) ? meta.defaultTemp : 1;
      const curTemp = store.prefs.temperature;
      const hasTemp = curTemp !== null && curTemp !== undefined && curTemp !== '' && Number.isFinite(Number(curTemp));
      tempRange.value = String(hasTemp ? Math.max(0, Math.min(2, Number(curTemp))) : defTemp);
      tempNumIn.value = hasTemp ? String(Math.max(0, Math.min(2, Number(curTemp)))) : '';
      tempValEl.textContent = hasTemp ? String(curTemp) : `Default (${defTemp})`;
      tempResetBtn.style.display = hasTemp ? '' : 'none';

      const defTopP = (typeof meta?.defaultTopP === 'number' && Number.isFinite(meta.defaultTopP)) ? meta.defaultTopP : 0.95;
      const curTopP = store.prefs.topP;
      const hasTopP = curTopP !== null && curTopP !== undefined && curTopP !== '' && Number.isFinite(Number(curTopP));
      topPRange.value = String(hasTopP ? Math.max(0, Math.min(1, Number(curTopP))) : defTopP);
      topPNumIn.value = hasTopP ? String(Math.max(0, Math.min(1, Number(curTopP)))) : '';
      topPValEl.textContent = hasTopP ? String(curTopP) : `Default (${defTopP})`;
      topPResetBtn.style.display = hasTopP ? '' : 'none';

      const capTok = (typeof meta?.maxOutTokens === 'number' && meta.maxOutTokens > 0) ? Math.round(meta.maxOutTokens) : 65536;
      const curMax = store.prefs.maxOutputTokens;
      const hasMax = curMax !== null && curMax !== undefined && curMax !== '' && Number.isFinite(Number(curMax));
      maxTokNumIn.max = String(capTok);
      maxTokNumIn.value = hasMax ? String(Math.max(1, Math.min(capTok, Math.round(Number(curMax))))) : '';
      maxTokNumIn.placeholder = `Default (${capTok})`;
      maxTokValEl.textContent = hasMax ? String(Math.max(1, Math.min(capTok, Math.round(Number(curMax))))) : `Default (${capTok})`;
      maxTokResetBtn.style.display = hasMax ? '' : 'none';
      maxTokCapNoteEl.textContent = `Up to ${capTok.toLocaleString('en-US')} output tokens.`;

      const mr = Number(store.prefs.mediaResolution);
      mediaResSelect.value = (mr === 1 || mr === 2 || mr === 3) ? String(mr) : '0';

      const sMap = store.prefs.safetySettings || {};
      for (const [cat, sel] of safetySelects.entries()) {
        sel.value = String(Math.max(1, Math.min(5, Math.round(Number(sMap[cat] ?? sMap[String(cat)] ?? 5) || 5))));
      }
      renderStopChips();
      syncCliFooter();
    };

    const makeToolToggle = ({ icon, name, sub, title, prefKey, extraBtn }) => {
      const input = h('input', {
        type: 'checkbox',
        checked: Boolean(store.prefs[prefKey]),
        onChange: (e) => {
          store.prefs[prefKey] = Boolean(e.target.checked);
          Z.db.markPrefsDirty(true);
          syncToolsUi();
        },
      });
      const subEl = h('span', { className: 'zs-tool-sub', textContent: sub });
      const switchWrap = h('label', { className: 'zs-switch', onClick: (e) => e.stopPropagation() }, input, h('span', { className: 'zs-switch-track' }));
      const rightEl = h('span', { style: 'display:inline-flex; align-items:center; gap:6px; flex-shrink:0;' });
      if (extraBtn) rightEl.appendChild(extraBtn);
      rightEl.appendChild(switchWrap);
      const row = h('div', {
        className: 'zs-tool-row',
        title,
        onClick: (e) => {
          if (extraBtn && (e.target === extraBtn || extraBtn.contains(e.target))) return;
          if (input.disabled) return;
          input.checked = !input.checked;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        },
      },
        h('span', { className: 'zs-tool-left' },
          h('span', { className: 'zs-tool-ic' }, makeSvg(icon, 16)),
          h('span', { className: 'zs-tool-meta' }, h('span', { className: 'zs-tool-name', textContent: name }), subEl)
        ),
        rightEl
      );
      return { row, input, subEl };
    };
    const searchToolCtrl = makeToolToggle({ icon: ICONS.globe, name: 'Google Search', sub: 'Web grounding & citations', title: 'Grounding with Google Search', prefKey: 'useGoogleSearch' });
    const urlToolCtrl = makeToolToggle({ icon: ICONS.link, name: 'URL Context', sub: 'Fetch links pasted in chat', title: 'Allow model to read URLs mentioned in conversation', prefKey: 'useUrlContext' });
    const codeExecToolCtrl = makeToolToggle({ icon: ICONS.terminal, name: 'Code Execution', sub: 'Run Python in Google sandbox', title: 'Allow model to write and execute Python code', prefKey: 'useCodeExecution' });
    const driveGearBtn = h('button', {
      type: 'button', className: 'zs-tool-gear', title: 'Configure Drive PDF split settings', 'aria-label': 'Configure Drive PDF split settings',
      onClick: (e) => { e.preventDefault(); e.stopPropagation(); C.openDriveSplitSettingsModal?.(); },
    }, makeSvg(ICONS.settings, 14));
    const driveToolCtrl = makeToolToggle({ icon: ICONS.drive, name: 'Upload to Drive', sub: 'Off · local IndexedDB', title: 'Upload media to Google Drive (SHA-256 deduplicated)', prefKey: 'uploadMediaToDrive', extraBtn: driveGearBtn });

    const setFeatOn = (key, val) => {
      if (typeof Z.setFeatureEnabled === 'function') Z.setFeatureEnabled(key, val);
      else {
        store.prefs[key] = Boolean(val);
        Z.db.markPrefsDirty(true);
        Z.emit('features:changed', { key, enabled: isFeatEnabled(key) });
      }
    };
    const makeSwitchRow = (label, checked, onChange, { desc = '', indent = false, disabled = false } = {}) => {
      const input = h('input', {
        type: 'checkbox',
        checked: disabled ? false : Boolean(checked),
        disabled,
        onChange: (e) => onChange(Boolean(e.target.checked)),
      });
      return h('label', { className: 'ais-re-opt-row' + (indent ? ' is-sub' : '') + (disabled ? ' is-disabled' : '') },
        h('span', { className: 'ais-re-opt-row-meta' },
          h('span', { textContent: label }),
          desc ? h('span', { className: 'ais-re-opt-row-desc', textContent: desc }) : null
        ),
        h('label', { className: 'zs-switch', onClick: (e) => e.stopPropagation() }, input, h('span', { className: 'zs-switch-track' }))
      );
    };

    const settingsRunCard = h('div', { className: 'cli-set-card', 'data-section': 'run-parameters' },
      h('div', { className: 'cli-set-card-head' },
        h('span', { className: 'cli-set-card-title', textContent: 'Run Parameters' }),
        h('button', {
          type: 'button',
          className: 'cli-btn',
          textContent: 'Reset defaults',
          onClick: () => {
            store.prefs.temperature = null;
            store.prefs.topP = null;
            store.prefs.maxOutputTokens = null;
            store.prefs.stopSequences = [];
            store.prefs.mediaResolution = 0;
            store.prefs.safetySettings = { 7: 5, 8: 5, 9: 5, 10: 5 };
            Z.db.markPrefsDirty(true);
            syncRunSettingsParams();
            Z.tokens?.scheduleDraftTokenRefresh?.();
            Z.tokens?.scheduleTokenRefresh?.(true);
          },
        })
      ),
      h('div', { className: 'cli-set-two-col' },
        h('div', { className: 'zs-rs-param-row' }, h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Model' })), wrapSelect(modelSelect)),
        h('div', { className: 'zs-rs-param-row' }, h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Thinking level' })), wrapSelect(thinkLevelSelect)),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' }, h('span', { textContent: 'Temperature' }), h('span', { style: 'display:inline-flex; align-items:center; gap:5px;' }, tempResetBtn, tempValEl)),
          h('div', { className: 'zs-rs-range-row' }, tempRange, tempNumIn)
        ),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' }, h('span', { textContent: 'Top-P' }), h('span', { style: 'display:inline-flex; align-items:center; gap:5px;' }, topPResetBtn, topPValEl)),
          h('div', { className: 'zs-rs-range-row' }, topPRange, topPNumIn)
        ),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' }, h('span', { textContent: 'Output length' }), h('span', { style: 'display:inline-flex; align-items:center; gap:5px;' }, maxTokResetBtn, maxTokValEl)),
          maxTokNumIn,
          maxTokCapNoteEl
        ),
        h('div', { 'data-test-id': 'mediaResolution' }, h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Media resolution' })), wrapSelect(mediaResSelect))
      ),
      h('div', { className: 'cli-stop-wrap', 'data-test-id': 'stopSequences' },
        h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Stop sequences (max 5)' })),
        stopChipsEl,
        h('div', { className: 'cli-stop-add-row' },
          stopInput,
          h('button', { type: 'button', className: 'cli-btn', textContent: 'Add', onClick: addStopSeq })
        )
      ),
      h('div', { className: 'zs-rs-param-row' },
        h('div', { className: 'ais-re-safety-row-head' },
          h('span', { style: 'font-size:12px; color:var(--cli-muted);', textContent: 'Safety settings' }),
          safetyEditBtn
        ),
        safetyPanelEl
      )
    );

    const settingsToolsCard = h('div', { className: 'cli-set-card', 'data-section': 'tools' },
      h('div', { className: 'cli-set-card-head' }, h('span', { className: 'cli-set-card-title', textContent: 'Tools' })),
      h('div', { className: 'zs-tool-list' }, codeExecToolCtrl.row, searchToolCtrl.row, urlToolCtrl.row, driveToolCtrl.row)
    );

    const settingsWorkspaceBody = h('div', { style: 'display:flex; flex-direction:column; gap:10px;' });
    const settingsWorkspaceCard = h('div', { className: 'cli-set-card', 'data-section': 'workspace' },
      h('div', { className: 'cli-set-card-head' }, h('span', { className: 'cli-set-card-title', textContent: 'Workspace & Behavior' })),
      settingsWorkspaceBody
    );

    const settingsExtBody = h('div', { className: 'cli-ext-list' });
    const settingsExtCard = h('div', { className: 'cli-set-card', 'data-section': 'reremake-options' },
      h('div', { className: 'cli-set-card-head' }, h('span', { className: 'cli-set-card-title', textContent: 'Extensions (Default OFF)' })),
      settingsExtBody
    );

    let copyDiagResetTimer = 0;
    const copyDiagBtn = h('button', {
      type: 'button',
      className: 'cli-btn',
      'data-action': 'copy-diagnostics',
      textContent: 'Copy Diagnostics',
      onClick: async () => {
        try {
          const snap = Z.getDiagnostics?.() || {};
          const json = JSON.stringify(snap, null, 2);
          if (!navigator.clipboard?.writeText) throw new Error('clipboard-unavailable');
          await navigator.clipboard.writeText(json);
          copyDiagBtn.textContent = 'Copied';
          if (copyDiagResetTimer) clearTimeout(copyDiagResetTimer);
          copyDiagResetTimer = setTimeout(() => {
            copyDiagResetTimer = 0;
            copyDiagBtn.textContent = 'Copy Diagnostics';
          }, 1200);
          Z.io?.showToast?.('Diagnostics JSON copied');
        } catch (_) {
          Z.io?.showToast?.('Clipboard unavailable — run window.__aisZero.getDiagnostics() in Console');
        }
      },
    });
    let legacyDataStatusText = 'Copies prompts and prompt folders read-only from ais_zero_db_v1.';
    const legacyStatusEl = h('div', { className: 'ais-re-cap-note', textContent: legacyDataStatusText });
    const settingsDataCard = h('div', { className: 'cli-set-card', 'data-section': 'data-storage' },
      h('div', { className: 'cli-set-card-head' }, h('span', { className: 'cli-set-card-title', textContent: 'Data & Storage' })),
      h('div', { className: 'ais-re-opts-grid', style: 'grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));' },
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Storage Manager', onClick: () => C.openStorageManagerModal?.() }),
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Export Chats (ZIP)', onClick: () => Z.io?.exportAllChatsZip?.() }),
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Import Chats', onClick: () => (Z.io?.openChatImportModal ? Z.io.openChatImportModal() : Z.io?.pickChatImportFiles?.()) }),
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Export Prompts', onClick: () => Z.io?.exportAllPromptsZip?.() }),
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Import Prompts', onClick: () => (Z.io?.openPromptImportModal ? Z.io.openPromptImportModal() : Z.io?.pickPromptImportFiles?.()) }),
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Optical Chat-to-PDF', onClick: () => C.openOpticalPdfModal?.(null) }),
        copyDiagBtn
      ),
      h('button', {
        type: 'button',
        className: 'cli-btn',
        style: 'align-self:flex-start;',
        textContent: 'Import Legacy Prompts',
        onClick: async () => {
          const res = await Z.db?.importLegacyPrompts?.({ force: true });
          if (res?.importedPrompts > 0 || res?.importedFolders > 0) {
            legacyDataStatusText = `Imported ${res.importedPrompts} prompt(s) and ${res.importedFolders} folder(s) from ais_zero_db_v1.`;
          } else if (res?.reason === 'no-legacy-db') {
            legacyDataStatusText = 'Legacy database ais_zero_db_v1 not found.';
          } else if (res?.reason === 'databases-api-unavailable') {
            legacyDataStatusText = 'indexedDB.databases() unavailable in this browser.';
          } else {
            legacyDataStatusText = 'No new legacy prompts found.';
          }
          legacyStatusEl.textContent = legacyDataStatusText;
          renderPromptsList();
        },
      }),
      legacyStatusEl,
      h('div', { className: 'zs-settings-divider' }),
      h('div', { className: 'cli-shortcuts-grid' },
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Toggle RE-Remake workspace' }), h('span', { className: 'zs-kbd', textContent: 'Alt+Shift+R' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Switch tab directly' }), h('span', { className: 'zs-kbd', textContent: 'Alt+1..4' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Model Picker' }), h('span', { className: 'zs-kbd', textContent: 'Ctrl+M' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Open Settings tab' }), h('span', { className: 'zs-kbd', textContent: 'Alt+Shift+S' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Step turns on Current' }), h('span', { className: 'zs-kbd', textContent: 'Ctrl/Cmd+Up/Down' }))
      )
    );

    const syncSettingsTab = () => {
      const p = store.prefs;
      const curW = Number(p.chatMaxWidthPx) || 1800;
      const widthValLabel = h('span', { className: 'zs-rs-val-pill', textContent: curW >= 1800 ? '100%' : `${curW}px` });
      const widthRange = h('input', {
        type: 'range', min: '520', max: '1800', step: '20', value: String(curW),
        onInput: (e) => {
          p.chatMaxWidthPx = Number(e.target.value);
          widthValLabel.textContent = p.chatMaxWidthPx >= 1800 ? '100%' : `${p.chatMaxWidthPx}px`;
          Z.themes?.applyThemeAndLayout?.();
          Z.db.markPrefsDirty(false);
        },
        onChange: () => Z.db.markPrefsDirty(true),
      });
      const widthChips = h('div', { className: 'zs-width-presets' },
        ...WIDTH_PRESETS.map(([val, label]) => h('button', {
          type: 'button',
          className: 'zs-width-chip' + ((curW === val || (val >= 1800 && curW >= 1800)) ? ' active' : ''),
          textContent: label,
          onClick: () => { p.chatMaxWidthPx = val; Z.themes?.applyThemeAndLayout?.(); Z.db.markPrefsDirty(true); syncSettingsTab(); },
        }))
      );
      if (Z.uiRefs) { Z.uiRefs.studioWidthRange = widthRange; Z.uiRefs.studioWidthLabel = widthValLabel; }
      settingsWorkspaceBody.replaceChildren(
        makeSwitchRow('Auto-open RE-Remake on New Chat', Boolean(p.autoOpenWorkspace), (v) => { p.autoOpenWorkspace = v; Z.db.markPrefsDirty(true); Z.themes?.saveBootPrefsSync?.(p); }, { desc: 'Automatically enter RE-Remake on /prompts/new_chat' }),
        makeSwitchRow('Remember last system prompt', p.persistLastSystemPrompt !== false, (v) => { p.persistLastSystemPrompt = v; Z.db.markPrefsDirty(true); }),
        makeSwitchRow('Monospace prose', Boolean(p.monospaceProse), (v) => { p.monospaceProse = v; Z.themes?.applyThemeAndLayout?.(); Z.db.markPrefsDirty(true); }, { desc: 'Render conversation text in monospace font' }),
        makeSwitchRow('Wrap code lines', p.codeWrapLines !== false, (v) => { p.codeWrapLines = v; Z.themes?.applyThemeAndLayout?.(); Z.db.markPrefsDirty(true); }),
        makeSwitchRow('Collapse all code blocks', Boolean(p.collapseAllCode), (v) => { Z.tokens?.applyCollapseAllCode?.(v); syncSettingsTab(); }, { desc: 'Collapse code blocks by default across the active chat' }),
        makeSwitchRow('Exclude model thoughts from context', Boolean(p.hideThoughtsCtx), (v) => { Z.tokens?.applyHideThoughtsToggle?.(v); syncSettingsTab(); }, { desc: 'Exclude unprotected model thought blocks from AI context' }),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' }, h('span', { textContent: 'Stream width' }), widthValLabel),
          h('div', { className: 'zs-rs-range-row' }, widthRange),
          widthChips
        )
      );

      const bmOn = isFeatEnabled('enableBookmarks');
      const dynamicExts = (Z.getSettingsExtensions?.() || []).map((ext) => {
        const disabled = ext.isDisabled ? Boolean(ext.isDisabled()) : false;
        return makeSwitchRow(
          ext.label,
          isFeatEnabled(ext.key),
          (v) => {
            setFeatOn(ext.key, v);
            ext.onChange?.(v);
            syncSettingsTab();
          },
          { desc: ext.desc || '', indent: Boolean(ext.indent), disabled }
        );
      });
      settingsExtBody.replaceChildren(
        makeSwitchRow('Manual +User / +Model turns', isFeatEnabled('enableManualTurns'), (v) => setFeatOn('enableManualTurns', v)),
        makeSwitchRow('Canvas Minimap Scrollbar', isFeatEnabled('enableMinimap'), (v) => setFeatOn('enableMinimap', v)),
        makeSwitchRow('Bookmarks', bmOn, (v) => { setFeatOn('enableBookmarks', v); syncSettingsTab(); }),
        makeSwitchRow('Bookmark Selection Popup', isFeatEnabled('enableBookmarkSelectionPopup'), (v) => setFeatOn('enableBookmarkSelectionPopup', v), { indent: true, disabled: !bmOn }),
        makeSwitchRow('Quick Snippets', isFeatEnabled('enableSnippets'), (v) => setFeatOn('enableSnippets', v)),
        makeSwitchRow('Command Palette (Ctrl+K)', isFeatEnabled('enableCommandPalette'), (v) => setFeatOn('enableCommandPalette', v)),
        ...dynamicExts
      );
      syncRunSettingsParams();
    };

    const settingsNav = h('div', { className: 'cli-settings-nav' },
      ...[
        ['Run Parameters', settingsRunCard],
        ['Tools', settingsToolsCard],
        ['Workspace', settingsWorkspaceCard],
        ['Extensions', settingsExtCard],
        ['Data & Storage', settingsDataCard],
      ].map(([label, target]) => h('button', {
        type: 'button',
        className: 'cli-btn',
        textContent: label,
        onClick: () => target.scrollIntoView?.({ block: 'start' }),
      }))
    );

    const panelSettings = h('section', {
      className: 'cli-tab-panel cli-view-settings',
      'data-panel': 'settings',
      tabindex: '-1',
    },
      settingsNav,
      h('div', { className: 'cli-settings-scroll' },
        h('div', { className: 'cli-settings-grid' },
          settingsRunCard,
          settingsToolsCard,
          settingsWorkspaceCard,
          settingsExtCard,
          settingsDataCard
        )
      ),
      h('footer', { className: 'cli-keybar' },
        makeKbBtn('tab', 'next tab', () => cycleTab(1)),
        h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
        makeKbBtn('esc', 'back', () => switchTab('current'))
      )
    );

    const runSettingsBadges = h('span', { className: 'zs-rs-badges', style: 'display:none;' });

    return {
      panel: panelSettings,
      sync: syncSettingsTab,
      syncRunSettingsParams,
      scrollToTools: () => settingsToolsCard?.scrollIntoView?.({ block: 'start' }),
      onActivate: () => {
        syncSettingsTab();
        requestAnimationFrame(() => panelSettings.focus?.());
      },
      refs: {
        rightSide: panelSettings,
        modelSelect,
        thinkLevelSelect,
        searchToolCtrl,
        urlToolCtrl,
        codeExecToolCtrl,
        driveToolCtrl,
        runSettingsCard: settingsRunCard,
        runSettingsBadges,
        syncRunSettingsParams,
        syncSettingsTab,
        studioWidthRange: null,
        studioWidthLabel: null,
      },
    };
  }

  if (!C._cliTabs) {
    Object.defineProperty(C, '_cliTabs', {
      value: Object.create(null),
      configurable: true,
      enumerable: false,
      writable: false,
    });
  }
  C._cliTabs.settings = {
    build: buildSettingsTab,
  };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 07f_cli_settings_tab.js <<<<<<<<<<<<<<<<<<<<
