// Ambiente per le CLI esterne (agy, gh): sono agenti, quindi ricevono solo le variabili che servono a
// partire e autenticarsi, mai quelle di configurazione dell'app (segreto di sessione, chiavi API).
const AMMESSE = new Set([
  'HOME', 'USER', 'LOGNAME', 'SHELL', 'TERM', 'LANG', 'TZ', 'TMPDIR', 'TMP', 'TEMP',
  // Windows
  'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA',
  'PROGRAMFILES', 'PROGRAMFILES(X86)', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PATHEXT',
  // Portachiavi, apertura del browser, proxy e certificati
  'DBUS_SESSION_BUS_ADDRESS', 'DISPLAY', 'WAYLAND_DISPLAY', 'BROWSER',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS',
  // Credenziali impostate dall'utente per le CLI stesse
  'GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_GITHUB_TOKEN', 'GH_HOST', 'GH_CONFIG_DIR',
  'GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_CLOUD_PROJECT',
]);

export function ambienteCli(PATH, origine = process.env) {
  // I nomi si confrontano in maiuscolo: Windows non li distingue e i proxy si scrivono anche in minuscolo.
  const ammesse = Object.entries(origine).filter(([nome]) => {
    const n = nome.toUpperCase();
    return AMMESSE.has(n) || n.startsWith('LC_') || n.startsWith('XDG_');
  });
  return { ...Object.fromEntries(ammesse), PATH };
}
