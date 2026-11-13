// Code partagé par toutes les pages : appels au serveur, en-tête, connexion, sons, notifications.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const pause = ms => new Promise(r => setTimeout(r, ms));
const fmt = n => Math.round(n).toLocaleString("fr-FR");

async function API(url, donnees) {
  const options = donnees === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(donnees),
  };
  const r = await fetch(url, options);
  let corps = null;
  try { corps = await r.json(); } catch { /* pas de JSON */ }
  if (!r.ok) {
    const detail = corps && corps.detail;
    const e = new Error(typeof detail === "string" ? detail : "Erreur du serveur.");
    e.status = r.status;
    throw e;
  }
  return corps;
}

// ------------------------------------------------------------ notifications
function toast(message, action) {
  let zone = $("#toasts");
  if (!zone) { zone = document.createElement("div"); zone.id = "toasts"; document.body.append(zone); }
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  if (action) {
    const b = document.createElement("button");
    b.className = "btn btn-rose petit";
    b.textContent = action.label;
    b.onclick = () => { el.remove(); action.fn(); };
    el.append(b);
  }
  zone.append(el);
  setTimeout(() => el.classList.add("parti"), action ? 7000 : 3500);
  setTimeout(() => el.remove(), action ? 7600 : 4100);
}

// ------------------------------------------------------------ sons (synthétisés, aucun fichier)
class Sons {
  constructor() {
    this.actif = localStorage.getItem("son") !== "0";
    this.ctx = null;
  }
  basculer() {
    this.actif = !this.actif;
    localStorage.setItem("son", this.actif ? "1" : "0");
    return this.actif;
  }
  _ctx() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      this.ctx = new C();
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
    return this.ctx;
  }
  note(freq, debut = 0, duree = 0.15, type = "sine", vol = 0.2, glisse = 0) {
    if (!this.actif) return;
    const c = this._ctx();
    if (!c) return;
    const t = c.currentTime + debut;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glisse) o.frequency.exponentialRampToValueAtTime(freq * glisse, t + duree);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + duree + 0.05);
  }
  clic() { this.note(880, 0, 0.05, "square", 0.05); }
  lancer() { this.note(180, 0, 0.3, "sawtooth", 0.06, 3); }
  arret(i = 0) { this.note(120, 0, 0.14, "triangle", 0.3, 0.5); this.note(1400 + i * 150, 0, 0.04, "sine", 0.04); }
  suspense() { [0, .12, .24, .36].forEach((d, i) => this.note(500 + i * 90, d, 0.1, "triangle", 0.08)); }
  cadeau(n) { this.note(660 * Math.pow(1.26, n), 0, 0.35, "triangle", 0.18); this.note(1320 * Math.pow(1.26, n), 0.02, 0.3, "sine", 0.06); }
  gain() { [523, 659, 784, 1047].forEach((f, i) => this.note(f, i * 0.07, 0.25, "triangle", 0.14)); }
  gros() {
    [523, 659, 784, 1047, 784, 1047, 1319, 1568].forEach((f, i) => {
      this.note(f, i * 0.12, 0.35, "square", 0.05);
      this.note(f / 2, i * 0.12, 0.3, "triangle", 0.1);
    });
  }
  bonus() {
    [784, 988, 1175, 1568, 1175, 1568, 1976].forEach((f, i) => this.note(f, i * 0.09, 0.5, "triangle", 0.12));
  }
  piece() { this.note(1800 + Math.random() * 600, 0, 0.06, "square", 0.03); }
  ouvrir() { this.note(500, 0, 0.25, "sine", 0.15, 2.2); this.note(1500, 0.08, 0.2, "triangle", 0.06); }
  fin() { this.note(330, 0, 0.5, "sawtooth", 0.08, 0.5); }
  multi() { this.note(660, 0, 0.15, "square", 0.06); this.note(990, 0.1, 0.25, "square", 0.06); }
}
const sons = new Sons();

// ------------------------------------------------------------ stockage local (peut être bloqué)
const memoire = {
  lire(cle) { try { return localStorage.getItem(cle); } catch { return null; } },
  ecrire(cle, v) { try { localStorage.setItem(cle, v); } catch { /* ignoré */ } },
};

// ------------------------------------------------------------ champ de mise (½, 2×, MAX)
function champMise(conteneur, { cle, defaut = 10, min = 1, max = 5000 } = {}) {
  conteneur.classList.add("champ-mise");
  conteneur.innerHTML = `
    <label>Mise</label>
    <div class="champ-ligne">
      <span class="piece-ico">🪙</span>
      <input type="number" min="${min}" max="${max}" step="1" inputmode="numeric" aria-label="Mise">
      <button type="button" data-f="0.5">½</button>
      <button type="button" data-f="2">2×</button>
      <button type="button" data-f="max">MAX</button>
    </div>`;
  const input = $("input", conteneur);
  input.value = +memoire.lire(cle) || defaut;
  const borner = () => {
    const x = Math.max(min, Math.min(max, Math.floor(+input.value || min)));
    input.value = x;
    memoire.ecrire(cle, x);
    return x;
  };
  input.addEventListener("change", borner);
  $$("button", conteneur).forEach(b => b.onclick = () => {
    sons.clic();
    const f = b.dataset.f;
    input.value = f === "max" ? Math.min(max, Casino.joueur ? Casino.joueur.credits : max) : Math.floor(+input.value * +f);
    borner();
  });
  return {
    get valeur() { return borner(); },
    desactiver(oui) { input.disabled = oui; $$("button", conteneur).forEach(b => b.disabled = oui); },
  };
}

// ------------------------------------------------------------ session + en-tête
const Casino = {
  joueur: null,

  async init() {
    try { this.joueur = await API("/api/moi"); } catch { this.joueur = null; }
    this.dessinerEntete();
    this.afficherAnnonce();
    return this.joueur;
  },

  // Bandeau en haut de page : annonce de l'organisateur et/ou maintenance.
  async afficherAnnonce() {
    let r;
    try { r = await API("/api/annonce"); } catch { return; }
    const entete = $("#entete");
    if (!entete) return;
    const ajouter = (texte, classe, cle) => {
      if (cle && memoire.lire("annonce-fermee") === cle) return;
      const b = document.createElement("div");
      b.className = "annonce-site " + classe;
      b.textContent = texte;
      if (cle) {
        const x = document.createElement("button");
        x.textContent = "✕";
        x.setAttribute("aria-label", "Fermer");
        x.onclick = () => { memoire.ecrire("annonce-fermee", cle); b.remove(); };
        b.append(x);
      }
      entete.before(b);
    };
    if (r.maintenance) ajouter("🛠️ Le site est en maintenance : les jeux sont en pause quelques minutes.", "maintenance");
    if (r.annonce) ajouter("📣 " + r.annonce, "", r.annonce);
  },

  dessinerEntete() {
    const el = $("#entete");
    if (!el) return;
    const j = this.joueur;
    el.innerHTML = `
      <a href="/" class="logo">NÉON<span>PALACE</span></a>
      <nav class="nav">
        <a href="/#jeux">Jeux</a>
        <a href="/#classement">Classement</a>
        ${j && j.admin ? `<a href="/admin" class="lien-admin">⚙️ Panel</a>` : ""}
      </nav>
      <div class="espace"></div>
      ${j ? `
        <div class="solde" title="Crédits fictifs">
          <span class="piece-ico">🪙</span><b id="solde">${fmt(j.credits)}</b>
          <button class="recharger" id="btn-recharger" title="Recharger 1 000 crédits" ${j.credits >= 100 ? "hidden" : ""}>+</button>
        </div>
        <div class="profil"><span class="avatar">${j.pseudo[0].toUpperCase()}</span><span class="pseudo">${j.pseudo}</span></div>
        <button class="btn" id="btn-deco" title="Déconnexion"><span class="ico-deco">🚪</span><span class="txt-deco">Déconnexion</span></button>`
      : `
        <button class="btn" id="btn-connexion">Connexion</button>
        <button class="btn btn-rose" id="btn-inscription">Inscription</button>`}`;
    if (j) {
      $("#btn-deco").onclick = async () => { await API("/api/deconnexion", {}); location.reload(); };
      $("#btn-recharger").onclick = () => this.recharger();
    } else {
      $("#btn-connexion").onclick = () => this.ouvrirConnexion("connexion");
      $("#btn-inscription").onclick = () => this.ouvrirConnexion("inscription");
    }
  },

  _soldeAffiche: null,
  majSolde(credits) {
    if (!this.joueur) return;
    this.joueur.credits = credits;
    const el = $("#solde");
    if (!el) return;
    const depart = this._soldeAffiche ?? credits;
    this._soldeAffiche = credits;
    const debut = performance.now(), duree = Math.min(900, Math.abs(credits - depart) > 0 ? 600 : 0);
    const etape = t => {
      const p = duree ? Math.min(1, (t - debut) / duree) : 1;
      el.textContent = fmt(depart + (credits - depart) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(etape);
    };
    requestAnimationFrame(etape);
    if (credits > depart) { el.parentElement.classList.remove("hausse"); void el.offsetWidth; el.parentElement.classList.add("hausse"); }
    const r = $("#btn-recharger");
    if (r) r.hidden = credits >= 100;
  },

  ajusterSolde(delta) {
    if (this.joueur) this.majSolde(this.joueur.credits + delta);
  },

  async recharger() {
    try {
      const r = await API("/api/recharger", {});
      this.majSolde(r.credits);
      sons.gain();
      toast("1 000 crédits fictifs ajoutés !");
    } catch (e) { toast(e.message); }
  },

  ouvrirConnexion(onglet = "connexion") {
    $("#modale-auth")?.remove();
    const m = document.createElement("div");
    m.id = "modale-auth";
    m.className = "modale";
    m.innerHTML = `
      <form class="boite-modale">
        <button type="button" class="fermer" aria-label="Fermer">✕</button>
        <div class="onglets">
          <button type="button" data-o="connexion">Connexion</button>
          <button type="button" data-o="inscription">Inscription</button>
        </div>
        <p class="sous-titre"></p>
        <label>Pseudo<input name="pseudo" autocomplete="username" required maxlength="20"></label>
        <label>Mot de passe<input name="mdp" type="password" required minlength="6"></label>
        <p class="erreur" hidden></p>
        <button class="btn btn-rose large" type="submit"></button>
        <small class="mention">Démo : crédits fictifs uniquement, aucun argent réel.</small>
      </form>`;
    document.body.append(m);
    const form = $("form", m);
    const choisir = o => {
      onglet = o;
      $$(".onglets button", m).forEach(b => b.classList.toggle("actif", b.dataset.o === o));
      $(".sous-titre", m).textContent = o === "inscription"
        ? "Crée ton compte et reçois 1 000 crédits fictifs 🎁" : "Content de te revoir !";
      $("button[type=submit]", m).textContent = o === "inscription" ? "Créer mon compte" : "Se connecter";
      form.mdp.autocomplete = o === "inscription" ? "new-password" : "current-password";
    };
    choisir(onglet);
    $$(".onglets button", m).forEach(b => b.onclick = () => choisir(b.dataset.o));
    const fermer = () => m.remove();
    $(".fermer", m).onclick = fermer;
    m.addEventListener("mousedown", e => { if (e.target === m) fermer(); });
    form.onsubmit = async e => {
      e.preventDefault();
      const err = $(".erreur", m);
      err.hidden = true;
      try {
        await API("/api/" + onglet, { pseudo: form.pseudo.value, mdp: form.mdp.value });
        location.reload();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    };
    setTimeout(() => form.pseudo.focus(), 50);
  },
};
