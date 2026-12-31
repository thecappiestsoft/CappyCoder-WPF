/**
 * CappyCoder WPF — 11 · Otwieranie z linku i z folderu
 *
 * Zadanie: otwieranie projektu z linku do GitHuba, GitLaba (także własnego serwera), Bitbucketa lub Dysku Google,
 *   bez pobierania plików na dysk, oraz z folderu na komputerze (np. „Dysk Google na komputer”).
 *   Gdy prac jest kilka, pokazuje listę do wyboru.
 * Zależy od: 01, 04, 10
 * Udostępnia: cloudDialog, folderDialog, workCandidates, workList
 *
 * Tokeny i lista prac są tylko w pamięci karty — nie trafiają do localStorage ani na żaden serwer pośredni.
 * Moduł jest wczytywany po starcie aplikacji: kod modułów 01–10 może wołać stąd tylko funkcje, po akcji użytkownika.
 */
const CLOUD = { url: '', works: null, opened: new WeakSet(), tokens: {}, google: null, googleRetry: false };
const LOCAL = { name: '', works: null };
const SKIP_DIR = /(^|\/)(bin|obj|\.git|\.vs|\.idea|\.vscode|node_modules|packages|__MACOSX)(\/|$)/i;
const encPath = p => p.split('/').map(encodeURIComponent).join('/');
const cloudErr = (msg, code) => Object.assign(new Error(msg), { code: code || 'cloud' });

/* ---------- wybór pracy ---------- */
/** Wpis = { name: ścieżka, blob(): Promise<Blob> }. Praca = folder z MainWindow.xaml albo plik .zip / .json. */
function workCandidates(ents) {
  const files = ents.filter(e => !SKIP_DIR.test(e.name));
  const dirs = files.filter(e => /(^|\/)MainWindow\.xaml$/.test(e.name)).map(e => e.name.slice(0, -15));
  const works = dirs.map(base => {
    const own = files.filter(e => e.name.startsWith(base));
    // MainWindow bywa w podfolderze (np. Views/) — nazwa i pakiety są wtedy w .csproj w folderze wyżej.
    const proj = files
      .filter(e => /\.csproj$/i.test(e.name) && base.startsWith(e.name.replace(/[^/]+$/, '')))
      .sort((a, b) => b.name.lastIndexOf('/') - a.name.lastIndexOf('/'))[0];
    const root = proj ? proj.name.replace(/[^/]+$/, '') : base;
    if (root !== base) own.push({ ...proj, name: base + proj.name.slice(root.length) });
    const others = files.map(e => e.name).filter(n => n.startsWith(root) && !n.startsWith(base));
    return { base, ents: own, others: root === base ? [] : others.map(n => n.slice(root.length)) };
  });
  for (const e of files)
    if (
      /\.(zip|json)$/i.test(e.name) &&
      !dirs.some(d => e.name.startsWith(d)) // plik należący do projektu, a nie osobna praca
    )
      works.push({ file: e });
  return works.sort((a, b) => workName(a).localeCompare(workName(b), undefined, { numeric: true }));
}
const workName = w => (w.file ? w.file.name : w.base.replace(/\/$/, ''));

/** Rysuje listę prac w elemencie; po kliknięciu woła pick(praca). */
function workList(el, works, pick) {
  el.innerHTML = `<p>${L(`Znalezione prace: ${works.length}. Wybierz, którą otworzyć.`, `Projects found: ${works.length}. Choose one to open.`)}</p><div class="pkgs">${works
    .map((w, i) => {
      const name = workName(w) || L('(folder główny)', '(root folder)');
      const kind = w.file ? w.file.name.split('.').pop().toUpperCase() : L('folder projektu', 'project folder');
      const seen = CLOUD.opened.has(w) ? L(' · już otwierana', ' · already opened') : '';
      return `<div class="pkg"><b>${esc(name)}</b><span>${esc(kind + seen)}</span><button class="btn" data-work="${i}" aria-label="${esc(L('Otwórz: ', 'Open: ') + name)}">${L('Otwórz', 'Open')}</button></div>`;
    })
    .join('')}</div>`;
  el.onclick = e => {
    const b = e.target.closest('[data-work]');
    if (b) pick(works[+b.dataset.work]);
  };
}

/* ---------- pobieranie ---------- */
async function cloudGet(url, headers) {
  let r;
  try {
    r = await fetch(url, { headers: headers || {}, cache: 'no-cache', credentials: 'omit' });
  } catch (e) {
    throw cloudErr(
      L(
        `Brak połączenia z ${new URL(url).host}. Sprawdź internet; serwer może też blokować odczyt z przeglądarki.`,
        `Cannot reach ${new URL(url).host}. Check your connection; the server may also block access from browsers.`,
      ),
      'net',
    );
  }
  if (r.ok) return r;
  if (r.status === 429 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) {
    const t = +r.headers.get('x-ratelimit-reset');
    const at = t ? new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    throw cloudErr(
      L(
        `Serwer ograniczył liczbę zapytań z tej sieci${at ? ` do godziny ${at}` : ''}. Poczekaj albo podaj token dostępu.`,
        `The server has limited requests from this network${at ? ` until ${at}` : ''}. Wait, or enter an access token.`,
      ),
      429,
    );
  }
  throw cloudErr(L(`Serwer odpowiedział błędem ${r.status}.`, `The server returned error ${r.status}.`), r.status);
}
async function mapLimit(list, n, fn) {
  const res = [];
  let i = 0;
  const worker = async () => {
    while (i < list.length) {
      const k = i++;
      res[k] = await fn(list[k]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, worker));
  return res;
}

/* ---------- repozytoria ---------- */
/* Dostawca: { host, segs: części linku po /tree/ lub /blob/, tree(ref) → wpisy } */
function gitHub(host, seg) {
  const [owner, repo0, mode, ...rest] = seg;
  const api = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo0.replace(/\.git$/, ''))}`;
  return {
    host,
    segs: /^(tree|blob)$/.test(mode || '') ? rest : [],
    async tree(ref) {
      const tok = CLOUD.tokens[host];
      const auth = tok ? { Authorization: `Bearer ${tok}` } : {};
      const j = await (await cloudGet(`${api}/git/trees/${encodeURIComponent(ref)}?recursive=1`, auth)).json();
      const raw = api.replace('https://api.github.com/repos', 'https://raw.githubusercontent.com');
      const ents = j.tree
        .filter(t => t.type === 'blob')
        .map(t => ({
          name: t.path,
          // Bez tokenu: raw.githubusercontent.com nie zużywa limitu 60 zapytań API na godzinę.
          // Adres z SHA zamiast nazwy gałęzi omija kilkuminutową pamięć podręczną po nowym commicie.
          blob: async () =>
            (tok
              ? await cloudGet(`${api}/git/blobs/${t.sha}`, { ...auth, Accept: 'application/vnd.github.raw+json' })
              : await cloudGet(`${raw}/${j.sha}/${encPath(t.path)}`)
            ).blob(),
        }));
      ents.truncated = j.truncated;
      return ents;
    },
  };
}
function gitLab(host, seg) {
  const dash = seg.indexOf('-');
  const id = encodeURIComponent((dash > 0 ? seg.slice(0, dash) : seg).join('/').replace(/\.git$/, ''));
  const api = `https://${host}/api/v4/projects/${id}/repository`;
  const rest = dash > 0 ? seg.slice(dash + 1) : [];
  return {
    host,
    segs: /^(tree|blob|raw)$/.test(rest[0] || '') ? rest.slice(1) : [],
    async tree(ref) {
      const tok = CLOUD.tokens[host];
      const auth = tok ? { 'PRIVATE-TOKEN': tok } : {};
      const q = `ref=${encodeURIComponent(ref)}`;
      const ents = [];
      for (let page = 1; ; page++) {
        const l = await (await cloudGet(`${api}/tree?recursive=true&per_page=100&page=${page}&${q}`, auth)).json();
        for (const t of l)
          if (t.type === 'blob')
            ents.push({
              name: t.path,
              blob: async () => (await cloudGet(`${api}/files/${encodeURIComponent(t.path)}/raw?${q}`, auth)).blob(),
            });
        if (l.length < 100) break;
        if (page === 50) {
          ents.truncated = true;
          break;
        }
      }
      return ents;
    },
  };
}
function bitbucket(host, seg) {
  const [owner, repo, mode, ...rest] = seg;
  const api = `https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo.replace(/\.git$/, ''))}/src`;
  return {
    host,
    segs: mode === 'src' ? rest : [],
    async tree(ref) {
      const at = `${api}/${encodeURIComponent(ref)}/`;
      const ents = [];
      let url = `${at}?pagelen=100&max_depth=10&fields=next,values.path,values.type`;
      for (let page = 1; url; page++) {
        const j = await (await cloudGet(url)).json();
        for (const t of j.values)
          if (t.type === 'commit_file')
            ents.push({ name: t.path, blob: async () => (await cloudGet(at + encPath(t.path))).blob() });
        url = j.next;
        if (url && page === 50) {
          ents.truncated = true;
          break;
        }
      }
      return ents;
    },
  };
}
async function gitEntries(g) {
  let ents,
    path = '';
  const segs = g.segs;
  try {
    if (!segs.length) ents = await g.tree('HEAD');
    else {
      // Nazwa gałęzi może zawierać „/”, a link nie mówi, gdzie się kończy — próbujemy coraz dłuższej.
      let first;
      for (let n = 1; !ents && n <= Math.min(segs.length, 4); n++)
        try {
          ents = await g.tree(segs.slice(0, n).join('/'));
          path = segs.slice(n).join('/');
        } catch (e) {
          if (e.code !== 404 && e.code !== 422) throw e;
          first = first || e;
        }
      if (!ents) throw first;
    }
  } catch (e) {
    if (e.code === 409) throw cloudErr(L('To repozytorium jest puste.', 'This repository is empty.'));
    if (e.code === 401)
      throw cloudErr(
        L(
          'Serwer odrzucił token dostępu. Sprawdź, czy jest poprawny i ważny.',
          'The server rejected the access token. Check that it is correct and still valid.',
        ),
      );
    if (e.code === 404 || e.code === 403)
      throw cloudErr(
        L(
          'Nie znaleziono repozytorium lub gałęzi albo repozytorium jest prywatne. Sprawdź link, a do prywatnego podaj token dostępu.',
          'The repository or branch was not found, or the repository is private. Check the link; for a private one, enter an access token.',
        ),
      );
    throw e;
  }
  return { ents, path };
}

/* ---------- Dysk Google ---------- */
const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
let gisLoad = null;
function loadGis() {
  if (!gisLoad)
    gisLoad = new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = ok;
      s.onerror = () => {
        gisLoad = null;
        s.remove();
        fail(cloudErr(L('Nie udało się wczytać logowania Google.', 'Google sign-in could not be loaded.')));
      };
      document.head.appendChild(s);
    });
  return gisLoad;
}
const driveReady = () => GOOGLE_CLIENT_ID && /^https?:$/.test(location.protocol);
async function googleToken() {
  if (location.protocol === 'file:')
    throw cloudErr(
      L(
        'Logowanie Google działa tylko w wersji internetowej: app.cappysoft.pl/CappyCoder-WPF. Tutaj otwórz plik pobrany z Dysku.',
        'Google sign-in only works in the web version: app.cappysoft.pl/CappyCoder-WPF. Here, open a file downloaded from Drive.',
      ),
    );
  if (!GOOGLE_CLIENT_ID)
    throw cloudErr(
      L(
        'Dysk Google nie jest jeszcze skonfigurowany w tej wersji aplikacji (brak identyfikatora klienta Google — opis w README).',
        'Google Drive is not set up in this build yet (no Google client ID; see the README).',
      ),
    );
  if (CLOUD.google && CLOUD.google.until > Date.now()) return CLOUD.google.token;
  await loadGis();
  return new Promise((ok, fail) => {
    const scope = 'https://www.googleapis.com/auth/drive.readonly';
    const no = () =>
      fail(
        cloudErr(
          L(
            'Nie zalogowano do Google. Zezwól na wyskakujące okno i zaznacz zgodę na odczyt plików z Dysku.',
            'Not signed in to Google. Allow the pop-up window and tick the permission to read Drive files.',
          ),
        ),
      );
    google.accounts.oauth2
      .initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope,
        prompt: CLOUD.googleRetry ? 'select_account' : '',
        callback: r => {
          if (r.error || !google.accounts.oauth2.hasGrantedAllScopes(r, scope)) return no();
          CLOUD.googleRetry = false;
          CLOUD.google = { token: r.access_token, until: Date.now() + (r.expires_in - 60) * 1000 };
          ok(r.access_token);
        },
        error_callback: no,
      })
      .requestAccessToken();
  });
}
async function driveEntries(id, key) {
  const token = await googleToken();
  const headers = { Authorization: `Bearer ${token}` };
  if (key) headers['X-Goog-Drive-Resource-Keys'] = `${id}/${key}`;
  const FIELDS = 'id,name,mimeType,shortcutDetails(targetId,targetMimeType)';
  const get = async url => {
    try {
      return await cloudGet(url, headers);
    } catch (e) {
      if (![401, 403, 404].includes(e.code)) throw e;
      CLOUD.google = null;
      CLOUD.googleRetry = e.code !== 401;
      throw cloudErr(
        e.code === 401
          ? L('Logowanie Google wygasło. Kliknij „Otwórz” ponownie.', 'The Google sign-in expired. Click "Open" again.')
          : L(
              'To konto Google nie ma dostępu do tego pliku lub folderu. Kliknij „Otwórz” ponownie, aby wybrać inne konto, albo poproś o udostępnienie.',
              'This Google account has no access to the file or folder. Click "Open" again to choose another account, or ask for it to be shared.',
            ),
      );
    }
  };
  const norm = f =>
    f.shortcutDetails ? { ...f, id: f.shortcutDetails.targetId, mimeType: f.shortcutDetails.targetMimeType } : f;
  const entry = (f, name) => ({
    name,
    blob: async () => (await get(`${DRIVE_API}/${encodeURIComponent(f.id)}?alt=media&supportsAllDrives=true`)).blob(),
  });
  const top = norm(
    await (await get(`${DRIVE_API}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=${FIELDS}`)).json(),
  );
  if (top.mimeType !== FOLDER) return [entry(top, top.name)];

  const ents = [];
  const seen = new Set([top.id]); // skróty mogą tworzyć pętlę
  let level = [{ id: top.id, path: '' }];
  while (level.length) {
    const next = [];
    await mapLimit(level, 6, async dir => {
      const used = new Set();
      let page = '';
      do {
        const q = encodeURIComponent(`'${dir.id}' in parents and trashed = false`);
        const j = await (
          await get(
            `${DRIVE_API}?q=${q}&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=nextPageToken,files(${FIELDS})${page && `&pageToken=${encodeURIComponent(page)}`}`,
          )
        ).json();
        for (const f0 of j.files) {
          const f = norm(f0);
          // Dysk pozwala na kilka plików o tej samej nazwie w folderze (np. dwie osoby oddały „WpfApp1.zip”)
          const base = f.name.replace(/\//g, '_');
          let name = base;
          for (let n = 2; used.has(name); n++) name = base.replace(/(\.[^.]+)?$/, x => ` (${n})${x}`);
          used.add(name);
          const path = dir.path + name;
          if (f.mimeType !== FOLDER) ents.push(entry(f, path));
          else if (!SKIP_DIR.test(path) && !seen.has(f.id)) {
            seen.add(f.id);
            next.push({ id: f.id, path: path + '/' });
          }
        }
        page = j.nextPageToken || '';
      } while (page);
    });
    level = next;
  }
  return ents;
}

/* ---------- rozpoznanie linku ---------- */
function parseCloudUrl(text) {
  let s = text.trim().replace(/^git@([^:/]+):/, 'https://$1/');
  if (!/^[a-z]+:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try {
    u = new URL(s);
  } catch (e) {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.host.toLowerCase().replace(/^www\./, '');
  let seg;
  try {
    seg = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch (e) {
    return null;
  }
  if (host === 'drive.google.com') {
    const m = /\/(?:folders|file\/d)\/([\w-]+)/.exec(u.pathname);
    const id = m ? m[1] : u.searchParams.get('id');
    return id && /^[\w-]+$/.test(id) ? { drive: id, key: u.searchParams.get('resourcekey') } : null;
  }
  if (seg.length < 2) return null;
  if (host === 'github.com') return { git: gitHub(host, seg) };
  if (host === 'bitbucket.org') return { git: bitbucket(host, seg) };
  if (/^gitlab\./.test(host) || seg.includes('-')) return { git: gitLab(host, seg) };
  return null;
}

/** Pliki .json bywają różne — usuwa z listy te, które nie są zapisanym projektem CappyCoder. */
async function dropOtherJson(works) {
  const bad = new Set();
  const json = works.filter(w => w.file && /\.json$/i.test(w.file.name));
  // Czego nie sprawdziliśmy (limit, błąd odczytu), zostaje na liście: praca ucznia nie może zniknąć bez śladu.
  await mapLimit(json.slice(0, 200), 6, async w => {
    let t;
    try {
      t = await (await w.file.blob()).text();
    } catch (e) {
      return;
    }
    try {
      const o = JSON.parse(t);
      if (!o.win || !o.root || typeof o.code !== 'string') bad.add(w);
    } catch (e) {
      bad.add(w);
    }
  });
  return works.filter(w => !bad.has(w));
}
/** Zwraca listę prac spod linku. */
async function cloudWorks(ref) {
  let ents,
    path = '';
  if (ref.drive) ents = await driveEntries(ref.drive, ref.key);
  else ({ ents, path } = await gitEntries(ref.git));
  let works = workCandidates(ents);
  if (path) {
    const exact = works.filter(w => w.file && w.file.name === path);
    const inside = works.filter(w => workName(w) === path || workName(w).startsWith(path + '/'));
    const around = works.filter(w => !w.file && path.startsWith(w.base)); // link do pliku lub podfolderu projektu
    works = [exact, inside, around].find(l => l.length) || works;
  }
  works = await dropOtherJson(works);
  if (!works.length)
    throw cloudErr(
      ents.truncated
        ? L(
            'Repozytorium jest za duże, aby przejrzeć je w całości. Podaj link do pliku .zip albo mniejszego repozytorium.',
            'The repository is too large to list completely. Use a link to a .zip file or a smaller repository.',
          )
        : L(
            'Pod tym linkiem nie ma projektu WPF: brakuje pliku MainWindow.xaml, archiwum .zip i zapisanego projektu .json.',
            'There is no WPF project at this link: no MainWindow.xaml, .zip archive or saved .json project was found.',
          ),
    );
  return works;
}
async function openWork(w, source) {
  if (w.file) {
    const b = await w.file.blob();
    return () => importFiles([new File([b], w.file.name.split('/').pop())]);
  }
  // Najpierw pobieramy wszystko, dopiero potem podmieniamy otwarty projekt.
  const need = w.ents.filter(e => projectFileKind(e.name.slice(w.base.length)));
  const blobs = new Map();
  await mapLimit(need, 6, async e => blobs.set(e, await e.blob()));
  const ents = w.ents.map(e => ({
    name: e.name,
    text: () => blobs.get(e).text(),
    base64: async () => bytesToB64(new Uint8Array(await blobs.get(e).arrayBuffer())),
  }));
  return () => openProjectEntries(ents, w.base, workName(w) || source, w.others);
}
function bytesToB64(b) {
  let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
}

/* ---------- okno ---------- */
/** Wspólna obsługa okien z listą prac: komunikat (#cloudMsg), lista (#cloudList), otwieranie. */
function workUi(source) {
  let busy = false;
  const say = (m, t, err) => {
    const s = m.querySelector('#cloudMsg');
    s.textContent = t;
    s.classList.toggle('err', !!err);
  };
  const run = async (m, text, job) => {
    if (busy) return;
    busy = true;
    say(m, text);
    try {
      await job();
    } catch (e) {
      if (!e.code) console.error(e); // błąd programu, a nie zwykły komunikat dla użytkownika
      say(m, e.message || String(e), true);
    } finally {
      busy = false;
    }
  };
  const open = async (m, close, w) => {
    const load = await openWork(w, source);
    if (!m.isConnected) return; // zamknięto okno w trakcie pobierania
    CLOUD.opened.add(w);
    close();
    await load();
  };
  const show = (m, close, works) =>
    workList(m.querySelector('#cloudList'), works, w =>
      run(m, L('Wczytuję pliki projektu…', 'Loading the project files…'), () => open(m, close, w)),
    );
  return { say, run, open, show, busy: () => busy };
}
function cloudDialog() {
  const { say, run, open, show, busy } = workUi(L('linku', 'the link'));
  let closeFn;
  const find = m => {
    const url = m.querySelector('#cloudUrl').value;
    const ref = parseCloudUrl(url);
    if (!ref) {
      say(
        m,
        L(
          'Nie rozpoznaję tego linku. Wklej adres repozytorium z GitHuba, GitLaba lub Bitbucketa albo link do pliku lub folderu na Dysku Google.',
          'This link is not recognised. Paste a GitHub, GitLab or Bitbucket repository address, or a link to a Google Drive file or folder.',
        ),
        true,
      );
      return false;
    }
    const tok = m.querySelector('#cloudTok').value.trim();
    if (busy()) return false;
    if (ref.git && tok) CLOUD.tokens[ref.git.host] = tok; // token trafia tylko do serwera z tego linku
    m.querySelector('#cloudList').innerHTML = '';
    run(m, L('Sprawdzam, co jest pod linkiem…', 'Checking the link…'), async () => {
      const works = await cloudWorks(ref);
      if (!m.isConnected) return;
      CLOUD.url = url;
      CLOUD.works = works;
      if (works.length === 1) return open(m, closeFn, works[0]);
      say(m, '');
      show(m, closeFn, works);
      m.querySelector('[data-work]').focus();
    });
    return false;
  };
  dialog(
    L('Otwórz z linku', 'Open from a link'),
    `<label for="cloudUrl">${L('Link do repozytorium albo pliku lub folderu na Dysku Google', 'Link to a repository, or to a Google Drive file or folder')}</label>
    <input type="text" id="cloudUrl" class="wide" value="${esc(CLOUD.url)}" spellcheck="false" autocomplete="off" placeholder="https://github.com/…">
    <p class="hint">${L('GitHub, GitLab (także serwer szkolny), Bitbucket, Dysk Google. Otwarty projekt zostanie zastąpiony.', 'GitHub, GitLab (including your own server), Bitbucket, Google Drive. The open project will be replaced.')}${driveReady() ? ' ' + L('Przy linku z Dysku pojawi się logowanie Google.', 'For a Drive link, Google sign-in will appear.') : ''}</p>
    <details><summary>${L('Prywatne repozytorium (GitHub, GitLab)', 'Private repository (GitHub, GitLab)')}</summary>
      <label for="cloudTok">${L('Token dostępu tylko do odczytu', 'Read-only access token')}</label>
      <input type="password" id="cloudTok" class="wide" autocomplete="off">
      <p class="hint">${L('Token jest wysyłany tylko do serwera z linku i znika po zamknięciu karty.', 'The token is sent only to the server in the link and is gone once you close the tab.')}</p>
    </details>
    <p id="cloudMsg" role="status"></p><div id="cloudList"></div>`,
    [[L('Anuluj', 'Cancel')], [L('Otwórz', 'Open'), find, true]],
    (m, close) => {
      closeFn = close;
      const inp = m.querySelector('#cloudUrl');
      // Skrypt logowania wczytujemy z wyprzedzeniem, inaczej przeglądarka może zablokować okno Google.
      const pre = () => {
        const r = parseCloudUrl(inp.value);
        if (r && r.drive && driveReady()) loadGis().catch(() => {});
      };
      inp.addEventListener('input', pre);
      m.addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target.matches('input')) {
          e.preventDefault();
          find(m);
        }
      });
      if (CLOUD.works && CLOUD.works.length > 1) show(m, close, CLOUD.works);
      setTimeout(() => inp.select(), 30);
    },
  );
}

/* ---------- folder na komputerze ---------- */
const localEntry = (name, file) => ({
  name,
  async blob() {
    try {
      const f = await file();
      await f.slice(0, 1).arrayBuffer(); // błąd odczytu wychodzi dopiero przy czytaniu
      return f;
    } catch (e) {
      throw cloudErr(
        L(
          `Nie można odczytać pliku ${name}. Mógł zostać zmieniony lub usunięty; plik z Dysku Google wymaga też połączenia z internetem.`,
          `Cannot read the file ${name}. It may have been changed or removed; a Google Drive file also needs an internet connection.`,
        ),
      );
    }
  },
});
/** Przegląda folder; alive() === false przerywa (zamknięto okno). */
async function dirEntries(root, alive) {
  const ents = [];
  let level = [{ dir: root, path: '' }];
  while (level.length && alive()) {
    const next = [];
    await mapLimit(level, 6, async ({ dir, path }) => {
      for await (const h of dir.values()) {
        if (!alive()) return;
        const name = path + h.name;
        if (h.kind === 'file') ents.push(localEntry(name, () => h.getFile()));
        else if (!SKIP_DIR.test(name)) next.push({ dir: h, path: name + '/' });
      }
    });
    level = next;
  }
  return ents;
}
/** Pyta o folder i woła cb(nazwa, alive => Promise<wpisy>). Firefox i Safari nie mają showDirectoryPicker. */
async function pickFolder(cb) {
  if (window.showDirectoryPicker)
    try {
      const dir = await showDirectoryPicker({ id: 'cappy-prace', mode: 'read' });
      return cb(dir.name, alive => dirEntries(dir, alive));
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.webkitdirectory = true;
  inp.onchange = () => {
    const files = [...inp.files];
    if (!files.length) return;
    cb(files[0].webkitRelativePath.split('/')[0], async () =>
      files.map(f => localEntry(f.webkitRelativePath.split('/').slice(1).join('/'), async () => f)),
    );
  };
  inp.click();
}
function folderDialog(again) {
  if (!again && LOCAL.works) return folderList(LOCAL.name);
  pickFolder(folderList);
}
/** Okno z pracami z folderu; bez read pokazuje listę z poprzedniego razu. */
function folderList(name, read) {
  const { say, run, open, show } = workUi(name);
  dialog(
    L(`Prace z folderu „${name}”`, `Projects in the folder '${name}'`),
    `<p class="hint">${L('Pliki zostają na tym komputerze. Otwarty projekt zostanie zastąpiony.', 'The files stay on this computer. The open project will be replaced.')}</p>
    <p id="cloudMsg" role="status"></p><div id="cloudList"></div>`,
    [[L('Anuluj', 'Cancel')], [L('Wybierz inny folder', 'Choose another folder'), () => folderDialog(true)]],
    (m, close) => {
      const list = works => {
        show(m, close, works);
        setTimeout(() => (m.querySelector('[data-work]') || m.querySelector('.btn')).focus(), 30);
      };
      if (!read) return list(LOCAL.works);
      run(m, L('Przeglądam folder…', 'Looking through the folder…'), async () => {
        const works = await dropOtherJson(workCandidates(await read(() => m.isConnected)));
        if (!m.isConnected) return;
        if (!works.length)
          throw cloudErr(
            L(
              'W tym folderze nie ma projektu WPF: brakuje pliku MainWindow.xaml, archiwum .zip i zapisanego projektu .json.',
              'There is no WPF project in this folder: no MainWindow.xaml, .zip archive or saved .json project was found.',
            ),
          );
        LOCAL.name = name;
        LOCAL.works = works.length > 1 ? works : null; // przy jednej pracy następnym razem od razu pytamy o folder
        if (works.length === 1) return open(m, close, works[0]);
        say(m, '');
        list(works);
      });
    },
  );
}
