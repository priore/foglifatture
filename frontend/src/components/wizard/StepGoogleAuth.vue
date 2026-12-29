<script setup>
// Configurazione del login Google OAuth (whitelist di uno o più indirizzi email).
// A differenza degli altri step, questi dati vivono in backend/.env (non in
// config.json) perché sono credenziali di avvio server: servono al processo
// fin dal boot, prima ancora che l'app carichi qualunque configurazione JSON.
import { ref, onMounted } from 'vue';
import { api } from '../../services/api.js';

const clientId = ref('');
const clientSecret = ref('');
const allowedEmail = ref('');
const secretGiaImpostato = ref(false);
const autenticazioneAttiva = ref(false);
const messaggio = ref('');
const salvando = ref(false);
const serveRiavvio = ref(false);
const riavviando = ref(false);

onMounted(async () => {
  const dati = await api.getOAuthConfig();
  clientId.value = dati.googleClientId;
  allowedEmail.value = dati.allowedEmail;
  secretGiaImpostato.value = dati.googleClientSecretImpostato;
  autenticazioneAttiva.value = dati.autenticazioneAttiva;
});

async function salva() {
  salvando.value = true;
  messaggio.value = '';
  try {
    const risultato = await api.saveOAuthConfig({
      googleClientId: clientId.value,
      googleClientSecret: clientSecret.value, // vuoto = non modificare il secret esistente
      allowedEmail: allowedEmail.value,
    });
    messaggio.value = risultato.messaggio;
    serveRiavvio.value = risultato.messaggio.includes('Riavvia il servizio');
    if (clientSecret.value) secretGiaImpostato.value = true;
    clientSecret.value = '';
  } catch (err) {
    messaggio.value = `Errore: ${err.message}`;
  } finally {
    salvando.value = false;
  }
}

async function riavvia() {
  riavviando.value = true;
  try {
    await api.riavviaApp();
    messaggio.value = 'Riavvio in corso…';
    serveRiavvio.value = false;
  } catch (err) {
    messaggio.value = `Errore: ${err.message}`;
  } finally {
    riavviando.value = false;
  }
}

</script>

<template>
  <div>
    <h2>Login</h2>
    <p class="note-legal">
      Login con account Google, consentito solo agli indirizzi email autorizzati. Redirect URI da configurare
      su <strong>Google Cloud Console</strong> (Google Auth Platform → Clients):
      <code>http://localhost:1969/auth/google/callback</code>.
      Se lasci Client ID/Secret vuoti, il login resta disattivato e si accede direttamente
      all'app (utile per la primissima configurazione).
    </p>

    <div class="form-grid" style="margin-top:16px">
      <div class="field">
        <label>Stato attuale</label>
        <span class="badge-mono">{{ autenticazioneAttiva ? 'Login attivo' : 'Login disattivato' }}</span>
      </div>
      <div class="field"></div>

      <div class="field full">
        <label>Google Client ID</label>
        <input v-model="clientId" placeholder="xxxxxxxx.apps.googleusercontent.com">
      </div>
      <div class="field full">
        <label>Google Client Secret {{ secretGiaImpostato ? '(già impostato — lascia vuoto per non cambiarlo)' : '' }}</label>
        <input type="password" autocomplete="new-password" v-model="clientSecret" :placeholder="secretGiaImpostato ? '••••••••' : ''">
      </div>
      <div class="field full">
        <label>Email autorizzate all'accesso (separate da virgola)</label>
        <input v-model="allowedEmail" type="email" multiple placeholder="tuonome@gmail.com, altro@gmail.com">
      </div>
    </div>

    <div style="margin-top:16px;display:flex;align-items:center;gap:12px">
      <button class="btn btn-ok" :disabled="salvando" @click="salva">{{ salvando ? 'Salvo…' : 'Salva credenziali' }}</button>
      <button class="btn btn-warn" v-if="serveRiavvio" :disabled="riavviando" @click="riavvia">{{ riavviando ? 'Riavvio…' : 'Riavvia app' }}</button>
      <span class="badge-mono" v-if="messaggio">{{ messaggio }}</span>
    </div>

    <div class="card" style="margin-top:24px">
      <div class="card-head"><h2>Come ottenere Client ID e Client Secret</h2></div>
      <div class="card-body">
        <ol style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:10px;font-size:.88rem;line-height:1.6">
          <li>Vai su <strong><a href="https://console.cloud.google.com" target="_blank" rel="noopener">console.cloud.google.com</a></strong> e accedi con il tuo account Google personale.</li>
          <li>In alto a sinistra apri il selettore dei progetti e crea un nuovo progetto (<strong>New project</strong>), con un nome a piacere (es. "Fatturazione"). Le voci della console possono essere in inglese o cambiare leggermente.</li>
          <li>Con il progetto selezionato, apri il menu ☰ → <strong>Google Auth Platform</strong> → <strong>Branding</strong> e premi <strong>Get Started</strong> (se è già configurata, passa al punto 5).</li>
          <li>Compila <strong>App name</strong> e <strong>User support email</strong>; in <strong>Audience</strong> scegli <strong>External</strong>; in <strong>Contact Information</strong> scrivi la tua email; avanza con <strong>Next</strong>, accetta la norma sui dati utente, poi <strong>Continue</strong> e <strong>Create</strong>.</li>
          <li>Finché l'app è in prova (<strong>Testing</strong>): <strong>Audience</strong> → <strong>Test users</strong> → <strong>Add users</strong> e aggiungi il tuo indirizzo Google.</li>
          <li>Vai su <strong>Google Auth Platform</strong> → <strong>Clients</strong> → <strong>Create client</strong>.</li>
          <li>Tipo di applicazione (<strong>Application type</strong>): <strong>Web application</strong>. Nome a piacere.</li>
          <li>In <strong>Authorized redirect URIs</strong> aggiungi esattamente:
            <div class="badge-mono" style="margin-top:4px;display:inline-block">http://localhost:1969/auth/google/callback</div>
          </li>
          <li>Clicca <strong>Create</strong> e copia subito <strong>Client ID</strong> e <strong>Client secret</strong>: il secret viene mostrato solo ora. Se lo perdi, apri il client e usa <strong>Add secret</strong>.</li>
          <li>Incollali nei campi qui sopra, insieme alla tua email Gmail in "Email autorizzate all'accesso", e salva: comparirà il pulsante "Riavvia app" per applicare subito le nuove credenziali.</li>
        </ol>
      </div>
    </div>
  </div>
</template>
