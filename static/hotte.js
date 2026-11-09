// La Hotte Magique — affichage et animations. Tous les résultats viennent du serveur.

const CLASSES = { "🍭": "sucette", "🔔": "cloche", "🧦": "chaussette", "⛄": "bonhomme", "🦌": "renne",
  "🎅": "pere", "⭐": "joker", "🎁": "cadeau", "🛷": "traineau" };
const ETIQUETTES = { "⭐": "JOKER", "🎁": "BONUS", "🛷": "ATELIER" };
const POIDS_VISUELS = [["🍭", 30], ["🔔", 28], ["🧦", 24], ["⛄", 18], ["🦌", 14], ["🎅", 8], ["⭐", 5], ["🎁", 4], ["🛷", 7]];
const COULEURS_LIGNES = ["#ff5a5a", "#4fd2ff", "#7dff7d", "#ffab3d", "#ff7dff", "#fff35c", "#5cffdc", "#c99bff", "#ff9b9b", "#9bc9ff"];
const MESSAGES = ["Aligne 3 symboles ou plus de gauche à droite !", "3 🎁 n'importe où = TOURS GRATUITS !",
  "3 🛷 sur les rouleaux 1, 3 et 5 = L'ATELIER !", "⭐ Le joker remplace tous les symboles normaux.",
  "Envie d'action ? Ouvre le menu BONUS !"];

let infos;
let etat = { fs: null, atelier: null };
let indexMise = 1, mode = null;
let occupe = false, turbo = false, auto = 0;
let grilleActuelle = [];

const rouleaux = [];          // éléments .bande
const mise = () => infos.mises[indexMise];
const offre = id => infos.offres.find(o => o.id === id);
const coutTour = () => mode ? Math.round(mise() * offre(mode).prix) : mise();

// ------------------------------------------------------------ grille
function symboleAleatoire(r, fs = false) {
  const liste = POIDS_VISUELS.filter(([s]) => s !== "🛷" || ([0, 2, 4].includes(r) && !fs));
  let x = Math.random() * liste.reduce((t, [, p]) => t + p, 0);
  for (const [s, p] of liste) { x -= p; if (x < 0) return s; }
  return liste[0][0];
}

function caseHTML(s) {
  return `<div class="case s-${CLASSES[s]}"><span class="emoji">${s}</span>${ETIQUETTES[s] ? `<span class="etiq">${ETIQUETTES[s]}</span>` : ""}</div>`;
}

function construireGrille() {
  const g = $("#grille");
  g.innerHTML = "";
  for (let r = 0; r < infos.nb_rouleaux; r++) {
    const col = Array.from({ length: infos.nb_rangees }, () => symboleAleatoire(r));
    grilleActuelle.push(col);
    const rouleau = document.createElement("div");
    rouleau.className = "rouleau";
    rouleau.innerHTML = `<div class="bande">${col.map(caseHTML).join("")}</div>`;
    g.append(rouleau);
    rouleaux.push($(".bande", rouleau));
  }
}

const caseEl = (r, l) => rouleaux[r].children[l];

function effacerGains() {
  $$(".case.gagnant, .case.terne, .case.declencheur").forEach(c => c.classList.remove("gagnant", "terne", "declencheur"));
  $("#calque-lignes").innerHTML = "";
}

async function tournerRouleaux(grille, fs, collants = []) {
  effacerGains();
  sons.lancer();
  const taille = caseEl(0, 0).offsetHeight;
  const base = turbo ? 380 : 750, pas = turbo ? 110 : 230;
  let cadeauxVus = 0, extra = 0;
  const fixes = new Set(collants.map(([r, l]) => r + "," + l));
  const promesses = rouleaux.map((bande, r) => {
    // suspense : si 2 cadeaux sont déjà tombés, les rouleaux suivants ralentissent
    const suspense = cadeauxVus >= 2;
    if (suspense) extra += turbo ? 350 : 900;
    cadeauxVus += grille[r].filter(s => s === "🎁").length;
    const n = (turbo ? 6 : 14) + r * (turbo ? 2 : 4);
    const symboles = [...grille[r], ...Array.from({ length: n }, () => symboleAleatoire(r, fs)), ...grilleActuelle[r]];
    bande.innerHTML = symboles.map(caseHTML).join("");
    const duree = base + r * pas + extra;
    const anim = bande.animate(
      [{ transform: `translateY(${-(symboles.length - 3) * taille}px)` }, { transform: "translateY(0)" }],
      { duration: duree, easing: "cubic-bezier(.22,.85,.32,1.08)", fill: "forwards" });
    if (suspense) setTimeout(() => { bande.parentElement.classList.add("suspense"); sons.suspense(); }, duree - (turbo ? 350 : 900));
    return anim.finished.then(() => {
      bande.innerHTML = grille[r].map(caseHTML).join("");
      anim.cancel();
      bande.parentElement.classList.remove("suspense");
      grilleActuelle[r] = grille[r];
      const nbCadeaux = grille[r].filter(s => s === "🎁").length;
      if (nbCadeaux) sons.cadeau(r); else sons.arret(r);
      grille[r].forEach((s, l) => {
        if (fixes.has(r + "," + l)) caseEl(r, l).classList.add("colle");
        if (s === "🎁" || s === "🛷") caseEl(r, l).classList.add("pop");
      });
    });
  });
  await Promise.all(promesses);
}

function dessinerLignes(lignes) {
  const svg = $("#calque-lignes");
  const cadre = svg.getBoundingClientRect();
  svg.setAttribute("viewBox", `0 0 ${cadre.width} ${cadre.height}`);
  svg.innerHTML = lignes.filter(l => l.ligne !== null).map(l => {
    const pts = infos.lignes[l.ligne].map((rangee, r) => {
      const b = caseEl(r, rangee).getBoundingClientRect();
      return `${b.left + b.width / 2 - cadre.left},${b.top + b.height / 2 - cadre.top}`;
    }).join(" ");
    return `<polyline points="${pts}" stroke="${COULEURS_LIGNES[l.ligne]}" />`;
  }).join("");
}

function montrerGains(r) {
  if (!r.lignes.length) return;
  for (let i = 0; i < infos.nb_rouleaux; i++)
    for (let l = 0; l < infos.nb_rangees; l++) caseEl(i, l).classList.add("terne");
  r.lignes.forEach(l => l.cases.forEach(([i, j]) => {
    const c = caseEl(i, j);
    c.classList.remove("terne");
    c.classList.add("gagnant");
  }));
  dessinerLignes(r.lignes);
}

function compter(el, de, a, duree) {
  return new Promise(res => {
    const debut = performance.now();
    let dernier = 0;
    const etape = t => {
      const p = Math.min(1, (t - debut) / duree);
      el.textContent = fmt(de + (a - de) * (1 - Math.pow(1 - p, 2)));
      if (t - dernier > 70 && p < 1) { sons.piece(); dernier = t; }
      if (p < 1) requestAnimationFrame(etape); else res();
    };
    requestAnimationFrame(etape);
  });
}

// ------------------------------------------------------------ overlays
const overlay = $("#overlay");
let fermetureOverlay = null;

function ouvrirOverlay(html, classe = "") {
  overlay.className = "overlay " + classe;
  overlay.innerHTML = html;
  overlay.hidden = false;
  fermetureOverlay = null;
  return overlay;
}

function fermerOverlay() {
  overlay.hidden = true;
  overlay.innerHTML = "";
  fermetureOverlay = null;
}

function message({ titre, texte, bouton = "CONTINUER", icone = "", classe = "" }) {
  return new Promise(res => {
    const el = ouvrirOverlay(`
      <div class="message ${classe}">
        ${icone ? `<div class="message-ico">${icone}</div>` : ""}
        <h2 class="titre-or">${titre}</h2>
        <p>${texte}</p>
        <button class="btn-or">${bouton}</button>
      </div>`);
    $("button", el).onclick = () => { sons.clic(); fermerOverlay(); res(); };
    if (auto) setTimeout(() => { if ($("button", el)) $("button", el).click(); }, 2500);
  });
}

async function grosGain(gain, misePalier) {
  const paliers = infos.paliers.filter(([x]) => gain >= x * misePalier);
  if (!paliers.length) return;
  const titre = paliers[paliers.length - 1][1];
  sons.gros();
  const el = ouvrirOverlay(`
    <div class="gros-gain">
      <div class="rayons"></div>
      <h2 class="titre-or">${titre}</h2>
      <div class="compteur" id="compteur">0</div>
      <small>Clique pour continuer</small>
    </div>
    <div class="pluie" id="pluie"></div>`, "fond-gros-gain");
  const pluie = $("#pluie", el);
  for (let i = 0; i < 45; i++) {
    const p = document.createElement("span");
    p.textContent = Math.random() < 0.8 ? "🪙" : "💎";
    p.style.left = Math.random() * 100 + "%";
    p.style.animationDelay = Math.random() * 2.2 + "s";
    p.style.animationDuration = 1.6 + Math.random() * 1.6 + "s";
    p.style.fontSize = 18 + Math.random() * 26 + "px";
    pluie.append(p);
  }
  let clique = false;
  const attenteClic = new Promise(res => el.addEventListener("click", () => { clique = true; res(); }, { once: true }));
  await Promise.race([compter($("#compteur", el), 0, gain, turbo ? 1300 : 2800), attenteClic]);
  $("#compteur", el).textContent = fmt(gain);
  if (!clique) await Promise.race([attenteClic, pause(auto ? 1500 : 4000)]);
  fermerOverlay();
}

// ------------------------------------------------------------ un tour
async function animerTour(r, fs = false) {
  $("#gain").textContent = "0";
  await tournerRouleaux(r.grille, fs, r.fs ? r.fs.collants : []);
  // éléments déclencheurs
  if (r.tours || r.atelier) {
    [...(r.tours ? r.cadeaux : []), ...(r.atelier ? r.traineaux : [])]
      .forEach(([i, j]) => caseEl(i, j).classList.add("declencheur"));
    sons.bonus();
  }
  if (r.gain > 0) {
    montrerGains(r);
    if (r.gain >= infos.paliers[0][0] * r.mise) {
      await pause(400);
      await grosGain(r.gain, r.mise);
      $("#gain").textContent = fmt(r.gain);
    } else {
      sons.gain();
      await compter($("#gain"), 0, r.gain, turbo ? 300 : 700);
    }
  }
  if (r.tours || r.atelier) await pause(turbo ? 600 : 1300);
}

async function lancer() {
  if (occupe || !overlay.hidden) return false;
  if (!Casino.joueur) { Casino.ouvrirConnexion("inscription"); return false; }
  if (coutTour() > Casino.joueur.credits) {
    pasAssez();
    return false;
  }
  occupe = true;
  majControles();
  let ok = true;
  try {
    const r = await API("/api/hotte/lancer", { mise: mise(), mode });
    Casino.majSolde(r.credits - r.gain);
    sons.clic();
    bandeauSuivant();
    await animerTour(r);
    Casino.majSolde(r.credits);
    etat = r.etat;
    await bonusEnAttente(true);
  } catch (e) {
    ok = false;
    toast(e.message);
  }
  occupe = false;
  majControles();
  return ok;
}

function pasAssez() {
  auto = 0;
  majControles();
  if (Casino.joueur.credits < 100) toast("Plus assez de crédits !", { label: "Recharger", fn: () => Casino.recharger() });
  else toast("Pas assez de crédits pour cette mise. Baisse la mise ou désactive le mode.");
}

async function bonusEnAttente(declenche) {
  if (etat.atelier) {
    if (declenche) await message({ icone: "🛷🛷🛷", titre: "L'ATELIER !", texte: "Les traîneaux t'emmènent à l'atelier du Père Noël.<br>Ouvre les cadeaux… jusqu'à tomber sur <b>FIN</b> !", bouton: "ENTRER" });
    await jouerAtelier();
  }
  if (etat.fs) await jouerToursGratuits(true);
}

// ------------------------------------------------------------ tours gratuits
async function jouerToursGratuits(intro) {
  const nuit = etat.fs.variante === "nuit";
  if (intro) {
    await message(nuit
      ? { icone: "🌟", titre: "NUIT ÉTOILÉE", texte: `<b>${etat.fs.restants} tours gratuits</b> : chaque ⭐ joker qui tombe reste collé jusqu'à la fin !`, bouton: "C'EST PARTI !" }
      : { icone: "🎁🎁🎁", titre: "TOURS GRATUITS", texte: `<b>${etat.fs.restants} tours gratuits</b> : le multiplicateur grimpe de +1 à chaque gain (jusqu'à x${infos.multi_max}) !`, bouton: "C'EST PARTI !" });
  }
  document.body.classList.add("mode-fs");
  if (nuit) document.body.classList.add("mode-nuit");
  let dernier = etat.fs;
  majBandeauFS(dernier);
  try {
    while (etat.fs) {
      const r = await API("/api/hotte/lancer", { mise: etat.fs.mise, mode: null });
      Casino.majSolde(r.credits - r.gain);
      await animerTour(r, true);
      Casino.majSolde(r.credits);
      etat = r.etat;
      dernier = r.fs;
      if (r.tours) {
        sons.bonus();
        await message({ icone: "🎁", titre: `+${r.tours} TOURS !`, texte: "Encore des cadeaux : les tours gratuits continuent !", bouton: "SUPER !" });
      }
      if (!nuit && r.gain > 0 && r.fs.mult > r.mult) sons.multi();
      majBandeauFS(r.fs);
      await pause(turbo ? 250 : 650);
    }
  } finally {
    document.body.classList.remove("mode-fs", "mode-nuit");
  }
  $$(".case.colle").forEach(c => c.classList.remove("colle"));
  bandeauSuivant();
  sons.gros();
  await message({ icone: nuit ? "🌟" : "🎅", titre: "BONUS TERMINÉ", texte: `Tu remportes <b class="or">${fmt(dernier.total)}</b> crédits en ${dernier.joues} tours !`, bouton: "ENCAISSER" });
}

function majBandeauFS(fs) {
  const b = $("#bandeau");
  b.classList.add("fs");
  b.innerHTML = fs.variante === "nuit"
    ? `🌟 NUIT ÉTOILÉE · <b>${fs.restants}</b> tours restants · <b>${fs.collants.length}</b> jokers collés · gain <b>${fmt(fs.total)}</b>`
    : `🎁 TOURS GRATUITS · <b>${fs.restants}</b> restants · multiplicateur <b class="multi">x${fs.mult}</b> · gain <b>${fmt(fs.total)}</b>`;
}

let indexMessage = 0;
function bandeauSuivant() {
  const b = $("#bandeau");
  b.classList.remove("fs");
  if (mode) { b.innerHTML = `🔥 Mode <b>${offre(mode).titre}</b> actif · ${fmt(coutTour())} par tour`; return; }
  b.textContent = MESSAGES[indexMessage++ % MESSAGES.length];
}

// ------------------------------------------------------------ l'atelier
function jouerAtelier() {
  return new Promise(resolve => {
    const at = etat.atelier;
    const el = ouvrirOverlay(`
      <div class="atelier">
        <h2 class="titre-or">L'ATELIER DU PÈRE NOËL</h2>
        <p>Choisis un cadeau ! Chaque cadeau rapporte des crédits… sauf <b>FIN</b> qui arrête tout. <b>x2</b> double le total.</p>
        <div class="atelier-total">Total : <b id="at-total">0</b> <span id="at-double" class="double-badge" hidden>x2</span></div>
        <div class="boites">${at.ouverts.map((_, i) => `<button class="boite" data-i="${i}" style="--i:${i}"><span>🎁</span></button>`).join("")}</div>
        <div class="atelier-pied" id="at-pied"></div>
      </div>`, "fond-atelier");
    const boites = $$(".boite", el);
    const texte = v => v === "FIN" ? "FIN" : v === "x2" ? "x2" : "+" + fmt(v * at.mise);
    const reveler = (b, v) => {
      b.disabled = true;
      b.classList.add("ouverte", v === "FIN" ? "fin" : v === "x2" ? "double" : "valeur");
      b.innerHTML = `<span>${texte(v)}</span>`;
    };
    const majTotal = a => {
      $("#at-total", el).textContent = fmt(a.total * a.mise * (a.double ? 2 : 1));
      $("#at-double", el).hidden = !a.double;
    };
    at.ouverts.forEach((v, i) => { if (v !== null) reveler(boites[i], v); });
    majTotal(at);
    let enCours = false;
    boites.forEach(b => b.onclick = async () => {
      if (enCours || b.disabled) return;
      enCours = true;
      try {
        const r = await API("/api/hotte/atelier", { boite: +b.dataset.i });
        sons.ouvrir();
        reveler(b, r.valeur);
        if (r.fini) {
          sons.fin();
          await pause(500);
          r.revele.forEach((v, i) => { if (!boites[i].disabled) { reveler(boites[i], v); boites[i].classList.add("grise"); } });
          etat = r.etat;
          Casino.majSolde(r.credits);
          if (r.gain > 0) sons.gros();
          $("#at-pied", el).innerHTML = `
            <div class="atelier-resultat">${r.gain > 0 ? `Tu remportes <b class="or">${fmt(r.gain)}</b> crédits !` : "Pas de chance cette fois…"}</div>
            <button class="btn-or">${r.gain > 0 ? "ENCAISSER" : "CONTINUER"}</button>`;
          $("#at-pied button", el).onclick = () => { sons.clic(); fermerOverlay(); resolve(r.gain); };
          if (auto) setTimeout(() => $("#at-pied button", el)?.click(), 3000);
          return;
        }
        if (r.valeur === "x2") sons.multi();
        majTotal(r.atelier);
      } catch (e) {
        toast(e.message);
      }
      enCours = false;
    });
  });
}

// ------------------------------------------------------------ menu d'achat de bonus
function ouvrirAchat() {
  if (occupe) return;
  if (!Casino.joueur) { Casino.ouvrirConnexion("inscription"); return; }
  sons.clic();
  const el = ouvrirOverlay(`
    <div class="achat">
      <button class="fermer" aria-label="Fermer">✕</button>
      <h2 class="titre-or">ACHAT DE BONUS</h2>
      <div class="achat-mise">
        <button data-s="-1" aria-label="Baisser la mise">−</button>
        <div><small>MISE</small><b id="achat-mise"></b></div>
        <button data-s="1" aria-label="Augmenter la mise">+</button>
      </div>
      <div class="cartes entree" id="cartes"></div>
      <div class="achat-solde">Solde : <b class="or" id="achat-solde"></b></div>
    </div>`, "fond-achat");
  fermetureOverlay = fermerOverlay;
  $(".fermer", el).onclick = () => { sons.clic(); fermerOverlay(); };
  $$(".achat-mise button", el).forEach(b => b.onclick = () => { changerMise(+b.dataset.s); rendre(); });
  setTimeout(() => $("#cartes", el)?.classList.remove("entree"), 1200);

  function rendre() {
    $("#achat-mise", el).textContent = fmt(mise());
    $("#achat-solde", el).textContent = fmt(Casino.joueur.credits);
    $("#cartes", el).innerHTML = infos.offres.map((o, i) => {
      const prix = Math.round(mise() * o.prix);
      const actif = mode === o.id;
      const abordable = prix <= Casino.joueur.credits;
      let classe, label;
      if (o.type === "mode") { classe = actif ? "rouge" : "orange"; label = actif ? "DÉSACTIVER" : "ACTIVER"; }
      else { classe = "vert"; label = "ACHETER"; }
      if (!abordable && !actif) { classe = "gris"; label = "TROP CHER"; }
      return `
        <div class="carte ${actif ? "active" : ""}" style="--i:${i}">
          ${actif ? `<span class="ruban">ACTIF</span>` : ""}
          <div class="volatilite">Volatilité <b>${o.volatilite}</b></div>
          <div class="carte-ico">${o.icone}</div>
          <h3>${o.titre}</h3>
          <p>${o.desc}</p>
          <div class="prix">${fmt(prix)}<small>${o.type === "mode" ? " / tour" : ""}</small></div>
          <small class="prix-x">${String(o.prix).replace(".", ",")}x la mise</small>
          <button class="btn-carte ${classe}" data-id="${o.id}" ${classe === "gris" ? "disabled" : ""}>${label}</button>
        </div>`;
    }).join("");
    $$(".btn-carte", el).forEach(b => b.onclick = () => choisir(b.dataset.id));
  }

  async function choisir(id) {
    const o = offre(id);
    if (o.type === "mode") {
      mode = mode === id ? null : id;
      try { localStorage.setItem("hotte-mode", mode || ""); } catch { /* ignoré */ }
      sons.clic();
      majControles();
      bandeauSuivant();
      rendre();
      return;
    }
    try {
      const r = await API("/api/hotte/acheter", { offre: id, mise: mise() });
      Casino.majSolde(r.credits);
      etat = r.etat;
      fermerOverlay();
      sons.bonus();
      occupe = true;
      majControles();
      try { await bonusEnAttente(false); } finally { occupe = false; majControles(); }
    } catch (e) {
      toast(e.message);
    }
  }
  rendre();
}

// ------------------------------------------------------------ règles
function ouvrirInfos() {
  sons.clic();
  const m = mise();
  const lignesSym = Object.entries(infos.paiements).map(([s, gains]) => `
    <div class="ligne-paiement">
      <span class="case mini s-${CLASSES[s]}"><span class="emoji">${s}</span></span>
      <span>${gains.map((g, i) => `<b>${i + 3}×</b> ${fmt(g * m / infos.lignes.length)}`).join("<br>")}</span>
    </div>`).join("");
  const cadeau = Object.entries(infos.gains_cadeau).map(([n, [x, t]]) => `<b>${n}× 🎁</b> ${fmt(x * m)} + ${t} tours gratuits`).join("<br>");
  const el = ouvrirOverlay(`
    <div class="infos">
      <button class="fermer" aria-label="Fermer">✕</button>
      <h2 class="titre-or">RÈGLES & GAINS</h2>
      <p class="petit-texte">Gains affichés pour une mise de <b>${fmt(m)}</b>. ${infos.lignes.length} lignes, de gauche à droite.</p>
      <div class="paiements">${lignesSym}</div>
      <div class="regles">
        <p><b>⭐ JOKER</b> : remplace tous les symboles normaux.</p>
        <p>${cadeau}<br>Pendant les tours gratuits, le multiplicateur monte de +1 à chaque gain (max x${infos.multi_max}). 3 🎁 de plus = +${infos.tours_relance} tours.</p>
        <p><b>🛷 ATELIER</b> : 3 traîneaux (rouleaux 1, 3 et 5) ouvrent l'atelier des cadeaux.</p>
        <p class="petit-texte">Taux de retour théorique ≈ 96-98 %. Crédits fictifs uniquement.</p>
      </div>
    </div>`, "fond-achat");
  fermetureOverlay = fermerOverlay;
  $(".fermer", el).onclick = () => { sons.clic(); fermerOverlay(); };
}

// ------------------------------------------------------------ contrôles
function changerMise(sens) {
  if (occupe || etat.fs) return;
  indexMise = Math.max(0, Math.min(infos.mises.length - 1, indexMise + sens));
  try { localStorage.setItem("hotte-mise", indexMise); } catch { /* ignoré */ }
  sons.clic();
  majControles();
  if (mode) bandeauSuivant();
}

function majControles() {
  $("#mise").textContent = fmt(mise());
  $("#cout").textContent = mode ? `+ mode : ${fmt(coutTour())} / tour` : "";
  $("#bonus-label").textContent = mode ? "MODE ACTIF" : "ACHAT";
  $("#btn-bonus").classList.toggle("actif", !!mode);
  $("#btn-lancer").classList.toggle("tourne", occupe);
  $("#btn-lancer").disabled = occupe && !auto;
  $("#btn-auto").textContent = auto ? (auto === Infinity ? "∞" : auto) : "AUTO";
  $("#btn-auto").classList.toggle("actif", !!auto);
  $("#btn-turbo").classList.toggle("actif", turbo);
  $("#btn-son").textContent = sons.actif ? "🔊" : "🔇";
  $("#mise-moins").disabled = $("#mise-plus").disabled = occupe || !!etat.fs;
}

async function boucleAuto() {
  while (auto > 0) {
    if (auto !== Infinity) auto--;
    majControles();
    const ok = await lancer();
    if (!ok) { auto = 0; break; }
    await pause(turbo ? 120 : 350);
  }
  majControles();
}

function lier() {
  $("#btn-lancer").onclick = () => { if (auto) { auto = 0; majControles(); } else lancer(); };
  $("#mise-moins").onclick = () => changerMise(-1);
  $("#mise-plus").onclick = () => changerMise(1);
  $("#btn-bonus").onclick = ouvrirAchat;
  $("#btn-info").onclick = ouvrirInfos;
  $("#btn-turbo").onclick = () => { turbo = !turbo; sons.clic(); majControles(); };
  $("#btn-son").onclick = () => { sons.basculer(); sons.clic(); majControles(); };
  const menu = $("#menu-auto");
  $("#btn-auto").onclick = e => {
    e.stopPropagation();
    if (auto) { auto = 0; majControles(); return; }
    sons.clic();
    menu.hidden = !menu.hidden;
  };
  $$("button", menu).forEach(b => b.onclick = () => {
    menu.hidden = true;
    if (!Casino.joueur) { Casino.ouvrirConnexion("inscription"); return; }
    auto = Number(b.dataset.n);
    boucleAuto();
  });
  document.addEventListener("click", () => { menu.hidden = true; });
  document.addEventListener("keydown", e => {
    if (e.target.closest("input")) return;
    if (e.code === "Space") { e.preventDefault(); if (!auto) lancer(); }
    if (e.key === "Escape" && fermetureOverlay) fermetureOverlay();
    if (e.key === "ArrowUp") changerMise(1);
    if (e.key === "ArrowDown") changerMise(-1);
  });
  window.addEventListener("resize", () => { if ($("#calque-lignes polyline")) $("#calque-lignes").innerHTML = ""; });
}

function neige() {
  const zone = $("#neige");
  for (let i = 0; i < 45; i++) {
    const f = document.createElement("span");
    f.textContent = Math.random() < 0.7 ? "•" : "❄";
    f.style.left = Math.random() * 100 + "%";
    f.style.fontSize = 6 + Math.random() * 14 + "px";
    f.style.opacity = 0.3 + Math.random() * 0.6;
    f.style.animationDuration = 7 + Math.random() * 10 + "s";
    f.style.animationDelay = -Math.random() * 15 + "s";
    zone.append(f);
  }
}

// ------------------------------------------------------------ démarrage
(async () => {
  infos = await API("/api/hotte/infos");
  try {
    indexMise = Math.min(infos.mises.length - 1, Math.max(0, +(localStorage.getItem("hotte-mise") ?? 1) || 0));
    const m = localStorage.getItem("hotte-mode");
    mode = m && offre(m)?.type === "mode" ? m : null;
  } catch { /* stockage indisponible */ }
  construireGrille();
  neige();
  lier();
  majControles();
  bandeauSuivant();
  const joueur = await Casino.init();
  if (!joueur) {
    await message({ icone: "🎅", titre: "BIENVENUE !", texte: "Crée un compte gratuit pour recevoir <b>1 000 crédits fictifs</b> et jouer à La Hotte Magique.", bouton: "CRÉER MON COMPTE" });
    Casino.ouvrirConnexion("inscription");
    return;
  }
  Casino.majSolde(joueur.credits);
  const e = await API("/api/hotte/etat");
  etat = { fs: e.fs, atelier: e.atelier };
  if (etat.fs || etat.atelier) {
    occupe = true;
    majControles();
    await message({ icone: "🎁", titre: "BONUS EN COURS", texte: "Tu avais un bonus pas terminé : on reprend là où tu t'étais arrêté !", bouton: "REPRENDRE" });
    try { await bonusEnAttente(false); } finally { occupe = false; majControles(); }
  }
})();
