(function () {
  const AUTO_SAVE_KEY = 'options.autoSave';
  const BACKUP_FORMAT = 'video-speed-controller-settings';
  const BACKUP_VERSION = 1;
  const MAX_BACKUP_SIZE = 1024 * 1024;
  const SITE_BY_ORIGIN = new Map([
    ['https://tver.jp', 'tver'],
    ['https://www.youtube.com', 'youtube'],
    ['https://www.netflix.com', 'netflix'],
    ['https://abema.tv', 'abema'],
    ['https://www.bilibili.com', 'bilibili'],
    ['https://bilibili.com', 'bilibili'],
    ['https://player.bilibili.com', 'bilibili'],
  ]);
  const controller = window.VideoSpeedController;
  const sites = Object.keys(controller.defaults);
  const siteSwitch = document.getElementById('site-switch');
  const siteButtons = siteSwitch.querySelectorAll('button');
  const settingsContainer = document.getElementById('settings');
  const template = document.getElementById('settings-template');
  const loadStatus = document.getElementById('load-status');
  const autoSaveInput = document.getElementById('auto-save');
  const exportButton = document.getElementById('export-settings');
  const importButton = document.getElementById('import-settings');
  const importFileInput = document.getElementById('import-file');
  const backupStatus = document.getElementById('backup-status');
  const forms = new Map();
  let activeSite;
  let autoSave = true;
  let backupBusy = false;

  async function getActiveSite() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const url = tab?.pendingUrl || tab?.url;
      if (!url) return null;
      const parsed = new URL(url);
      return SITE_BY_ORIGIN.get(parsed.origin)
        || (parsed.hostname === 'abema.tv' || parsed.hostname.endsWith('.abema.tv') ? 'abema' : null)
        || (parsed.hostname === 'bilibili.com' || parsed.hostname.endsWith('.bilibili.com') ? 'bilibili' : null);
    } catch {
      return null;
    }
  }

  function showSite(site) {
    if (!forms.has(site)) return;
    activeSite = site;
    for (const button of siteButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.site === site));
    }
    for (const [formSite, { form }] of forms) {
      form.hidden = formSite !== site;
    }
    if (autoSave) forms.get(site).save();
  }

  function showSaveMode(enabled) {
    autoSave = enabled;
    autoSaveInput.checked = enabled;
    document.body.classList.toggle('auto-save-enabled', enabled);
  }

  function createForm(site, settings) {
    const form = template.content.firstElementChild.cloneNode(true);
    form.id = `${site}-settings`;
    for (const field of form.querySelectorAll('[data-setting]')) {
      if (!Object.hasOwn(controller.defaults[site], field.dataset.setting)) field.remove();
    }

    const inputs = Array.from(form.querySelectorAll('input'));
    const valueLabels = Array.from(form.querySelectorAll('[data-value-of]'), (label) => ({
      label,
      input: form.elements.namedItem(label.dataset.valueOf),
    }));

    function refreshValueLabels() {
      for (const { label, input } of valueLabels) {
        label.textContent = input.name === 'positionX' || input.name === 'positionY'
          ? input.value + ' px'
          : input.value;
      }
    }

    function readValues() {
      const values = {};
      for (const input of inputs) {
        values[input.name] = input.type === 'checkbox' ? input.checked : input.valueAsNumber;
      }
      return values;
    }

    function setValues(values) {
      for (const input of inputs) {
        if (input.type === 'checkbox') input.checked = values[input.name];
        else input.value = values[input.name];
      }
      refreshValueLabels();
    }

    setValues(settings);
    for (const { input } of valueLabels) input.addEventListener('input', refreshValueLabels);

    const status = form.querySelector('.status');
    let saved = JSON.stringify(readValues());
    let requested = saved;
    let queue = Promise.resolve();

    function save() {
      if (!form.checkValidity()) {
        status.textContent = '入力できる範囲を確認してください';
        return;
      }
      const values = readValues();
      if (values.minSpeed > values.maxSpeed) {
        status.textContent = '最小速度は最大速度以下にしてください';
        return;
      }
      if (values.defaultSpeed < values.minSpeed || values.defaultSpeed > values.maxSpeed) {
        status.textContent = '戻す速度は最小・最大速度の範囲内にしてください';
        return;
      }

      const snapshot = JSON.stringify(values);
      if (snapshot === requested) {
        if (snapshot === saved && status.textContent !== '保存しました') status.textContent = '';
        return;
      }
      requested = snapshot;
      status.textContent = '保存しています…';
      queue = queue.then(async () => {
        if (snapshot !== requested) return;
        let message = '保存しました';
        try {
          if (snapshot !== saved) {
            await controller.setSettings(site, values);
            saved = snapshot;
          }
        } catch (error) {
          console.error('設定を保存できませんでした。', error);
          message = '設定を保存できませんでした';
          if (snapshot === requested) requested = saved;
        }
        if (JSON.stringify(readValues()) === snapshot) status.textContent = message;
      });
    }

    function load(values) {
      setValues(values);
      saved = JSON.stringify(readValues());
      requested = saved;
      status.textContent = '読み込みました';
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      save();
    });
    form.addEventListener('input', (event) => {
      if (autoSave && event.target.type === 'number') save();
    });
    form.addEventListener('change', () => {
      if (autoSave) save();
    });

    return { form, save, load, status, whenIdle: () => queue };
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function isOnStep(value, min, step) {
    const units = (value - min) / step;
    return Math.abs(units - Math.round(units)) < 1e-6;
  }

  function normalizeBackup(payload) {
    if (!isPlainObject(payload) || payload.format !== BACKUP_FORMAT) {
      throw new Error('このファイルは設定バックアップではありません。');
    }
    if (payload.version !== BACKUP_VERSION) {
      throw new Error('対応していないバックアップ形式です。');
    }
    if (!isPlainObject(payload.settings) || !isPlainObject(payload.preferences)) {
      throw new Error('バックアップの内容が不完全です。');
    }
    if (typeof payload.preferences.autoSave !== 'boolean') {
      throw new Error('自動保存の設定が正しくありません。');
    }

    const importedSites = Object.keys(payload.settings);
    if (importedSites.length !== sites.length || sites.some((site) => !Object.hasOwn(payload.settings, site))) {
      throw new Error('バックアップに必要なサイト設定がすべて含まれていません。');
    }

    const rules = {
      minSpeed: [0.05, 16, 0.05],
      maxSpeed: [0.05, 16, 0.05],
      defaultSpeed: [0.05, 16, 0.05],
      wheelStep: [0.01, 1, 0.01],
      autoHideSeconds: [0.1, 60, 0.1],
      tooltipOpacity: [0.1, 1, 0.05],
      volumeTooltipOpacity: [0.1, 1, 0.05],
      volumeStep: [0.01, 1, 0.01],
      positionX: [-200, 200, 1],
      positionY: [-200, 200, 1],
    };
    const normalized = {};

    for (const site of sites) {
      const incoming = payload.settings[site];
      const defaults = controller.defaults[site];
      if (!isPlainObject(incoming)) throw new Error(site + ' の設定が正しくありません。');

      const expectedKeys = Object.keys(defaults);
      const legacyOptionalKeys = new Set(['preservesPitch', 'positionX', 'positionY']);
      if (Object.keys(incoming).some((key) => !expectedKeys.includes(key))
          || expectedKeys.some((key) => !Object.hasOwn(incoming, key) && !legacyOptionalKeys.has(key))) {
        throw new Error(site + ' の設定項目が現在の形式と一致しません。');
      }

      const values = {};
      for (const key of expectedKeys) {
        const value = Object.hasOwn(incoming, key) ? incoming[key] : defaults[key];
        if (typeof defaults[key] === 'boolean') {
          if (typeof value !== 'boolean') throw new Error(site + ' の ' + key + ' が正しくありません。');
          values[key] = value;
          continue;
        }

        const rule = rules[key];
        if (!rule || typeof value !== 'number' || !Number.isFinite(value)
            || value < rule[0] || value > rule[1] || !isOnStep(value, rule[0], rule[2])) {
          throw new Error(site + ' の ' + key + ' が許容範囲外です。');
        }
        values[key] = value;
      }

      if (values.minSpeed > values.maxSpeed
          || values.defaultSpeed < values.minSpeed
          || values.defaultSpeed > values.maxSpeed) {
        throw new Error(site + ' の速度範囲と既定速度の関係が正しくありません。');
      }
      normalized[site] = values;
    }

    return {
      settings: normalized,
      autoSave: payload.preferences.autoSave,
    };
  }

  function setBackupBusy(busy) {
    backupBusy = busy;
    exportButton.disabled = busy;
    importButton.disabled = busy;
    autoSaveInput.disabled = busy;
    for (const button of siteButtons) button.disabled = busy;
    for (const { form } of forms.values()) {
      for (const input of form.querySelectorAll('input, button')) input.disabled = busy;
    }
  }

  async function exportBackup() {
    if (backupBusy) return;
    backupStatus.textContent = '書き出しています…';
    setBackupBusy(true);
    try {
      await Promise.all(Array.from(forms.values(), (panel) => panel.whenIdle()));
      const [preferences, ...siteSettings] = await Promise.all([
        chrome.storage.sync.get({ [AUTO_SAVE_KEY]: true }),
        ...sites.map((site) => controller.getSettings(site)),
      ]);
      const backup = {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        preferences: { autoSave: preferences[AUTO_SAVE_KEY] },
        settings: Object.fromEntries(sites.map((site, index) => [site, siteSettings[index]])),
      };
      const blob = new Blob([JSON.stringify(backup, null, 2) + '\n'], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'video-speed-controller-settings-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      backupStatus.textContent = '設定をエクスポートしました';
    } catch (error) {
      console.error('設定を書き出せませんでした。', error);
      backupStatus.textContent = 'エクスポートに失敗しました';
    } finally {
      setBackupBusy(false);
    }
  }

  async function importBackup(file) {
    if (backupBusy || !file) return;
    if (file.size > MAX_BACKUP_SIZE) throw new Error('ファイルサイズが大きすぎます（上限1MB）。');

    const text = await file.text();
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error('JSONファイルを読み取れません。');
    }
    const normalized = normalizeBackup(payload);

    if (!window.confirm('現在の5サイト分の設定と自動保存設定を、バックアップの内容で置き換えます。よろしいですか？')) {
      backupStatus.textContent = 'インポートをキャンセルしました';
      return;
    }

    setBackupBusy(true);
    backupStatus.textContent = '読み込んでいます…';
    try {
      // Flush any pending autosaves before replacing all settings in one storage write.
      await Promise.all(Array.from(forms.values(), (panel) => panel.whenIdle()));
      const storageValues = {
        [AUTO_SAVE_KEY]: normalized.autoSave,
      };
      for (const site of sites) storageValues['settings.' + site] = normalized.settings[site];

      // Validate the complete file first, then write the entire backup in one operation.
      await chrome.storage.sync.set(storageValues);
      for (const site of sites) forms.get(site).load(normalized.settings[site]);
      showSaveMode(normalized.autoSave);
      backupStatus.textContent = '設定をインポートしました';
    } catch (error) {
      console.error('設定を読み込めませんでした。', error);
      backupStatus.textContent = 'インポートに失敗しました。既存の設定を確認してください。';
      throw error;
    } finally {
      setBackupBusy(false);
    }
  }

  exportButton.addEventListener('click', exportBackup);
  importButton.addEventListener('click', () => {
    if (!backupBusy) importFileInput.click();
  });
  importFileInput.addEventListener('change', async () => {
    const file = importFileInput.files?.[0];
    if (!file) return;
    try {
      await importBackup(file);
    } catch (error) {
      backupStatus.textContent = error.message || 'インポートに失敗しました';
    } finally {
      importFileInput.value = '';
    }
  });

  autoSaveInput.addEventListener('change', async () => {
    const enabled = autoSaveInput.checked;
    autoSaveInput.disabled = true;
    try {
      await chrome.storage.sync.set({ [AUTO_SAVE_KEY]: enabled });
      showSaveMode(enabled);
      if (enabled) forms.get(activeSite).save();
    } catch (error) {
      autoSaveInput.checked = autoSave;
      forms.get(activeSite).status.textContent = '自動保存の設定を保存できませんでした';
      console.error('自動保存の設定を保存できませんでした。', error);
    } finally {
      autoSaveInput.disabled = false;
    }
  });

  async function init() {
    try {
      const [siteFromTab, preferences, ...settings] = await Promise.all([
        getActiveSite(),
        chrome.storage.sync.get({ [AUTO_SAVE_KEY]: true }),
        ...sites.map((site) => controller.getSettings(site)),
      ]);
      for (const [index, button] of siteButtons.entries()) {
        const site = button.dataset.site;
        const panel = createForm(site, settings[index]);
        forms.set(site, panel);
        settingsContainer.append(panel.form);
        button.addEventListener('click', () => showSite(site));
      }
      showSaveMode(preferences[AUTO_SAVE_KEY]);
      showSite(forms.has(siteFromTab) ? siteFromTab : 'tver');
      loadStatus.hidden = true;
      document.getElementById('toolbar').hidden = false;
      document.getElementById('backup-tools').hidden = false;
    } catch (error) {
      console.error('設定を読み込めませんでした。', error);
      loadStatus.textContent = '設定を読み込めませんでした。開き直してください。';
    }
  }

  init();
})();
