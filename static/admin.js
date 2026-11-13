// Panel organisateur : statistiques, gestion des joueurs, direct, réglages, journal.

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const JEUX = {
  hotte: { nom: "La Hotte Magique", ico: "🎅", rtp: "≈ 98 %" },
  roulette: { nom: "Roulette", ico: "🎡", rtp: "97,3 %" },
  blackjack: { nom: "Blackjack", ico: "🃏", rtp: "≈ 99,5 %" },
  crash: { nom: "Crash", ico: "🚀", rtp: "97 %" },
  mines: { nom: "Mines", ico: "💣", rtp: "97 %" },
  plinko: { nom: "Plinko", ico: "🔮", rtp: "≈ 99 %" },
};
const nomJeu = k => JEUX[k] ? `${JEUX[k].ico} ${JEUX[k].nom}` : esc(k);
const pct = (a, b) => b ? (100 * a / b).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " %" : "—";
const signe = n => `<span class="${n > 0 ? "positif" : n < 0 ? "negatif" : ""}">${n > 0 ? "+" : ""}${fmt(n)}</span>`;

function depuis(t) {
  if (!t) return "jamais";
  const s = Date.now() / 1000 - t;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  if (s < 30 * 86400) return `il y a ${Math.floor(s / 86400)} j`;
  return new Date(t * 1000).toLocaleDateString("fr-FR");
}
const heure = t => new Date(t * 1000).toLocaleTimeString("fr-FR");
const dateHeure = t => new Date(t * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

// Bouton à double clic pour les actions dangereuses (pas de fenêtre confirm()).
function boutonConfirme(btn, texte, action) {
  let arme = false, minuteur;
  const original = btn.textContent;
  btn.onclick = async () => {
    if (!arme) {
      arme = true;
      btn.textContent = texte;
      minuteur = setTimeout(() => { arme = false; btn.textContent = original; }, 3500);
      return;
    }
    clearTimeout(minuteur);
    arme = false;
    btn.textContent = original;
    await action();
  };
}

// ------------------------------------------------------------ navigation
let vueActive = "tableau", minuteurDirect = null;

function afficher(vue) {
  vueActive = vue;
  $$(".menu button").forEach(b => b.classList.toggle("actif", b.dataset.vue === vue));
  $$(".vue").forEach(v => v.hidden = v.id !== "vue-" + vue);
  history.replaceState(null, "", "#" + vue);
  clearInterval(minuteurDirect);
  ({ tableau: chargerStats, joueurs: chargerJoueurs, direct: demarrerDirect, reglages: chargerReglages, journal: chargerJournal })[vue]();
}
$$(".menu button").forEach(b => b.onclick = () => afficher(b.dataset.vue));

// ------------------------------------------------------------ tableau de bord
let stats = null, mesure = "parties";

async function chargerStats() {
  try { stats = await API("/api/admin/stats"); } catch (e) { return toast(e.message); }
  const s = stats, profit = s.mises - s.gains;
  $("#maj-stats").textContent = "Mis à jour à " + new Date().toLocaleTimeString("fr-FR");
  const kpis = [
    ["👥 Joueurs inscrits", fmt(s.joueurs), `+${fmt(s.nouveaux_24h)} en 24 h${s.bannis ? ` · ${s.bannis} suspendu(s)` : ""}`],
    ["🟢 Actifs (24 h)", fmt(s.actifs_24h), `${fmt(s.parties_24h)} parties en 24 h`],
    ["🎲 Parties jouées", fmt(s.parties), "depuis l'ouverture"],
    ["🪙 Total misé", fmt(s.mises), `${fmt(s.gains)} reversés aux joueurs`],
    ["🏦 Profit maison", signe(profit), `marge ${pct(profit, s.mises)}`],
    ["🎯 Retour joueur réel", pct(s.gains, s.mises), `${fmt(s.credits_en_circulation)} crédits en circulation`],
  ];
  $("#kpis").innerHTML = kpis.map(([t, v, d]) => `<div class="kpi"><small>${t}</small><b>${v}</b><span>${d}</span></div>`).join("");

  $("#par-jeu").innerHTML = s.par_jeu.length ? s.par_jeu.map(g => `
    <tr><td>${nomJeu(g.jeu)}</td><td>${fmt(g.parties)}</td><td>${fmt(g.joueurs)}</td><td>${fmt(g.mises)}</td>
      <td>${fmt(g.gains)}</td><td>${signe(g.mises - g.gains)}</td><td><b>${pct(g.gains, g.mises)}</b></td>
      <td class="doux-cell">${JEUX[g.jeu]?.rtp ?? "—"}</td></tr>`).join("")
    : `<tr><td colspan="8">Aucune partie pour l'instant.</td></tr>`;
  dessinerGraphe();
}

$("#rafraichir").onclick = chargerStats;
$$("#choix-mesure button").forEach(b => b.onclick = () => {
  mesure = b.dataset.m;
  $$("#choix-mesure button").forEach(x => x.classList.toggle("actif", x === b));
  dessinerGraphe();
});

function dessinerGraphe() {
  const el = $("#graphe");
  const donnees = stats.activite.map(d => ({ ...d, profit: d.mises - d.gains }));
  const val = d => d[mesure];
  const L = 700, H = 240, g = 46, b = 26, h = 10;
  const max = Math.max(1, ...donnees.map(val)), min = Math.min(0, ...donnees.map(val));
  const etendue = max - min || 1;
  const y = v => h + (H - h - b) * (1 - (v - min) / etendue);
  const pas = (L - g) / donnees.length, larg = Math.min(30, pas * 0.6);
  const graduations = [0, .25, .5, .75, 1].map(f => min + f * etendue);
  const libelle = { parties: "parties", mises: "crédits misés", profit: "crédits de profit" }[mesure];
  const jourCourt = j => new Date(j + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

  el.innerHTML = `<svg viewBox="0 0 ${L} ${H}" role="img" aria-label="Activité par jour : ${libelle}">
    ${graduations.map(v => `<line class="grille-l" x1="${g}" x2="${L}" y1="${y(v)}" y2="${y(v)}"/>
      <text class="axe-t" x="${g - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join("")}
    ${donnees.map((d, i) => {
      const x = g + i * pas + (pas - larg) / 2, v = val(d), y0 = y(0), y1 = y(v);
      const haut = Math.max(v ? 2 : 0, Math.abs(y0 - y1)), r = Math.min(4, haut / 2);
      const top = Math.min(y0, y1);
      // barre arrondie seulement du côté des données, posée sur la ligne de base
      const chemin = v >= 0
        ? `M${x},${y0} V${top + r} Q${x},${top} ${x + r},${top} H${x + larg - r} Q${x + larg},${top} ${x + larg},${top + r} V${y0} Z`
        : `M${x},${y0} V${top + haut - r} Q${x},${top + haut} ${x + r},${top + haut} H${x + larg - r} Q${x + larg},${top + haut} ${x + larg},${top + haut - r} V${y0} Z`;
      return `<rect class="zone-g" data-i="${i}" x="${g + i * pas}" y="0" width="${pas}" height="${H - b}" fill="transparent"/>
        <path class="barre-g ${v < 0 ? "neg" : ""}" d="${haut ? chemin : ""}" pointer-events="none"/>
        ${i % 2 === donnees.length % 2 ? "" : `<text class="axe-t" x="${x + larg / 2}" y="${H - 6}" text-anchor="middle">${jourCourt(d.jour)}</text>`}`;
    }).join("")}
  </svg>`;

  const bulle = document.createElement("div");
  bulle.className = "infobulle";
  bulle.hidden = true;
  el.append(bulle);
  $$(".zone-g", el).forEach(z => {
    z.onmouseenter = () => {
      const d = donnees[+z.dataset.i];
      $$(".barre-g", el).forEach((p, k) => p.classList.toggle("survol", k === +z.dataset.i));
      bulle.innerHTML = `<small>${new Date(d.jour + "T12:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</small>
        <b>${fmt(val(d))}</b> ${libelle}<br><small>${fmt(d.parties)} parties · ${fmt(d.mises)} misés · ${fmt(d.gains)} gagnés</small>`;
      const r = z.getBoundingClientRect(), base = el.getBoundingClientRect();
      bulle.hidden = false;
      const centre = r.left - base.left + r.width / 2 + el.scrollLeft, w = bulle.offsetWidth;
      bulle.style.left = Math.max(w / 2, Math.min(el.scrollWidth - w / 2, centre)) + "px";
      bulle.style.top = "0px";
    };
    z.onmouseleave = () => { bulle.hidden = true; $$(".barre-g", el).forEach(p => p.classList.remove("survol")); };
  });
}

// ------------------------------------------------------------ joueurs
let minuteurRecherche;
async function chargerJoueurs() {
  let liste;
  try { liste = await API(`/api/admin/joueurs?q=${encodeURIComponent($("#recherche").value)}&tri=${$("#tri").value}`); }
  catch (e) { return toast(e.message); }
  $("#nb-joueurs").textContent = `${liste.length} joueur${liste.length > 1 ? "s" : ""}`;
  $("#liste-joueurs").innerHTML = liste.length ? liste.map(j => `
    <tr data-id="${j.id}">
      <td><b>${esc(j.pseudo)}</b>${j.admin ? '<span class="adm-etiq adm">ORGA</span>' : ""}${j.banni ? '<span class="adm-etiq ban">SUSPENDU</span>' : ""}</td>
      <td class="or">${fmt(j.credits)}</td><td>${fmt(j.parties)}</td><td>${fmt(j.mises)}</td>
      <td>${signe(j.gains - j.mises)}</td><td>${depuis(j.cree_le)}</td><td>${depuis(j.vu_le)}</td>
    </tr>`).join("") : `<tr><td colspan="7">Aucun joueur trouvé.</td></tr>`;
  $$("#liste-joueurs tr[data-id]").forEach(tr => tr.onclick = () => ouvrirFiche(+tr.dataset.id));
}
$("#recherche").oninput = () => { clearTimeout(minuteurRecherche); minuteurRecherche = setTimeout(chargerJoueurs, 250); };
$("#tri").onchange = chargerJoueurs;

// ------------------------------------------------------------ fiche d'un joueur
function fermerFiche() { $("#fiche").hidden = true; $("#voile").hidden = true; }
$("#voile").onclick = fermerFiche;
document.addEventListener("keydown", e => { if (e.key === "Escape") fermerFiche(); });

async function ouvrirFiche(id) {
  let j;
  try { j = await API(`/api/admin/joueurs/${id}`); } catch (e) { return toast(e.message); }
  const mises = j.par_jeu.reduce((a, g) => a + g.mises, 0), gains = j.par_jeu.reduce((a, g) => a + g.gains, 0);
  const f = $("#fiche");
  f.innerHTML = `
    <div class="fiche-tete">
      <span class="avatar">${esc(j.pseudo[0].toUpperCase())}</span>
      <div><h2>${esc(j.pseudo)}${j.admin ? '<span class="adm-etiq adm">ORGA</span>' : ""}${j.banni ? '<span class="adm-etiq ban">SUSPENDU</span>' : ""}</h2>
        <span class="doux">Inscrit ${depuis(j.cree_le)} · vu ${depuis(j.vu_le)} · ${j.sessions} session(s) ouverte(s)</span></div>
      <button class="fermer" aria-label="Fermer">✕</button>
    </div>
    <div class="mini-kpis">
      <div><small>Crédits</small><b class="or">${fmt(j.credits)}</b></div>
      <div><small>Total misé</small><b>${fmt(mises)}</b></div>
      <div><small>Résultat</small><b>${signe(gains - mises)}</b></div>
    </div>
    ${j.en_cours.length ? `<div class="alerte">⏳ Partie en cours : ${j.en_cours.map(nomJeu).join(", ")}</div>` : ""}

    <div class="bloc"><h3>Crédits</h3>
      <form class="ligne-action" id="f-credits">
        <select name="mode"><option value="ajouter">Ajouter / retirer</option><option value="fixer">Fixer le solde à</option></select>
        <input name="montant" type="number" step="1" placeholder="ex. 500 ou -200" required>
        <button class="btn btn-rose">Appliquer</button>
      </form>
    </div>

    <div class="bloc"><h3>Compte</h3>
      <form class="ligne-action" id="f-mdp">
        <input name="mdp" type="text" minlength="6" placeholder="Nouveau mot de passe (6+)" autocomplete="off" required>
        <button class="btn">Changer</button>
      </form>
      <div class="ligne-action" style="margin-top:10px">
        <button class="btn" id="b-debloquer" ${j.en_cours.length ? "" : "disabled"}>Débloquer ses parties</button>
        ${j.admin ? "" : `<button class="btn ${j.banni ? "" : "danger"}" id="b-bannir">${j.banni ? "Réactiver le compte" : "Suspendre le compte"}</button>
        <button class="btn danger" id="b-supprimer">Supprimer le compte</button>`}
      </div>
    </div>

    <div class="bloc"><h3>Par jeu</h3>
      ${j.par_jeu.length ? `<div class="tableau-conteneur"><table class="tableau">
        <thead><tr><th>Jeu</th><th>Parties</th><th>Misé</th><th>Résultat</th><th>Meilleur gain</th></tr></thead>
        <tbody>${j.par_jeu.map(g => `<tr><td>${nomJeu(g.jeu)}</td><td>${fmt(g.parties)}</td><td>${fmt(g.mises)}</td>
          <td>${signe(g.gains - g.mises)}</td><td>${fmt(g.meilleur)}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="doux">N'a encore jamais joué.</p>`}
    </div>

    <div class="bloc"><h3>Dernières parties</h3>
      ${j.historique.length ? `<div class="tableau-conteneur"><table class="tableau">
        <thead><tr><th>Quand</th><th>Jeu</th><th>Mise</th><th>Gain</th></tr></thead>
        <tbody>${j.historique.map(p => `<tr><td>${dateHeure(p.quand)}</td><td>${nomJeu(p.jeu)}</td>
          <td>${fmt(p.mise)}</td><td>${p.gain > p.mise ? `<b class="positif">${fmt(p.gain)}</b>` : fmt(p.gain)}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="doux">Rien pour l'instant.</p>`}
    </div>`;
  f.hidden = false;
  $("#voile").hidden = false;
  $(".fermer", f).onclick = fermerFiche;

  const apres = async msg => { toast(msg); await ouvrirFiche(id); if (vueActive === "joueurs") chargerJoueurs(); };
  $("#f-credits").onsubmit = async e => {
    e.preventDefault();
    const fd = e.target;
    try {
      const r = await API(`/api/admin/joueurs/${id}/credits`, { mode: fd.mode.value, montant: Math.trunc(+fd.montant.value) });
      apres(`Solde de ${j.pseudo} : ${fmt(r.credits)} crédits`);
    } catch (ex) { toast(ex.message); }
  };
  $("#f-mdp").onsubmit = async e => {
    e.preventDefault();
    try { await API(`/api/admin/joueurs/${id}/mdp`, { mdp: e.target.mdp.value }); apres("Mot de passe changé (sessions fermées)."); }
    catch (ex) { toast(ex.message); }
  };
  boutonConfirme($("#b-debloquer"), "Sûr ? Les parties en cours seront perdues", async () => {
    try { await API(`/api/admin/joueurs/${id}/debloquer`, {}); apres("Parties en cours réinitialisées."); } catch (ex) { toast(ex.message); }
  });
  if (!j.admin) {
    boutonConfirme($("#b-bannir"), j.banni ? "Confirmer la réactivation" : "Confirmer la suspension", async () => {
      try { await API(`/api/admin/joueurs/${id}/bannir`, { banni: !j.banni }); apres(j.banni ? "Compte réactivé." : "Compte suspendu."); }
      catch (ex) { toast(ex.message); }
    });
    boutonConfirme($("#b-supprimer"), "Cliquer encore = suppression définitive", async () => {
      try {
        const r = await fetch(`/api/admin/joueurs/${id}`, { method: "DELETE" });
        if (!r.ok) throw new Error((await r.json()).detail || "Erreur");
        fermerFiche();
        toast(`Compte ${j.pseudo} supprimé.`);
        chargerJoueurs();
      } catch (ex) { toast(ex.message); }
    });
  }
}

// ------------------------------------------------------------ parties en direct
let dernierId = 0;
Object.entries(JEUX).forEach(([k, v]) => $("#filtre-jeu").insertAdjacentHTML("beforeend", `<option value="${k}">${v.ico} ${v.nom}</option>`));
$("#filtre-jeu").onchange = () => { dernierId = 0; chargerDirect(); };

async function chargerDirect() {
  let liste;
  try { liste = await API(`/api/admin/parties?n=80${$("#filtre-jeu").value ? "&jeu=" + $("#filtre-jeu").value : ""}`); }
  catch { return; }
  const ancien = dernierId;
  dernierId = liste[0]?.id ?? 0;
  $("#liste-direct").innerHTML = liste.length ? liste.map(p => `
    <tr class="${ancien && p.id > ancien ? "nouvelle" : ""}">
      <td>${heure(p.quand)}</td><td><b>${esc(p.pseudo)}</b></td><td>${nomJeu(p.jeu)}</td><td class="doux-cell">${esc(p.type)}</td>
      <td>${fmt(p.mise)}</td><td>${p.gain > p.mise ? `<b class="positif">${fmt(p.gain)}</b>` : fmt(p.gain)}</td>
      <td>${p.mise ? "×" + (p.gain / p.mise).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : "—"}</td>
    </tr>`).join("") : `<tr><td colspan="7">Aucune partie.</td></tr>`;
}
function demarrerDirect() {
  dernierId = 0;
  chargerDirect();
  minuteurDirect = setInterval(() => { if (!document.hidden) chargerDirect(); }, 4000);
}

// ------------------------------------------------------------ réglages
async function chargerReglages() {
  const r = await API("/api/admin/reglages");
  const f = $("#form-reglages");
  f.annonce.value = r.annonce;
  f.maintenance.checked = r.maintenance;
  f.inscriptions_fermees.checked = r.inscriptions_fermees;
}
$("#form-reglages").onsubmit = async e => {
  e.preventDefault();
  const f = e.target;
  try {
    await API("/api/admin/reglages", { annonce: f.annonce.value, maintenance: f.maintenance.checked, inscriptions_fermees: f.inscriptions_fermees.checked });
    toast("Réglages enregistrés ✔");
  } catch (ex) { toast(ex.message); }
};

// ------------------------------------------------------------ journal
async function chargerJournal() {
  const l = await API("/api/admin/journal");
  $("#liste-journal").innerHTML = l.length ? l.map(x => `<li><time>${dateHeure(x.quand)}</time><span><b>${esc(x.admin)}</b> · ${esc(x.action)}</span></li>`).join("")
    : `<li class="doux">Rien pour l'instant.</li>`;
}

// ------------------------------------------------------------ démarrage
(async () => {
  const moi = await API("/api/moi").catch(() => null);
  if (!moi || !moi.admin) { location.href = "/"; return; }
  $("#moi-pseudo").textContent = moi.pseudo;
  $("#moi-avatar").textContent = moi.pseudo[0].toUpperCase();
  const vue = location.hash.slice(1);
  afficher(["tableau", "joueurs", "direct", "reglages", "journal"].includes(vue) ? vue : "tableau");
})();
